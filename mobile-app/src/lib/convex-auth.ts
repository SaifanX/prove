import * as SecureStore from "expo-secure-store";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { cacheDownloadedAttachment, parseAttachmentJson } from "./attachments";
import { mergeProviderConfigs, PROVIDER_KEY_FIELDS } from "./provider-config-merge";
export { mergeProviderConfigs };
import {
	clearLocalProviderConfig,
	DEFAULT_PROVIDER_CONFIG,
	loadProviderConfig,
	saveProviderConfig,
} from "./secure-config";
import {
	acknowledgeSyncOps,
	exportLocalBundle,
	getPendingSyncCount,
	getSyncConflictCount,
	listPendingSyncOps,
	markSyncOpsFailed,
	mergeRemoteBundle,
	subscribeStoreChanges,
	wipeLocalUserData,
} from "../db/store";
import type { ChatAttachment, ProviderConfig, SyncBundle, SyncHealthState } from "../types";

export const CONVEX_URL = "https://reminiscent-tortoise-198.convex.cloud";

const SESSION_KEY = "lh_convex_auth_v1";
const OFFLINE_KEY = "lh_offline_guest_v1";
const LAST_CLOUD_SYNC_KEY = "lh_convex_last_sync_v1";

export interface ConvexSession {
	accessToken: string;
	refreshToken: string;
	refreshTokenExpiresAt: number;
	userId: string;
	username: string;
	/** Local timestamp (ms) when we should proactively refresh the 60s access token. */
	accessTokenRefreshAt: number;
}

export interface ConvexSyncResult {
	syncedAt: string;
	pushedChats: number;
	pushedNodes: number;
	pushedCards: number;
	pulledChats: number;
	pulledNodes: number;
	pulledCards: number;
}

interface ConvexApiResponse<T> {
	status: "success" | "error";
	value?: T;
	errorMessage?: string;
}

type AuthTokens = {
	accessToken: string;
	refreshToken: string;
	refreshTokenExpiresAt: number;
	userId: string;
};

type AuthMethodResult =
	| { status: "complete"; tokens: AuthTokens }
	| { status: string; userError?: { error?: string; message?: string } };

type RefreshResult =
	| { kind: "rotated"; tokens: AuthTokens }
	| { kind: "noSession" };

const COMMON_WEAK_PASSWORDS = new Set([
	"password",
	"password123",
	"12345678",
	"123456789",
	"qwerty123",
	"learnharness",
	"letmein123",
]);

const signUpAttemptLog: number[] = [];
const SIGNUP_MAX_ATTEMPTS = 5;
const SIGNUP_WINDOW_MS = 10 * 60 * 1000;

export function evaluateMobilePasswordStrength(password: string, username: string): {
	label: "Too short" | "Weak" | "Fair" | "Strong";
	score: number;
	error?: string;
} {
	if (password.length < 8) return { label: "Too short", score: 0, error: "Password must be at least 8 characters." };
	if (password.trim() !== password) return { label: "Weak", score: 0, error: "Password cannot start or end with spaces." };
	const lower = password.toLowerCase();
	if (COMMON_WEAK_PASSWORDS.has(lower)) return { label: "Weak", score: 1, error: "Password is too common. Choose a stronger one." };
	if (username.trim().length >= 3 && lower.includes(username.trim().toLowerCase())) {
		return { label: "Weak", score: 1, error: "Password cannot contain your username." };
	}
	let checks = 0;
	if (/[a-z]/.test(password) && /[A-Z]/.test(password)) checks += 1;
	if (/\d/.test(password)) checks += 1;
	if (/[^a-zA-Z0-9]/.test(password)) checks += 1;
	if (password.length >= 12) checks += 1;
	if (checks >= 3) return { label: "Strong", score: 3 };
	if (checks >= 1) return { label: "Fair", score: 2 };
	return { label: "Weak", score: 1 };
}

function formatAuthError(code?: string, fallback?: string, retryAfterMs?: number): string {
	switch (code) {
		case "INVALID_CREDENTIALS":
		case "invalidCredentials":
			return "Incorrect username or password.";
		case "USER_NOT_FOUND":
			return "No account exists with that username.";
		case "USERNAME_TAKEN":
		case "usernameTaken":
			return "That username is already taken.";
		case "USERNAME_TOO_SHORT":
		case "USERNAME_TOO_LONG":
		case "USERNAME_HAS_INVALID_CHARACTERS":
		case "USERNAME_HAS_SURROUNDING_WHITESPACE":
		case "invalidUsername":
			return "Use 3–32 characters (letters, numbers, _ or -).";
		case "PASSWORD_TOO_COMMON":
			return "That password is too common. Pick something more unique.";
		case "PASSWORD_TOO_SHORT":
		case "PASSWORD_TOO_LONG":
		case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
		case "weakPassword":
		case "passwordTooShort":
			return "Password must be 8+ characters without leading/trailing spaces.";
		case "RATE_LIMITED":
		case "rateLimited":
		case "tooManyAttempts":
			return retryAfterMs
				? `Too many attempts. Wait ${Math.ceil(retryAfterMs / 1000)}s and try again.`
				: "Too many attempts. Please wait a moment and try again.";
		default:
			return fallback || code || "Authentication failed. Please try again.";
	}
}

async function callConvex<T>(
	endpoint: "query" | "mutation",
	path: string,
	args: Record<string, unknown>,
	accessToken?: string,
): Promise<T> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (accessToken) {
		headers.Authorization = `Bearer ${accessToken}`;
	}
	const res = await fetch(`${CONVEX_URL}/api/${endpoint}`, {
		method: "POST",
		headers,
		body: JSON.stringify({ path, args, format: "json" }),
	});
	const data = (await res.json()) as ConvexApiResponse<T>;
	if (!res.ok || data.status === "error") {
		throw new Error(data.errorMessage || `Convex ${endpoint} failed (${res.status})`);
	}
	return data.value as T;
}

function makeSession(tokens: AuthTokens, username: string): ConvexSession {
	return {
		accessToken: tokens.accessToken,
		refreshToken: tokens.refreshToken,
		refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
		userId: tokens.userId,
		username,
		// Access tokens expire in ~60s; refresh proactively after 45s.
		accessTokenRefreshAt: Date.now() + 45_000,
	};
}

export async function loadConvexSession(): Promise<ConvexSession | null> {
	try {
		const raw = await SecureStore.getItemAsync(SESSION_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<ConvexSession>;
		if (!parsed.refreshToken || !parsed.userId || !parsed.username) return null;
		return {
			accessToken: parsed.accessToken ?? "",
			refreshToken: parsed.refreshToken,
			refreshTokenExpiresAt: parsed.refreshTokenExpiresAt ?? 0,
			userId: parsed.userId,
			username: parsed.username,
			accessTokenRefreshAt: parsed.accessTokenRefreshAt ?? 0,
		};
	} catch {
		return null;
	}
}

async function saveConvexSession(session: ConvexSession): Promise<void> {
	await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function clearConvexSession(): Promise<void> {
	await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {});
}

export async function isOfflineGuest(): Promise<boolean> {
	try {
		return (await SecureStore.getItemAsync(OFFLINE_KEY)) === "1";
	} catch {
		return false;
	}
}

export async function setOfflineGuest(enabled: boolean): Promise<void> {
	if (enabled) {
		await SecureStore.setItemAsync(OFFLINE_KEY, "1");
	} else {
		await SecureStore.deleteItemAsync(OFFLINE_KEY).catch(() => {});
	}
}

export async function loadLastCloudSync(): Promise<string | null> {
	try {
		return await SecureStore.getItemAsync(LAST_CLOUD_SYNC_KEY);
	} catch {
		return null;
	}
}

export async function convexSignUp(
	username: string,
	password: string,
): Promise<{ ok: true; session: ConvexSession } | { ok: false; error: string }> {
	const cleanUser = username.trim();
	if (!/^[a-zA-Z0-9_-]{3,32}$/.test(cleanUser)) {
		return { ok: false, error: "Username must be 3–32 characters (letters, numbers, _ or -)." };
	}
	const strength = evaluateMobilePasswordStrength(password, cleanUser);
	if (strength.error) {
		return { ok: false, error: strength.error };
	}
	const now = Date.now();
	while (signUpAttemptLog.length > 0 && now - signUpAttemptLog[0]! > SIGNUP_WINDOW_MS) {
		signUpAttemptLog.shift();
	}
	if (signUpAttemptLog.length >= SIGNUP_MAX_ATTEMPTS) {
		const waitSec = Math.max(1, Math.ceil((SIGNUP_WINDOW_MS - (now - signUpAttemptLog[0]!)) / 1000));
		return { ok: false, error: `Too many account creation attempts. Try again in ${waitSec}s.` };
	}
	signUpAttemptLog.push(now);

	try {
		const result = await callConvex<AuthMethodResult>("mutation", "auth:signUpWithUsernamePassword", {
			username: cleanUser,
			password,
		});
		if (result.status !== "complete" || !("tokens" in result) || !result.tokens) {
			const ue = ("userError" in result ? result.userError : undefined) as { error?: string; message?: string; retryAfterMs?: number } | undefined;
			return {
				ok: false,
				error: formatAuthError(ue?.error, ue?.message, ue?.retryAfterMs),
			};
		}
		const session = makeSession(result.tokens, cleanUser);
		// Reject sign-in if the user's account document was deleted (prevents ghost re-entry).
		const viewer = await callConvex<{ username: string } | null>("query", "users:getViewer", {}, session.accessToken).catch(() => null);
		if (!viewer) {
			await callConvex("mutation", "auth:signOut", { refreshToken: session.refreshToken }).catch(() => {});
			await clearConvexSession();
			return {
				ok: false,
				error: "This account was deleted. Please create a new account.",
			};
		}
		await saveConvexSession(session);
		await setOfflineGuest(false);
		await syncCloudProviderConfig({ accessToken: session.accessToken }).catch(() => {});
		return { ok: true, session };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Could not create account.",
		};
	}
}

export async function convexSignIn(
	username: string,
	password: string,
): Promise<{ ok: true; session: ConvexSession } | { ok: false; error: string }> {
	const cleanUser = username.trim();
	if (!cleanUser) return { ok: false, error: "Enter your username." };
	if (!password) return { ok: false, error: "Enter your password." };
	try {
		const result = await callConvex<AuthMethodResult>("mutation", "auth:signInWithUsernamePassword", {
			username: cleanUser,
			password,
		});
		if (result.status !== "complete" || !("tokens" in result) || !result.tokens) {
			const ue = "userError" in result ? result.userError : undefined;
			return {
				ok: false,
				error: formatAuthError(ue?.error, ue?.message),
			};
		}
		const session = makeSession(result.tokens, cleanUser);
		// Reject sign-in if the user's account document was deleted (prevents ghost re-entry).
		const viewer = await callConvex<{ username: string } | null>("query", "users:getViewer", {}, session.accessToken).catch(() => null);
		if (!viewer) {
			await callConvex("mutation", "auth:signOut", { refreshToken: session.refreshToken }).catch(() => {});
			await clearConvexSession();
			return {
				ok: false,
				error: "This account was deleted. Please create a new account.",
			};
		}
		await saveConvexSession(session);
		await setOfflineGuest(false);
		await syncCloudProviderConfig({ accessToken: session.accessToken }).catch(() => {});
		return { ok: true, session };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Could not sign in.",
		};
	}
}

export async function convexSignOut(): Promise<void> {
	const session = await loadConvexSession();
	await clearConvexSession();
	await clearLocalProviderConfig();
	await SecureStore.deleteItemAsync(LAST_CLOUD_SYNC_KEY).catch(() => {});
	await wipeLocalUserData().catch(() => {});
	if (session?.refreshToken) {
		await callConvex("mutation", "auth:signOut", { refreshToken: session.refreshToken }).catch(() => {});
	}
}

/** Permanently delete the signed-in account and all of its cloud + local data immediately. */
export async function convexDeleteAccount(): Promise<{ ok: true; deletedCount: number }> {
	const token = await getValidAccessToken(false);
	if (!token) throw new Error("Not signed in.");
	const res = await callConvex<{ ok: boolean; deletedCount: number }>(
		"mutation",
		"users:deleteMyAccount",
		{},
		token,
	);
	await convexSignOut();
	return { ok: true, deletedCount: res?.deletedCount ?? 0 };
}

export async function pushCloudProviderConfig(config: ProviderConfig, accessToken?: string): Promise<boolean> {
	const token = accessToken ?? (await getValidAccessToken(false));
	if (!token) return false;
	const payload: ProviderConfig = {
		...config,
		updatedAt: config.updatedAt ?? new Date().toISOString(),
	};
	await callConvex<{ ok: boolean; updatedAt: string }>(
		"mutation",
		"sync:saveCloudProviderConfig",
		{
			configJson: JSON.stringify(payload),
			updatedAt: payload.updatedAt,
		},
		token,
	);
	return true;
}

export async function syncCloudProviderConfig(opts?: { accessToken?: string }): Promise<ProviderConfig | null> {
	const token = opts?.accessToken ?? (await getValidAccessToken(false));
	if (!token) return null;
	const [local, remoteRow] = await Promise.all([
		loadProviderConfig(),
		callConvex<{ configJson: string; updatedAt: string } | null>(
			"query",
			"sync:loadCloudProviderConfig",
			{},
			token,
		),
	]);
	let remoteParsed: Partial<ProviderConfig> | null = null;
	if (remoteRow?.configJson) {
		try {
			remoteParsed = JSON.parse(remoteRow.configJson) as Partial<ProviderConfig>;
			if (remoteRow.updatedAt && !remoteParsed.updatedAt) {
				remoteParsed.updatedAt = remoteRow.updatedAt;
			}
		} catch {
			remoteParsed = null;
		}
	}
	const merged = mergeProviderConfigs(local, remoteParsed, DEFAULT_PROVIDER_CONFIG);
	if (JSON.stringify(merged) !== JSON.stringify(local)) {
		await saveProviderConfig(merged);
	}
	const hasAnyLocalKey = PROVIDER_KEY_FIELDS.some((k) => Boolean(merged[k]?.trim()));
	const remoteDiffers = !remoteParsed || JSON.stringify(merged) !== JSON.stringify({ ...DEFAULT_PROVIDER_CONFIG, ...remoteParsed });
	if (remoteDiffers && (hasAnyLocalKey || !remoteRow)) {
		await pushCloudProviderConfig(merged, token).catch(() => {});
	}
	return merged;
}

let refreshPromise: Promise<string | null> | null = null;

export async function getValidAccessToken(forceRefresh = false): Promise<string | null> {
	const session = await loadConvexSession();
	if (!session) return null;

	if (!forceRefresh && session.accessToken && Date.now() < session.accessTokenRefreshAt) {
		return session.accessToken;
	}

	if (refreshPromise) return refreshPromise;
	refreshPromise = (async () => {
		try {
			const res = await callConvex<RefreshResult>("mutation", "auth:refreshSession", {
				refreshToken: session.refreshToken,
			});
			if (res.kind === "rotated" && res.tokens) {
				const updated = makeSession(res.tokens, session.username);
				await saveConvexSession(updated);
				return updated.accessToken;
			}
			await clearConvexSession();
			return null;
		} catch {
			return session.accessToken || null;
		} finally {
			refreshPromise = null;
		}
	})();
	return refreshPromise;
}

export type CloudSyncState = SyncHealthState;

export interface CloudSyncSnapshot {
	state: CloudSyncState;
	pendingCount: number;
	conflictCount: number;
	label: string;
	lastSyncedAt: string | null;
	lastError: string | null;
	retryAttempt: number;
}

type SyncStatusListener = (snapshot: CloudSyncSnapshot) => void;
const syncStatusListeners = new Set<SyncStatusListener>();
let syncSnapshot: CloudSyncSnapshot = {
	state: "synced",
	pendingCount: 0,
	conflictCount: 0,
	label: "Synced",
	lastSyncedAt: null,
	lastError: null,
	retryAttempt: 0,
};

function computeSyncLabel(state: CloudSyncState, pendingCount: number, conflictCount: number, lastError: string | null): string {
	switch (state) {
		case "conflict":
			return `Conflict detected — ${conflictCount} item${conflictCount === 1 ? "" : "s"} need attention`;
		case "syncing":
			return "Syncing…";
		case "offline":
			return pendingCount > 0 ? `Offline — ${pendingCount} change${pendingCount === 1 ? "" : "s"} queued` : "Offline";
		case "failed":
			return `Sync failed — retry available${lastError ? ` (${lastError})` : ""}`;
		case "saved_local":
			return `Saved locally · ${pendingCount} pending`;
		case "synced":
			return "Synced";
	}
}

function isLikelyNetworkError(err: unknown): boolean {
	const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
	return (
		msg.includes("network request failed") ||
		msg.includes("failed to fetch") ||
		msg.includes("timeout") ||
		msg.includes("econnrefused") ||
		msg.includes("enotfound") ||
		msg.includes("offline")
	);
}

function updateSyncSnapshot(patch: Partial<CloudSyncSnapshot>): void {
	const nextPending = patch.pendingCount ?? syncSnapshot.pendingCount;
	const nextConflict = patch.conflictCount ?? syncSnapshot.conflictCount;
	const nextError = patch.lastError !== undefined ? patch.lastError : syncSnapshot.lastError;
	let nextState = patch.state ?? syncSnapshot.state;
	// Never claim Synced if unacknowledged outbox ops or unresolved conflicts remain
	if (nextConflict > 0) {
		nextState = "conflict";
	} else if (nextState === "synced" && nextPending > 0) {
		nextState = "saved_local";
	}
	const label = patch.label ?? computeSyncLabel(nextState, nextPending, nextConflict, nextError);
	syncSnapshot = {
		...syncSnapshot,
		...patch,
		pendingCount: nextPending,
		conflictCount: nextConflict,
		lastError: nextError,
		state: nextState,
		label,
	};
	for (const fn of syncStatusListeners) fn(syncSnapshot);
}

export async function refreshCloudSyncSnapshot(): Promise<CloudSyncSnapshot> {
	try {
		const [pendingCount, conflictCount, lastSynced] = await Promise.all([
			getPendingSyncCount(),
			getSyncConflictCount(),
			syncSnapshot.lastSyncedAt ? Promise.resolve(syncSnapshot.lastSyncedAt) : loadLastCloudSync(),
		]);
		const nextState: CloudSyncState =
			conflictCount > 0
				? "conflict"
				: syncSnapshot.state === "syncing"
					? "syncing"
					: pendingCount > 0
						? syncSnapshot.state === "offline" || syncSnapshot.state === "failed"
							? syncSnapshot.state
							: "saved_local"
						: "synced";
		updateSyncSnapshot({
			state: nextState,
			pendingCount,
			conflictCount,
			lastSyncedAt: lastSynced ?? syncSnapshot.lastSyncedAt,
		});
	} catch {
		// DB may not be ready yet during early boot
	}
	return syncSnapshot;
}

subscribeStoreChanges((area) => {
	if (area === "sync") {
		void refreshCloudSyncSnapshot();
	}
});

export function getCloudSyncStatus(): CloudSyncSnapshot {
	return syncSnapshot;
}

export function subscribeCloudSyncStatus(listener: SyncStatusListener): () => void {
	syncStatusListeners.add(listener);
	listener(syncSnapshot);
	void refreshCloudSyncSnapshot();
	return () => {
		syncStatusListeners.delete(listener);
	};
}

let inFlightSync: Promise<ConvexSyncResult> | null = null;

/** Push local SQLite changes (with outbox opIds) then pull remote state with 3-way conflict protection. */
export async function convexSyncBundle(): Promise<ConvexSyncResult> {
	if (inFlightSync) return inFlightSync;
	inFlightSync = (async () => {
		let token = await getValidAccessToken(false);
		if (!token) throw new Error("Not signed in. Please sign in to sync.");

		const pendingOps = await listPendingSyncOps(500);
		const opIds = pendingOps.map((o) => o.opId);
		const [pendingCount, conflictCount] = await Promise.all([
			Promise.resolve(pendingOps.length),
			getSyncConflictCount(),
		]);
		updateSyncSnapshot({
			state: "syncing",
			pendingCount,
			conflictCount,
			lastError: null,
		});

		const local = await exportLocalBundle();
		// Best-effort upload of any local attachments that don't have a Convex storageId yet
		for (const c of local.chats) {
			for (const m of c.messages) {
				if (!m.attachmentJson) continue;
				const parsed = parseAttachmentJson(m.attachmentJson);
				if (parsed && parsed.localUri && !parsed.storageId) {
					try {
						const uploaded = await uploadAttachmentToConvex(parsed, token);
						m.attachmentJson = JSON.stringify(uploaded);
					} catch {
						// Keep local metadata; retry on next sync
					}
				}
			}
		}
		const payload = {
			opIds,
			chats: local.chats.map((c) => ({
				id: c.id,
				title: c.title,
				kind: c.kind,
				...(c.mode !== undefined ? { mode: c.mode } : {}),
				...(c.topicId !== undefined ? { topicId: c.topicId } : {}),
				...(c.archived !== undefined ? { archived: c.archived } : {}),
				createdAt: c.createdAt,
				updatedAt: c.updatedAt,
				...(c.version !== undefined ? { version: c.version } : {}),
				messages: c.messages.map((m) => ({
					id: m.id,
					role: m.role,
					text: m.text,
					...(m.questionJson !== undefined ? { questionJson: m.questionJson } : {}),
					...(m.answerJson !== undefined ? { answerJson: m.answerJson } : {}),
					...(m.planJson !== undefined ? { planJson: m.planJson } : {}),
					...(m.focusJson !== undefined ? { focusJson: m.focusJson } : {}),
					...(m.thinking !== undefined ? { thinking: m.thinking } : {}),
					...(m.agentStepsJson !== undefined ? { agentStepsJson: m.agentStepsJson } : {}),
					...(m.attachmentJson !== undefined ? { attachmentJson: m.attachmentJson } : {}),
					...(m.confidence !== undefined ? { confidence: m.confidence } : {}),
					createdAt: m.createdAt,
				})),
			})),
			nodes: local.nodes.map((n) => ({
				id: n.id,
				name: n.name,
				statement: n.statement,
				...(n.sessionId !== undefined ? { sessionId: n.sessionId } : {}),
				createdAt: n.createdAt,
				...(n.updatedAt !== undefined ? { updatedAt: n.updatedAt } : {}),
				...(n.deleted !== undefined ? { deleted: n.deleted } : {}),
				...(n.version !== undefined ? { version: n.version } : {}),
			})),
			chains: local.chains.map((ch) => ({
				id: ch.id,
				premises: ch.premises,
				conclusion: ch.conclusion,
				...(ch.sessionId !== undefined ? { sessionId: ch.sessionId } : {}),
				createdAt: ch.createdAt,
			})),
			flashcards: local.flashcards.map((f) => ({
				id: f.id,
				deck: f.deck,
				front: f.front,
				back: f.back,
				dueAt: f.dueAt,
				intervalDays: f.intervalDays,
				ease: f.ease,
				reps: f.reps,
				lapses: f.lapses,
				updatedAt: f.updatedAt,
				...(f.deleted !== undefined ? { deleted: f.deleted } : {}),
				...(f.version !== undefined ? { version: f.version } : {}),
			})),
			deletedChatIds: local.deletedChatIds ?? [],
			deletedNodeIds: local.deletedNodeIds ?? [],
			...(local.topics ? { topics: local.topics } : {}),
			...(local.notes ? { notes: local.notes } : {}),
			...(local.onboardingState ? { onboardingState: local.onboardingState } : {}),
			deletedTopicIds: local.deletedTopicIds ?? [],
			deletedNoteIds: local.deletedNoteIds ?? [],
			...(local.studyEvents && local.studyEvents.length > 0 ? { studyEvents: local.studyEvents } : {}),
			...(local.restDays ? { restDays: local.restDays } : {}),
			...(local.restDaysUpdatedAt ? { restDaysUpdatedAt: local.restDaysUpdatedAt } : {}),
		};

		const run = async (bearer: string) => {
			const pushRes = await callConvex<{
				ok: boolean;
				syncedAt: string;
				chatsMerged: number;
				nodesMerged: number;
				flashcardsMerged: number;
				acknowledgedOpIds?: string[];
			}>("mutation", "sync:pushBundle", payload, bearer);
			if (!pushRes?.ok) {
				throw new Error("Server did not acknowledge sync push.");
			}
			// Acknowledge ONLY opIds confirmed pushed
			await acknowledgeSyncOps(pushRes.acknowledgedOpIds ?? opIds, local);
			await syncCloudProviderConfig({ accessToken: bearer }).catch(() => {});
			const remote = await callConvex<SyncBundle>("query", "sync:pullBundle", {}, bearer);
			const pulled = await mergeRemoteBundle(remote);
			await SecureStore.setItemAsync(LAST_CLOUD_SYNC_KEY, pushRes.syncedAt);
			const [remPending, remConflicts] = await Promise.all([
				getPendingSyncCount(),
				getSyncConflictCount(),
			]);
			updateSyncSnapshot({
				state: remConflicts > 0 ? "conflict" : remPending > 0 ? "saved_local" : "synced",
				pendingCount: remPending,
				conflictCount: remConflicts,
				lastSyncedAt: pushRes.syncedAt,
				lastError: null,
				retryAttempt: 0,
			});
			return {
				syncedAt: pushRes.syncedAt,
				pushedChats: pushRes.chatsMerged,
				pushedNodes: pushRes.nodesMerged,
				pushedCards: pushRes.flashcardsMerged,
				pulledChats: pulled.chats,
				pulledNodes: pulled.nodes,
				pulledCards: pulled.cards,
			};
		};

		try {
			return await run(token);
		} catch (err) {
			const msg = err instanceof Error ? err.message : "";
			if (msg.toLowerCase().includes("unauthenticated")) {
				token = await getValidAccessToken(true);
				if (!token) {
					await markSyncOpsFailed(opIds, "Session expired. Sign in again.");
					const [remPending, remConflicts] = await Promise.all([getPendingSyncCount(), getSyncConflictCount()]);
					updateSyncSnapshot({
						state: "failed",
						pendingCount: remPending,
						conflictCount: remConflicts,
						lastError: "Session expired. Sign in again.",
					});
					throw new Error("Session expired. Please sign in again.");
				}
				return await run(token);
			}
			await markSyncOpsFailed(opIds, msg || "Cloud sync failed");
			const [remPending, remConflicts] = await Promise.all([getPendingSyncCount(), getSyncConflictCount()]);
			updateSyncSnapshot({
				state: isLikelyNetworkError(err) ? "offline" : "failed",
				pendingCount: remPending,
				conflictCount: remConflicts,
				lastError: msg || "Cloud sync failed",
			});
			throw err;
		}
	})();
	try {
		return await inFlightSync;
	} finally {
		inFlightSync = null;
	}
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
const RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const;

export async function flushPendingSyncIfDue(): Promise<void> {
	try {
		const sess = await loadConvexSession();
		if (!sess) return;
		const pending = await getPendingSyncCount();
		if (pending > 0) {
			await convexSyncBundle();
		} else {
			await refreshCloudSyncSnapshot();
		}
	} catch {
		// Fail closed into offline/failed snapshot; outbox stays intact
	}
}

/** Debounced background sync with durable outbox tracking + exponential backoff. */
export function scheduleCloudSync(onSynced?: () => void, delayMs = 2500, attempt = 0): void {
	if (syncTimer) clearTimeout(syncTimer);
	if (attempt === 0) {
		void refreshCloudSyncSnapshot().then((snap) => {
			if (snap.conflictCount === 0 && snap.pendingCount > 0) {
				updateSyncSnapshot({ state: "saved_local", lastError: null, retryAttempt: 0 });
			}
		});
	}
	syncTimer = setTimeout(() => {
		syncTimer = null;
		void (async () => {
			try {
				const sess = await loadConvexSession();
				if (!sess) return;
				await convexSyncBundle();
				onSynced?.();
			} catch (err) {
				const msg = err instanceof Error ? err.message : "Cloud sync failed";
				const nextAttempt = attempt + 1;
				const [pendingCount, conflictCount] = await Promise.all([
					getPendingSyncCount().catch(() => 0),
					getSyncConflictCount().catch(() => 0),
				]);
				updateSyncSnapshot({
					state: isLikelyNetworkError(err) ? "offline" : "failed",
					pendingCount,
					conflictCount,
					lastError: msg,
					retryAttempt: nextAttempt,
				});
				if (attempt < RETRY_DELAYS_MS.length) {
					scheduleCloudSync(onSynced, RETRY_DELAYS_MS[attempt]!, nextAttempt);
				}
			}
		})();
	}, delayMs);
}

/** Upload a local attachment file to Convex File Storage and return updated metadata with storageId. */
export async function uploadAttachmentToConvex(
	attachment: ChatAttachment,
	existingToken?: string,
): Promise<ChatAttachment> {
	if (attachment.storageId) return attachment;
	if (!attachment.localUri) throw new Error("No local file to upload");
	const info = await FileSystemLegacy.getInfoAsync(attachment.localUri);
	if (!info.exists) throw new Error("Local attachment file no longer exists");

	const token = existingToken ?? (await getValidAccessToken(false));
	if (!token) throw new Error("Sign in to upload attachments");

	const uploadUrl = await callConvex<string>("mutation", "sync:generateUploadUrl", {}, token);
	const res = await FileSystemLegacy.uploadAsync(uploadUrl, attachment.localUri, {
		httpMethod: "POST",
		uploadType: FileSystemLegacy.FileSystemUploadType.BINARY_CONTENT,
		headers: {
			"Content-Type": attachment.mimeType || "application/octet-stream",
		},
	});
	if (res.status < 200 || res.status >= 300) {
		throw new Error(`Upload failed (${res.status})`);
	}
	const body = JSON.parse(res.body) as { storageId?: string };
	if (!body.storageId) throw new Error("Missing storageId from Convex upload");

	return {
		...attachment,
		storageId: body.storageId,
		uploadStatus: "uploaded",
	};
}

/** Resolve a Convex storageId and cache the file locally under lh-attachments/. */
export async function downloadAttachmentFromConvex(attachment: ChatAttachment): Promise<ChatAttachment> {
	if (!attachment.storageId) throw new Error("Attachment has no cloud storageId");
	const token = await getValidAccessToken(false);
	if (!token) throw new Error("Sign in to download attachments");

	const url = await callConvex<string | null>(
		"query",
		"sync:getStorageUrl",
		{ storageId: attachment.storageId },
		token,
	);
	if (!url) throw new Error("Attachment file not found in cloud storage");
	return await cacheDownloadedAttachment(url, attachment);
}
