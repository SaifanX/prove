import { exportLocalBundle, mergeRemoteBundle } from "../db/store";
import { loadSyncConfig, saveSyncConfig } from "./secure-config";
import type { DesktopSyncConfig, SyncBundle, SyncMergeResult } from "../types";

export interface TwoWaySyncSummary {
	pushedChats: number;
	pushedNodes: number;
	pushedCards: number;
	pulledChats: number;
	pulledNodes: number;
	pulledCards: number;
	syncedAt: string;
}

export interface ParsedPairingQr {
	serverUrl: string;
	urls: string[];
	code: string;
}

/** Parses URL QR format (`.../companion/connect?code=ABC234&urls=...`) and legacy JSON. */
export function parsePairingQr(raw: string): ParsedPairingQr | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const url = new URL(trimmed);
		const code = url.searchParams.get("code")?.trim().toUpperCase();
		if (code && (url.protocol === "http:" || url.protocol === "https:")) {
			let urls: string[] = [url.origin];
			const extraRaw = url.searchParams.get("urls");
			if (extraRaw) {
				try {
					const arr = JSON.parse(extraRaw) as unknown;
					if (Array.isArray(arr)) {
						const cleaned = arr
							.filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
							.map((u) => u.trim().replace(/\/+$/, ""));
						urls = [...new Set([url.origin, ...cleaned])];
					}
				} catch { /* single origin only */ }
			}
			return { serverUrl: url.origin, urls, code };
		}
	} catch {
		// Fall through to legacy JSON check.
	}
	try {
		const parsed = JSON.parse(trimmed) as { urls?: unknown; code?: unknown };
		if (Array.isArray(parsed.urls) && typeof parsed.code === "string") {
			const cleaned = parsed.urls
				.filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u))
				.map((u) => u.trim().replace(/\/+$/, ""));
			if (cleaned[0]) {
				return { serverUrl: cleaned[0], urls: cleaned, code: parsed.code.trim().toUpperCase() };
			}
		}
	} catch {
		// Not valid QR payload.
	}
	return null;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 4500): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetch(url, { ...init, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

async function orderUrlsByReachability(urls: string[], timeoutMs = 1600): Promise<string[]> {
	if (urls.length <= 1) return urls;
	try {
		const winner = await Promise.any(
			urls.map(async (base) => {
				const res = await fetchWithTimeout(`${base}/api/companion/ping`, { method: "GET" }, timeoutMs);
				// Any live Prove host replies 200 or 403/401 on ping
				if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
				return base;
			}),
		);
		return [winner, ...urls.filter((u) => u !== winner)];
	} catch {
		return urls;
	}
}

/**
 * Pairs with Desktop Prove (racing candidate URLs so live LAN/tunnel responds immediately)
 * and saves the revocable device token without blocking UI on background SQLite sync.
 */
export async function pairRemoteDesktopFast(
	urls: string[],
	code: string,
	deviceName = "Prove Android",
): Promise<{ serverUrl: string }> {
	const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
	const rawCandidates = [...new Set(urls.map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean))];
	if (!rawCandidates.length) throw new Error("Enter a desktop server or tunnel URL.");
	if (!cleanCode) throw new Error("Enter the 6-character pairing code.");

	const ordered = await orderUrlsByReachability(rawCandidates);
	let lastErr = "Could not reach your computer. Make sure Desktop Prove and your phone are on the same Wi-Fi (or set a Tunnel URL).";
	for (const base of ordered) {
		try {
			const pairRes = await fetchWithTimeout(`${base}/api/companion/pair`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code: cleanCode, deviceName }),
			}, 3000);
			const pairData = (await pairRes.json().catch(() => ({}))) as {
				token?: string;
				device?: { name?: string };
				error?: string;
			};
			if (!pairRes.ok || !pairData.token) {
				if (pairRes.status === 401 || pairRes.status === 403 || pairRes.status === 400) {
					throw new Error(pairData.error ?? `Pairing rejected (${pairRes.status}).`);
				}
				lastErr = pairData.error ?? `HTTP ${pairRes.status} at ${base}`;
				continue;
			}

			await saveSyncConfig({
				serverUrl: base,
				deviceToken: pairData.token,
				deviceName: pairData.device?.name ?? deviceName,
				lastSyncedAt: null,
			});
			return { serverUrl: base };
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Network error";
			if (/invalid|expired|disabled|rejected/i.test(msg)) throw err;
			lastErr = `${base}: ${msg}`;
		}
	}
	throw new Error(lastErr);
}

/**
 * Pairs with Desktop Prove using candidate URLs (Tunnel -> Tailscale -> LAN) + 6-char code,
 * stores the revocable device token securely, and immediately runs a two-way sync.
 */
export async function pairRemoteDesktop(
	urls: string[],
	code: string,
	deviceName = "Prove Android",
): Promise<{ serverUrl: string; sync: TwoWaySyncSummary }> {
	const { serverUrl } = await pairRemoteDesktopFast(urls, code, deviceName);
	const sync = await syncWithDesktop(serverUrl);
	return { serverUrl, sync };
}

/** Pairs via QR string directly (reusing candidate URLs if embedded). */
export async function pairAndSyncWithQr(rawQr: string): Promise<{ serverUrl: string; sync: TwoWaySyncSummary }> {
	const parsed = parsePairingQr(rawQr);
	if (!parsed) {
		throw new Error("Invalid Prove pairing QR code.");
	}
	return pairRemoteDesktop(parsed.urls, parsed.code);
}

export async function pingRemoteDesktop(
	override?: Partial<DesktopSyncConfig>,
): Promise<{ reachable: boolean; authorized: boolean; serverUrl: string; latencyMs?: number; error?: string }> {
	const cfg = await loadSyncConfig();
	const base = (override?.serverUrl ?? cfg.serverUrl).trim().replace(/\/+$/, "");
	const token = override?.deviceToken !== undefined ? override.deviceToken : cfg.deviceToken;
	if (!base) return { reachable: false, authorized: false, serverUrl: "", error: "No server URL configured." };

	const started = Date.now();
	try {
		const headers: Record<string, string> = {};
		if (token) {
			headers.Authorization = `Bearer ${token}`;
			headers["x-learnharness-companion"] = token;
		}
		const pingRes = await fetchWithTimeout(`${base}/api/companion/ping`, { method: "GET", headers }, 3500);
		if (!pingRes.ok) {
			const body = (await pingRes.json().catch(() => ({}))) as { error?: string };
			return {
				reachable: pingRes.status === 403,
				authorized: false,
				serverUrl: base,
				latencyMs: Date.now() - started,
				error: body.error ?? `HTTP ${pingRes.status}`,
			};
		}
		if (!token) {
			return { reachable: true, authorized: false, serverUrl: base, latencyMs: Date.now() - started };
		}
		const sessRes = await fetchWithTimeout(`${base}/api/companion/session`, { method: "GET", headers }, 3500);
		return {
			reachable: true,
			authorized: sessRes.ok,
			serverUrl: base,
			latencyMs: Date.now() - started,
			...(sessRes.ok ? {} : { error: "Token revoked or expired — pair again." }),
		};
	} catch (err) {
		return {
			reachable: false,
			authorized: false,
			serverUrl: base,
			error: err instanceof Error ? err.message : "Host unreachable",
		};
	}
}

export async function disconnectRemoteDesktop(syncFirst = true): Promise<{ synced: boolean; error?: string }> {
	const cfg = await loadSyncConfig();
	const base = cfg.serverUrl.trim().replace(/\/+$/, "");
	const token = cfg.deviceToken;
	let synced = false;
	let syncErr: string | undefined;

	if (syncFirst && base && token) {
		try {
			await syncWithDesktop(base, token);
			synced = true;
		} catch (err) {
			syncErr = err instanceof Error ? err.message : "Could not sync before disconnect";
		}
	}

	if (base && token) {
		await fetchWithTimeout(
			`${base}/api/companion/disconnect`,
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"x-learnharness-companion": token,
				},
			},
			2500,
		).catch(() => {});
	}
	return { synced, ...(syncErr ? { error: syncErr } : {}) };
}

export async function unpairDesktop(): Promise<void> {
	const cfg = await loadSyncConfig();
	if (cfg.serverUrl && cfg.deviceToken) {
		await disconnectRemoteDesktop(false).catch(() => {});
	}
	await saveSyncConfig({
		serverUrl: cfg.serverUrl,
		deviceToken: null,
		deviceName: null,
		lastSyncedAt: cfg.lastSyncedAt,
	});
}

/**
 * Authenticated two-way LAN/Tailscale/Tunnel sync with Desktop Prove.
 * 1) Push local phone changes -> POST /api/sync/merge
 * 2) Pull desktop changes -> GET /api/sync/export
 */
export async function syncWithDesktop(overrideUrl?: string, overrideToken?: string): Promise<TwoWaySyncSummary> {
	const cfg = await loadSyncConfig();
	const base = (overrideUrl ?? cfg.serverUrl).trim().replace(/\/+$/, "");
	const token = overrideToken ?? cfg.deviceToken;
	if (!base) throw new Error("Pair with your desktop app first.");
	if (!token) throw new Error("Scan the pairing QR code in Desktop Remote Control first.");

	const authHeaders: Record<string, string> = {
		Authorization: `Bearer ${token}`,
		"x-learnharness-companion": token,
	};

	const localBundle = await exportLocalBundle();
	const pushRes = await fetchWithTimeout(`${base}/api/sync/merge`, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...authHeaders },
		body: JSON.stringify(localBundle),
	}, 12_000);
	if (pushRes.status === 401 || pushRes.status === 403) {
		throw new Error("Pairing expired or revoked. Scan the QR code again.");
	}
	if (!pushRes.ok) {
		throw new Error(`Desktop push failed (${pushRes.status}). Check Wi-Fi / Tailscale / Tunnel.`);
	}
	const pushData = (await pushRes.json()) as SyncMergeResult;

	const pullRes = await fetchWithTimeout(`${base}/api/sync/export`, {
		method: "GET",
		headers: authHeaders,
	}, 12_000);
	if (!pullRes.ok) {
		throw new Error(`Desktop pull failed (${pullRes.status}).`);
	}
	const remoteBundle = (await pullRes.json()) as SyncBundle;
	const pulled = await mergeRemoteBundle(remoteBundle);

	const syncedAt = new Date().toISOString();
	await saveSyncConfig({
		serverUrl: base,
		deviceToken: token,
		deviceName: cfg.deviceName,
		lastSyncedAt: syncedAt,
	});

	return {
		pushedChats: pushData.chatsMerged,
		pushedNodes: pushData.nodesMerged,
		pushedCards: pushData.flashcardsMerged,
		pulledChats: pulled.chats,
		pulledNodes: pulled.nodes,
		pulledCards: pulled.cards,
		syncedAt,
	};
}
