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

function formatAuthError(code?: string, fallback?: string): string {
	switch (code) {
		case "invalidCredentials":
			return "Incorrect username or password.";
		case "usernameTaken":
			return "That username is already taken.";
		case "invalidUsername":
			return "Use a valid username (letters, numbers, underscores, or hyphens).";
		case "weakPassword":
		case "passwordTooShort":
			return "Password is too short or weak. Try at least 8 characters.";
		case "rateLimited":
		case "tooManyAttempts":
			return "Too many attempts. Please wait a moment and try again.";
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
	if (!cleanUser) return { ok: false, error: "Enter a username." };
	if (!password) return { ok: false, error: "Enter a password." };
	try {
		const result = await callConvex<AuthMethodResult>("mutation", "auth:signUpWithUsernamePassword", {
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

/** Push local SQLite changes then pull remote state for the signed-in Convex user. */
export async function convexSyncBundle(): Promise<ConvexSyncResult> {
	let token = await getValidAccessToken(false);
	if (!token) throw new Error("Not signed in. Please sign in to sync.");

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
			if (!token) throw new Error("Session expired. Please sign in again.");
			return await run(token);
		}
		throw err;
	}
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced silent background sync triggered after local edits (turns, reviews, graph). */
export function scheduleCloudSync(onSynced?: () => void, delayMs = 3500): void {
	if (syncTimer) clearTimeout(syncTimer);
	syncTimer = setTimeout(() => {
		syncTimer = null;
		void (async () => {
			try {
				const sess = await loadConvexSession();
				if (!sess) return;
				await convexSyncBundle();
				onSynced?.();
			} catch { /* offline: next launch or edit will push local changes */ }
		})();
	}, delayMs);
}
