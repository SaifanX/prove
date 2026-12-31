import * as SecureStore from "expo-secure-store";
import { exportLocalBundle, mergeRemoteBundle } from "../db/store";
import type { SyncBundle } from "../types";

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
		await saveConvexSession(session);
		await setOfflineGuest(false);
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
		await saveConvexSession(session);
		await setOfflineGuest(false);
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
	if (session?.refreshToken) {
		await callConvex("mutation", "auth:signOut", { refreshToken: session.refreshToken }).catch(() => {});
	}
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

export type CloudSyncState = "synced" | "syncing" | "pending" | "failed";

export interface CloudSyncSnapshot {
	state: CloudSyncState;
	lastSyncedAt: string | null;
	lastError: string | null;
	retryAttempt: number;
}

type SyncStatusListener = (snapshot: CloudSyncSnapshot) => void;
const syncStatusListeners = new Set<SyncStatusListener>();
let syncSnapshot: CloudSyncSnapshot = {
	state: "synced",
	lastSyncedAt: null,
	lastError: null,
	retryAttempt: 0,
};

function updateSyncSnapshot(patch: Partial<CloudSyncSnapshot>): void {
	syncSnapshot = { ...syncSnapshot, ...patch };
	for (const fn of syncStatusListeners) fn(syncSnapshot);
}

export function getCloudSyncStatus(): CloudSyncSnapshot {
	return syncSnapshot;
}

export function subscribeCloudSyncStatus(listener: SyncStatusListener): () => void {
	syncStatusListeners.add(listener);
	listener(syncSnapshot);
	void loadLastCloudSync().then((iso) => {
		if (iso && !syncSnapshot.lastSyncedAt) {
			updateSyncSnapshot({ lastSyncedAt: iso });
		}
	});
	return () => {
		syncStatusListeners.delete(listener);
	};
}

/** Push local SQLite changes then pull remote state for the signed-in Convex user. */
export async function convexSyncBundle(): Promise<ConvexSyncResult> {
	let token = await getValidAccessToken(false);
	if (!token) throw new Error("Not signed in. Please sign in to sync.");

	updateSyncSnapshot({ state: "syncing", lastError: null });
	const local = await exportLocalBundle();
	const payload = {
		chats: local.chats.map((c) => ({
			id: c.id,
			title: c.title,
			kind: c.kind,
			createdAt: c.createdAt,
			updatedAt: c.updatedAt,
			messages: c.messages.map((m) => ({
				id: m.id,
				role: m.role,
				text: m.text,
				...(m.questionJson !== undefined ? { questionJson: m.questionJson } : {}),
				...(m.answerJson !== undefined ? { answerJson: m.answerJson } : {}),
				...(m.planJson !== undefined ? { planJson: m.planJson } : {}),
				...(m.thinking !== undefined ? { thinking: m.thinking } : {}),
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
		})),
		deletedChatIds: local.deletedChatIds ?? [],
		deletedNodeIds: local.deletedNodeIds ?? [],
	};

	const run = async (bearer: string) => {
		const pushRes = await callConvex<{
			ok: boolean;
			syncedAt: string;
			chatsMerged: number;
			nodesMerged: number;
			flashcardsMerged: number;
		}>("mutation", "sync:pushBundle", payload, bearer);
		const remote = await callConvex<SyncBundle>("query", "sync:pullBundle", {}, bearer);
		const pulled = await mergeRemoteBundle(remote);
		await SecureStore.setItemAsync(LAST_CLOUD_SYNC_KEY, pushRes.syncedAt);
		updateSyncSnapshot({ state: "synced", lastSyncedAt: pushRes.syncedAt, lastError: null, retryAttempt: 0 });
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
				updateSyncSnapshot({ state: "failed", lastError: "Session expired. Sign in again." });
				throw new Error("Session expired. Please sign in again.");
			}
			return await run(token);
		}
		updateSyncSnapshot({ state: "failed", lastError: msg || "Cloud sync failed" });
		throw err;
	}
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
const RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const;

/** Debounced background sync with visible status + exponential backoff on failure. */
export function scheduleCloudSync(onSynced?: () => void, delayMs = 3000, attempt = 0): void {
	if (syncTimer) clearTimeout(syncTimer);
	if (attempt === 0) {
		updateSyncSnapshot({ state: "pending", lastError: null, retryAttempt: 0 });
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
				updateSyncSnapshot({ state: "failed", lastError: msg, retryAttempt: nextAttempt });
				if (attempt < RETRY_DELAYS_MS.length) {
					scheduleCloudSync(onSynced, RETRY_DELAYS_MS[attempt]!, nextAttempt);
				}
			}
		})();
	}, delayMs);
}
