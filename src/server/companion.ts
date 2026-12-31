import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { PATHS } from "../../config.ts";
import { writeFileAtomicSync } from "../store/atomic-write.ts";

export interface CompanionDeviceRecord {
	id: string;
	name: string;
	tokenHash: string;
	createdAt: string;
	lastSeenAt: string;
	connected?: boolean;
}

export interface CompanionDevicePublic {
	id: string;
	name: string;
	createdAt: string;
	lastSeenAt: string;
	active?: boolean;
}

interface CompanionDevicesFile {
	version: 1;
	devices: CompanionDeviceRecord[];
}

interface PairCodeEntry {
	code: string;
	expiresAt: number;
}

interface CompanionGlobal {
	__lhCompanionPairCodes?: Map<string, PairCodeEntry>;
	__lhCompanionLastSeenTouch?: Map<string, number>;
}

const g = globalThis as typeof globalThis & CompanionGlobal;
const pairCodes = (g.__lhCompanionPairCodes ??= new Map<string, PairCodeEntry>());
const lastSeenTouch = (g.__lhCompanionLastSeenTouch ??= new Map<string, number>());

export const COMPANION_COOKIE_NAME = "lh_companion";
const DEVICES_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "companion-devices.json");
const PAIR_CODE_TTL_MS = 5 * 60 * 1000;
const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function sha256Hex(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

let cachedNics: { expiresAt: number; ips: string[] } | null = null;
let cachedDevices: { file: string; mtimeMs: number; size: number; data: CompanionDevicesFile } | null = null;

function readDevicesFile(): CompanionDevicesFile {
	const file = DEVICES_FILE();
	try {
		const stat = fs.statSync(/* turbopackIgnore: true */ file);
		if (cachedDevices && cachedDevices.file === file && cachedDevices.mtimeMs === stat.mtimeMs && cachedDevices.size === stat.size) {
			return { version: 1, devices: cachedDevices.data.devices.map((d) => ({ ...d })) };
		}
		const raw = fs.readFileSync(/* turbopackIgnore: true */ file, "utf8");
		const parsed = JSON.parse(raw) as Partial<CompanionDevicesFile> | null;
		if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.devices)) return { version: 1, devices: [] };
		const clean: CompanionDevicesFile = {
			version: 1,
			devices: parsed.devices.filter(
				(d): d is CompanionDeviceRecord =>
					!!d &&
					typeof d.id === "string" &&
					typeof d.name === "string" &&
					typeof d.tokenHash === "string" &&
					typeof d.createdAt === "string" &&
					typeof d.lastSeenAt === "string",
			),
		};
		cachedDevices = { file, mtimeMs: stat.mtimeMs, size: stat.size, data: clean };
		return { version: 1, devices: clean.devices.map((d) => ({ ...d })) };
	} catch {
		cachedDevices = null;
		return { version: 1, devices: [] };
	}
}

function writeDevicesFile(data: CompanionDevicesFile): void {
	fs.mkdirSync(PATHS.data, { recursive: true });
	const file = DEVICES_FILE();
	writeFileAtomicSync(file, JSON.stringify(data, null, "\t") + "\n", { mode: 0o600 });
	cachedDevices = null;
}

function pruneExpiredPairCodes(now = Date.now()): void {
	for (const [key, entry] of pairCodes) {
		if (entry.expiresAt <= now) pairCodes.delete(key);
	}
}

function getOrderedLanIps(): string[] {
	const now = Date.now();
	if (cachedNics && cachedNics.expiresAt > now) return cachedNics.ips;
	const interfaces = os.networkInterfaces();
	const lan: string[] = [];
	const tailscale: string[] = [];
	const other: string[] = [];

	for (const list of Object.values(interfaces)) {
		for (const addr of list ?? []) {
			if (addr.family !== "IPv4" || addr.internal) continue;
			const ip = addr.address;
			if (ip.startsWith("100.")) tailscale.push(ip);
			else if (ip.startsWith("192.168.") || ip.startsWith("10.") || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) lan.push(ip);
			else other.push(ip);
		}
	}
	const ips = [...new Set([...lan, ...tailscale, ...other])];
	cachedNics = { expiresAt: now + 5000, ips };
	return ips;
}

export function companionPortsFromRequest(request: Request, configuredPort: number): number[] {
	const ports: number[] = [];
	try {
		const host = request.headers.get("host");
		const parsed = host ? new URL(`http://${host}`) : new URL(request.url);
		const p = Number.parseInt(parsed.port, 10);
		if (Number.isInteger(p) && p >= 1 && p <= 65535) ports.push(p);
	} catch { /* ignore */ }
	if (!ports.includes(configuredPort)) ports.push(configuredPort);
	return ports;
}

export function detectCompanionUrls(port: number | readonly number[], publicUrl?: string): string[] {
	const urls: string[] = [];
	const normalizedPublic = publicUrl?.trim().replace(/\/+$/, "");
	if (normalizedPublic) urls.push(normalizedPublic);

	const portList = Array.isArray(port) ? [...new Set(port)] : [port];
	const ips = getOrderedLanIps();
	for (const p of portList) {
		for (const ip of ips) {
			const candidate = `http://${ip}:${p}`;
			if (!urls.includes(candidate)) urls.push(candidate);
		}
	}
	return urls;
}

export function createPairingCode(port: number | readonly number[], publicUrl?: string): { code: string; expiresAt: string; urls: string[] } {
	const now = Date.now();
	pruneExpiredPairCodes(now);
	if (pairCodes.size >= 10) {
		const oldest = pairCodes.keys().next().value;
		if (oldest) pairCodes.delete(oldest);
	}
	const bytes = randomBytes(6);
	let code = "";
	for (let i = 0; i < 6; i++) {
		code += PAIR_ALPHABET[bytes[i]! % PAIR_ALPHABET.length]!;
	}
	const expiresAt = now + PAIR_CODE_TTL_MS;
	pairCodes.set(code, { code, expiresAt });
	return {
		code,
		expiresAt: new Date(expiresAt).toISOString(),
		urls: detectCompanionUrls(port, publicUrl),
	};
}

export function redeemPairingCode(rawCode: string, rawDeviceName?: string): { token: string; device: CompanionDevicePublic } | null {
	const now = Date.now();
	pruneExpiredPairCodes(now);
	const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
	const entry = pairCodes.get(code);
	if (!entry || entry.expiresAt <= now) return null;
	pairCodes.delete(code);

	const token = `lh_cmp_${randomBytes(32).toString("hex")}`;
	const iso = new Date(now).toISOString();
	const name = (rawDeviceName ?? "").trim().slice(0, 64) || "Android Companion";
	const id = `dev_${now.toString(36)}_${randomBytes(4).toString("hex")}`;

	const data = readDevicesFile();
	const record: CompanionDeviceRecord = {
		id,
		name,
		tokenHash: sha256Hex(token),
		createdAt: iso,
		lastSeenAt: iso,
		connected: true,
	};
	data.devices.push(record);
	writeDevicesFile(data);

	return {
		token,
		device: { id: record.id, name: record.name, createdAt: record.createdAt, lastSeenAt: record.lastSeenAt, active: true },
	};
}

export function verifyCompanionToken(token: string, opts?: { forceTouch?: boolean }): CompanionDevicePublic | null {
	if (!token || !token.startsWith("lh_cmp_")) return null;
	const data = readDevicesFile();
	if (data.devices.length === 0) return null;
	const candidate = Buffer.from(sha256Hex(token), "utf8");
	const matched = data.devices.find((d) => {
		const stored = Buffer.from(d.tokenHash, "utf8");
		return stored.length === candidate.length && timingSafeEqual(stored, candidate);
	});
	if (!matched) return null;

	const now = Date.now();
	const prevTouch = lastSeenTouch.get(matched.id) ?? 0;
	if (opts?.forceTouch || matched.connected === false || now - prevTouch > 60_000) {
		lastSeenTouch.set(matched.id, now);
		matched.lastSeenAt = new Date(now).toISOString();
		matched.connected = true;
		try { writeDevicesFile(data); } catch { /* best effort */ }
	}
	return { id: matched.id, name: matched.name, createdAt: matched.createdAt, lastSeenAt: matched.lastSeenAt, active: true };
}

export function markCompanionDisconnected(token: string): boolean {
	if (!token || !token.startsWith("lh_cmp_")) return false;
	const data = readDevicesFile();
	const candidate = Buffer.from(sha256Hex(token), "utf8");
	const matched = data.devices.find((d) => {
		const stored = Buffer.from(d.tokenHash, "utf8");
		return stored.length === candidate.length && timingSafeEqual(stored, candidate);
	});
	if (!matched) return false;
	matched.connected = false;
	try { writeDevicesFile(data); } catch { /* best effort */ }
	return true;
}

export function listCompanionDevices(): CompanionDevicePublic[] {
	const now = Date.now();
	return readDevicesFile().devices
		.map(({ id, name, createdAt, lastSeenAt, connected }) => ({
			id,
			name,
			createdAt,
			lastSeenAt,
			active: connected !== false && now - Date.parse(lastSeenAt) < 120_000,
		}))
		.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

export function revokeCompanionDevice(id: string): boolean {
	const data = readDevicesFile();
	const next = data.devices.filter((d) => d.id !== id);
	if (next.length === data.devices.length) return false;
	writeDevicesFile({ version: 1, devices: next });
	lastSeenTouch.delete(id);
	return true;
}

export function extractCompanionToken(headers: Headers): string | null {
	const auth = headers.get("authorization");
	if (auth && auth.toLowerCase().startsWith("bearer ")) {
		const token = auth.slice(7).trim();
		if (token) return token;
	}
	const direct = headers.get("x-learnharness-companion")?.trim();
	if (direct) return direct;
	const cookie = headers.get("cookie");
	if (cookie) {
		for (const part of cookie.split(";")) {
			const eq = part.indexOf("=");
			if (eq === -1) continue;
			const name = part.slice(0, eq).trim();
			if (name === COMPANION_COOKIE_NAME) {
				try {
					return decodeURIComponent(part.slice(eq + 1).trim());
				} catch {
					return part.slice(eq + 1).trim();
				}
			}
		}
	}
	return null;
}
