import { exportLocalBundle, mergeRemoteBundle } from "../db/store";
import { loadSyncConfig, saveSyncConfig } from "./secure-config";
import type { SyncBundle, SyncMergeResult } from "../types";

export interface TwoWaySyncSummary {
	pushedChats: number;
	pushedNodes: number;
	pushedCards: number;
	pulledChats: number;
	pulledNodes: number;
	pulledCards: number;
	syncedAt: string;
}

/** Parses both the URL QR format (`.../companion/connect?code=ABC234`) and legacy JSON. */
export function parsePairingQr(raw: string): { serverUrl: string; code: string } | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const url = new URL(trimmed);
		const code = url.searchParams.get("code")?.trim().toUpperCase();
		if (code && (url.protocol === "http:" || url.protocol === "https:")) {
			return { serverUrl: url.origin, code };
		}
	} catch {
		// Fall through to legacy JSON check.
	}
	try {
		const parsed = JSON.parse(trimmed) as { urls?: unknown; code?: unknown };
		if (Array.isArray(parsed.urls) && typeof parsed.urls[0] === "string" && typeof parsed.code === "string") {
			return { serverUrl: parsed.urls[0].replace(/\/+$/, ""), code: parsed.code.trim().toUpperCase() };
		}
	} catch {
		// Not valid QR payload.
	}
	return null;
}

/**
 * Pairs with Desktop LearnHarness using the exact same QR code shown in
 * Desktop Settings → Mobile, stores the revocable device token securely,
 * and immediately runs a two-way sync.
 */
export async function pairAndSyncWithQr(rawQr: string): Promise<{ serverUrl: string; sync: TwoWaySyncSummary }> {
	const parsed = parsePairingQr(rawQr);
	if (!parsed) {
		throw new Error("Invalid LearnHarness pairing QR code.");
	}
	const pairRes = await fetch(`${parsed.serverUrl}/api/companion/pair`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ code: parsed.code, deviceName: "LearnHarness Android" }),
	});
	const pairData = (await pairRes.json().catch(() => ({}))) as {
		token?: string;
		device?: { name?: string };
		error?: string;
	};
	if (!pairRes.ok || !pairData.token) {
		throw new Error(pairData.error ?? `Pairing failed (${pairRes.status}).`);
	}

	await saveSyncConfig({
		serverUrl: parsed.serverUrl,
		deviceToken: pairData.token,
		deviceName: pairData.device?.name ?? "LearnHarness Android",
		lastSyncedAt: null,
	});

	const sync = await syncWithDesktop(parsed.serverUrl, pairData.token);
	return { serverUrl: parsed.serverUrl, sync };
}

export async function unpairDesktop(): Promise<void> {
	const cfg = await loadSyncConfig();
	await saveSyncConfig({
		serverUrl: cfg.serverUrl,
		deviceToken: null,
		deviceName: null,
		lastSyncedAt: cfg.lastSyncedAt,
	});
}

/**
 * Authenticated two-way LAN/Tailscale sync with Desktop LearnHarness.
 * 1) Push local phone changes → POST /api/sync/merge
 * 2) Pull desktop changes → GET /api/sync/export
 */
export async function syncWithDesktop(overrideUrl?: string, overrideToken?: string): Promise<TwoWaySyncSummary> {
	const cfg = await loadSyncConfig();
	const base = (overrideUrl ?? cfg.serverUrl).trim().replace(/\/+$/, "");
	const token = overrideToken ?? cfg.deviceToken;
	if (!base) throw new Error("Pair with your desktop app first.");
	if (!token) throw new Error("Scan the pairing QR code in Desktop Settings → Mobile first.");

	const authHeaders: Record<string, string> = {
		Authorization: `Bearer ${token}`,
		"x-learnharness-companion": token,
	};

	const localBundle = await exportLocalBundle();
	const pushRes = await fetch(`${base}/api/sync/merge`, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...authHeaders },
		body: JSON.stringify(localBundle),
	});
	if (pushRes.status === 401 || pushRes.status === 403) {
		throw new Error("Pairing expired or revoked. Scan the QR code again.");
	}
	if (!pushRes.ok) {
		throw new Error(`Desktop push failed (${pushRes.status}). Check Wi-Fi / Tailscale.`);
	}
	const pushData = (await pushRes.json()) as SyncMergeResult;

	const pullRes = await fetch(`${base}/api/sync/export`, {
		method: "GET",
		headers: authHeaders,
	});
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
