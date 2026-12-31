import * as SQLite from "expo-sqlite";
import type { SideThread, SideThreadMessage, SyncBundle, SyncChat, SyncFlashcard, SyncGraphChain, SyncGraphNode, SyncMessage } from "../types";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** Cached initialization Promise so concurrent startup queries never race. */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
	if (dbPromise) return dbPromise;
	dbPromise = (async () => {
		const db = await SQLite.openDatabaseAsync("learnharness.db");
		await db.execAsync(`
			PRAGMA journal_mode = WAL;
			PRAGMA foreign_keys = ON;
			CREATE TABLE IF NOT EXISTS chats (
				id TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				kind TEXT NOT NULL,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				pinned INTEGER DEFAULT 0
			);
			CREATE TABLE IF NOT EXISTS messages (
				id TEXT PRIMARY KEY,
				chat_id TEXT NOT NULL,
				role TEXT NOT NULL,
				text TEXT NOT NULL,
				question_json TEXT,
				answer_json TEXT,
				plan_json TEXT,
				thinking TEXT,
				agent_steps_json TEXT,
				confidence INTEGER,
				created_at TEXT NOT NULL,
				FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
			);
			CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at);
			CREATE TABLE IF NOT EXISTS graph_nodes (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				statement TEXT NOT NULL,
				session_id TEXT,
				created_at TEXT NOT NULL,
				updated_at TEXT,
				deleted INTEGER DEFAULT 0
			);
			CREATE TABLE IF NOT EXISTS graph_chains (
				id TEXT PRIMARY KEY,
				premises_json TEXT NOT NULL,
				conclusion TEXT NOT NULL,
				session_id TEXT,
				created_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS flashcards (
				id TEXT PRIMARY KEY,
				deck TEXT NOT NULL,
				front TEXT NOT NULL,
				back TEXT NOT NULL,
				due_at TEXT NOT NULL,
				interval_days REAL NOT NULL,
				ease REAL NOT NULL,
				reps INTEGER NOT NULL,
				lapses INTEGER NOT NULL,
				updated_at TEXT NOT NULL,
				deleted INTEGER DEFAULT 0
			);
			CREATE TABLE IF NOT EXISTS study_meta (
				key TEXT PRIMARY KEY,
				value TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS study_events (
				id TEXT PRIMARY KEY,
				kind TEXT NOT NULL,
				created_at TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS idx_study_events_created ON study_events(created_at);
			CREATE TABLE IF NOT EXISTS deleted_tombstones (
				kind TEXT NOT NULL,
				id TEXT NOT NULL,
				deleted_at TEXT NOT NULL,
				PRIMARY KEY (kind, id)
			);
		`);
		// Safe column migrations for existing installs
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN thinking TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN confidence INTEGER"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN answer_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN plan_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN agent_steps_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE graph_nodes ADD COLUMN updated_at TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN pinned INTEGER DEFAULT 0"); } catch { /* exists */ }
		try {
			await db.execAsync(`
				CREATE INDEX IF NOT EXISTS idx_chats_pinned_updated ON chats(pinned DESC, updated_at DESC);
				CREATE INDEX IF NOT EXISTS idx_messages_role_created ON messages(role, created_at DESC);
				CREATE INDEX IF NOT EXISTS idx_flashcards_due ON flashcards(deleted, due_at);
				CREATE INDEX IF NOT EXISTS idx_graph_nodes_active ON graph_nodes(deleted, created_at);
				CREATE TABLE IF NOT EXISTS side_threads (
					id TEXT PRIMARY KEY,
					chat_id TEXT NOT NULL,
					anchor_message_id TEXT NOT NULL,
					anchor_excerpt TEXT NOT NULL,
					messages_json TEXT NOT NULL,
					updated_at TEXT NOT NULL,
					FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
				);
				CREATE INDEX IF NOT EXISTS idx_side_threads_chat ON side_threads(chat_id, anchor_message_id);
			`);
		} catch { /* ignore */ }
		try {
			await db.execAsync(`
				CREATE TABLE IF NOT EXISTS calibration_events (
					id TEXT PRIMARY KEY,
					confidence INTEGER NOT NULL,
					is_correct INTEGER NOT NULL,
					created_at TEXT NOT NULL
				);
				CREATE TABLE IF NOT EXISTS side_threads (
					id TEXT PRIMARY KEY,
					chat_id TEXT NOT NULL,
					anchor_message_id TEXT NOT NULL,
					anchor_excerpt TEXT NOT NULL,
					messages_json TEXT NOT NULL,
					updated_at TEXT NOT NULL,
					FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
				);
				CREATE INDEX IF NOT EXISTS idx_side_threads_chat ON side_threads(chat_id, anchor_message_id);
			`);
		} catch { /* ignore */ }
		return db;
	})();
	return dbPromise;
}

export function makeId(prefix: string): string {
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── Chats & Messages ─────────────────────────────────────────────────────────

export async function listChats(): Promise<(SyncChat & { pinned?: boolean })[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string; pinned?: number }>(
		"SELECT * FROM chats ORDER BY COALESCE(pinned, 0) DESC, updated_at DESC",
	);
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		kind: r.kind === "practice" ? "practice" : "teach",
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		pinned: r.pinned === 1,
		messages: [],
	}));
}

export async function togglePinChat(chatId: string, pinned: boolean): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE chats SET pinned = ? WHERE id = ?", [pinned ? 1 : 0, chatId]);
}

export async function logCalibration(confidence: number, isCorrect: boolean): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		"INSERT INTO calibration_events (id, confidence, is_correct, created_at) VALUES (?, ?, ?, ?)",
		[makeId("cal"), confidence, isCorrect ? 1 : 0, new Date().toISOString()],
	);
}

export interface CalibrationStats {
	total: number;
	correct: number;
	highConfTotal: number;
	highConfCorrect: number;
}

export async function getCalibrationStats(): Promise<CalibrationStats> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ confidence: number; is_correct: number }>(
		"SELECT confidence, is_correct FROM calibration_events",
	);
	let correct = 0;
	let highConfTotal = 0;
	let highConfCorrect = 0;
	for (const r of rows) {
		if (r.is_correct === 1) correct += 1;
		if (r.confidence >= 75) {
			highConfTotal += 1;
			if (r.is_correct === 1) highConfCorrect += 1;
		}
	}
	return { total: rows.length, correct, highConfTotal, highConfCorrect };
}

export interface UsageStats {
	chats: number;
	messages: number;
	userMessages: number;
	assistantMessages: number;
	estTokens: number;
	nodes: number;
	cards: number;
}

export async function getTotalUsageStats(): Promise<UsageStats> {
	const db = await getDb();
	const [chats, msgs, nodes, cards] = await Promise.all([
		db.getFirstAsync<{ c: number }>("SELECT COUNT(*) AS c FROM chats"),
		db.getAllAsync<{ role: string; text: string; thinking: string | null }>("SELECT role, text, thinking FROM messages"),
		db.getFirstAsync<{ c: number }>("SELECT COUNT(*) AS c FROM graph_nodes WHERE deleted = 0"),
		db.getFirstAsync<{ c: number }>("SELECT COUNT(*) AS c FROM flashcards WHERE deleted = 0"),
	]);
	let chars = 0;
	let userMessages = 0;
	let assistantMessages = 0;
	for (const m of msgs) {
		chars += (m.text?.length ?? 0) + (m.thinking?.length ?? 0);
		if (m.role === "user") userMessages += 1;
		else assistantMessages += 1;
	}
	return {
		chats: chats?.c ?? 0,
		messages: msgs.length,
		userMessages,
		assistantMessages,
		estTokens: Math.round(chars / 4),
		nodes: nodes?.c ?? 0,
		cards: cards?.c ?? 0,
	};
}

export async function listSideThreads(chatId: string): Promise<SideThread[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		id: string; chat_id: string; anchor_message_id: string; anchor_excerpt: string; messages_json: string; updated_at: string;
	}>("SELECT * FROM side_threads WHERE chat_id = ? ORDER BY updated_at DESC", [chatId]);
	return rows.map((r) => {
		let messages: SideThreadMessage[] = [];
		try {
			const parsed = JSON.parse(r.messages_json) as unknown;
			if (Array.isArray(parsed)) messages = parsed as SideThreadMessage[];
		} catch { /* ignore */ }
		return {
			id: r.id,
			chatId: r.chat_id,
			anchorMessageId: r.anchor_message_id,
			anchorExcerpt: r.anchor_excerpt,
			messages,
			updatedAt: r.updated_at,
		};
	});
}

export async function upsertSideThread(thread: SideThread): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		"INSERT OR REPLACE INTO side_threads (id, chat_id, anchor_message_id, anchor_excerpt, messages_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		[
			thread.id,
			thread.chatId,
			thread.anchorMessageId,
			thread.anchorExcerpt,
			JSON.stringify(thread.messages),
			thread.updatedAt,
		],
	);
}

export async function getChatWithMessages(chatId: string): Promise<SyncChat | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string }>(
		"SELECT * FROM chats WHERE id = ?",
		[chatId],
	);
	if (!row) return null;
	const msgs = await db.getAllAsync<{
		id: string; role: string; text: string; question_json: string | null; answer_json: string | null; plan_json: string | null;
		thinking: string | null; agent_steps_json: string | null; confidence: number | null; created_at: string;
	}>("SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC", [chatId]);
	return {
		id: row.id,
		title: row.title,
		kind: row.kind === "practice" ? "practice" : "teach",
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		messages: msgs.map((m) => ({
			id: m.id,
			role: m.role === "assistant" ? "assistant" : "user",
			text: m.text,
			questionJson: m.question_json ?? undefined,
			answerJson: m.answer_json ?? undefined,
			planJson: m.plan_json ?? undefined,
			thinking: m.thinking ?? undefined,
			agentStepsJson: m.agent_steps_json ?? undefined,
			confidence: typeof m.confidence === "number" ? m.confidence : undefined,
			createdAt: m.created_at,
		})),
	};
}

export async function createChat(title: string, kind: "teach" | "practice"): Promise<SyncChat> {
	const db = await getDb();
	const id = makeId("chat");
	const now = new Date().toISOString();
	const clean = title.trim() || (kind === "practice" ? "Practice Session" : "New Lesson");
	await db.runAsync(
		"INSERT INTO chats (id, title, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
		[id, clean, kind, now, now],
	);
	return { id, title: clean, kind, createdAt: now, updatedAt: now, messages: [] };
}

export async function renameChat(chatId: string, title: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE chats SET title = ?, updated_at = ? WHERE id = ?", [title.trim(), new Date().toISOString(), chatId]);
}

export async function deleteChat(chatId: string): Promise<void> {
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		await db.runAsync("DELETE FROM messages WHERE chat_id = ?", [chatId]);
		await db.runAsync("DELETE FROM chats WHERE id = ?", [chatId]);
		await db.runAsync(
			"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('chat', ?, ?)",
			[chatId, new Date().toISOString()],
		);
	});
}

export async function saveMessageAnswer(messageId: string, answerJson: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE messages SET answer_json = ? WHERE id = ?", [answerJson, messageId]);
}

export async function deleteMessage(messageId: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("DELETE FROM messages WHERE id = ?", [messageId]);
}

export async function addMessage(
	chatId: string,
	message: Omit<SyncMessage, "id" | "createdAt"> & { id?: string; createdAt?: string },
): Promise<SyncMessage> {
	const db = await getDb();
	const id = message.id ?? makeId("msg");
	const createdAt = message.createdAt ?? new Date().toISOString();
	await db.runAsync(
		"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, answer_json, plan_json, thinking, agent_steps_json, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		[
			id, chatId, message.role, message.text,
			message.questionJson ?? null,
			message.answerJson ?? null,
			message.planJson ?? null,
			message.thinking ?? null,
			message.agentStepsJson ?? null,
			typeof message.confidence === "number" ? message.confidence : null,
			createdAt,
		],
	);
	await db.runAsync("UPDATE chats SET updated_at = ? WHERE id = ?", [createdAt, chatId]);
	return {
		id,
		role: message.role,
		text: message.text,
		questionJson: message.questionJson,
		answerJson: message.answerJson,
		planJson: message.planJson,
		thinking: message.thinking,
		agentStepsJson: message.agentStepsJson,
		confidence: message.confidence,
		createdAt,
	};
}

// ── Knowledge Graph ──────────────────────────────────────────────────────────

export async function listGraphNodes(): Promise<SyncGraphNode[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		id: string;
		name: string;
		statement: string;
		session_id: string | null;
		created_at: string;
		updated_at: string | null;
	}>("SELECT * FROM graph_nodes WHERE deleted = 0 ORDER BY created_at DESC");
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		statement: r.statement,
		sessionId: r.session_id ?? undefined,
		createdAt: r.created_at,
		updatedAt: r.updated_at ?? r.created_at,
	}));
}

export async function listGraphChains(): Promise<SyncGraphChain[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; premises_json: string; conclusion: string; session_id: string | null; created_at: string }>(
		"SELECT * FROM graph_chains ORDER BY created_at DESC",
	);
	const out: SyncGraphChain[] = [];
	for (const r of rows) {
		try {
			const parsed = JSON.parse(r.premises_json) as unknown;
			const premises = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
			out.push({ id: r.id, premises, conclusion: r.conclusion, sessionId: r.session_id ?? undefined, createdAt: r.created_at });
		} catch {
			// Skip corrupt chain row without crashing graph screen
		}
	}
	return out;
}

export async function upsertGraphNode(
	node: Omit<SyncGraphNode, "id" | "createdAt"> & { id?: string; createdAt?: string; updatedAt?: string },
): Promise<SyncGraphNode> {
	const db = await getDb();
	const id = node.id ?? makeId("node");
	const now = new Date().toISOString();
	let createdAt = node.createdAt;
	if (!createdAt && node.id) {
		const existing = await db.getFirstAsync<{ created_at: string }>("SELECT created_at FROM graph_nodes WHERE id = ?", [id]);
		createdAt = existing?.created_at;
	}
	createdAt = createdAt ?? now;
	const updatedAt = node.updatedAt ?? now;
	await db.runAsync(
		"INSERT OR REPLACE INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, 0)",
		[id, node.name.trim(), node.statement.trim(), node.sessionId ?? null, createdAt, updatedAt],
	);
	return { id, name: node.name.trim(), statement: node.statement.trim(), sessionId: node.sessionId, createdAt, updatedAt };
}

export async function deleteGraphNode(id: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		await db.runAsync("UPDATE graph_nodes SET deleted = 1, updated_at = ? WHERE id = ?", [now, id]);
		await db.runAsync(
			"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('node', ?, ?)",
			[id, now],
		);
	});
}

export async function addGraphChain(chain: Omit<SyncGraphChain, "id" | "createdAt"> & { id?: string; createdAt?: string }): Promise<void> {
	const db = await getDb();
	const id = chain.id ?? `${chain.conclusion}::${chain.premises.join("|")}`;
	const createdAt = chain.createdAt ?? new Date().toISOString();
	await db.runAsync(
		"INSERT OR IGNORE INTO graph_chains (id, premises_json, conclusion, session_id, created_at) VALUES (?, ?, ?, ?, ?)",
		[id, JSON.stringify(chain.premises), chain.conclusion, chain.sessionId ?? null, createdAt],
	);
}

// ── Flashcards ───────────────────────────────────────────────────────────────

export async function listFlashcards(): Promise<SyncFlashcard[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		id: string; deck: string; front: string; back: string; due_at: string;
		interval_days: number; ease: number; reps: number; lapses: number; updated_at: string;
	}>("SELECT * FROM flashcards WHERE deleted = 0 ORDER BY due_at ASC");
	return rows.map((r) => ({
		id: r.id,
		deck: r.deck,
		front: r.front,
		back: r.back,
		dueAt: r.due_at,
		intervalDays: r.interval_days,
		ease: r.ease,
		reps: r.reps,
		lapses: r.lapses,
		updatedAt: r.updated_at,
	}));
}

export async function saveFlashcard(
	card: SyncFlashcard,
	options?: { logReview?: boolean },
): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		`INSERT OR REPLACE INTO flashcards
		(id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			card.id, card.deck.trim() || "General", card.front.trim(), card.back.trim(),
			card.dueAt, card.intervalDays, card.ease, card.reps, card.lapses, card.updatedAt,
			card.deleted ? 1 : 0,
		],
	);
	if (options?.logReview && !card.deleted) {
		await logStudyEvent("review");
	}
}

export async function deleteFlashcard(id: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE flashcards SET deleted = 1, updated_at = ? WHERE id = ?", [new Date().toISOString(), id]);
}

// ── Study Metadata & Events ──────────────────────────────────────────────────

export async function getMeta(key: string): Promise<string | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM study_meta WHERE key = ?", [key]);
	return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES (?, ?)", [key, value]);
}

export async function getChatDraft(chatKey: string): Promise<string> {
	return (await getMeta(`draft:chat:${chatKey}`)) ?? "";
}

export async function setChatDraft(chatKey: string, text: string): Promise<void> {
	const db = await getDb();
	const key = `draft:chat:${chatKey}`;
	if (!text) {
		await db.runAsync("DELETE FROM study_meta WHERE key = ?", [key]);
	} else {
		await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES (?, ?)", [key, text]);
	}
}

export async function getQuestionDraft(messageId: string): Promise<string | null> {
	return getMeta(`draft:q:${messageId}`);
}

export async function setQuestionDraft(messageId: string, json: string | null): Promise<void> {
	const db = await getDb();
	const key = `draft:q:${messageId}`;
	if (!json) {
		await db.runAsync("DELETE FROM study_meta WHERE key = ?", [key]);
	} else {
		await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES (?, ?)", [key, json]);
	}
}

export async function logStudyEvent(kind: "review" | "focus" | "chat"): Promise<void> {
	const db = await getDb();
	await db.runAsync(
		"INSERT INTO study_events (id, kind, created_at) VALUES (?, ?, ?)",
		[makeId("ev"), kind, new Date().toISOString()],
	);
}

/** Reads durable historical timestamps (never overwritten `updated_at`). */
export async function getStudyActivityDates(): Promise<string[]> {
	const db = await getDb();
	const userMsgs = await db.getAllAsync<{ created_at: string }>("SELECT created_at FROM messages WHERE role = 'user'");
	const events = await db.getAllAsync<{ created_at: string }>("SELECT created_at FROM study_events");
	return [...userMsgs, ...events].map((r) => r.created_at);
}

// ── Sync Export / Merge ──────────────────────────────────────────────────────

/** Single-query export (no N+1) including `deleted = 1` flashcards for sync propagation. */
export async function exportLocalBundle(): Promise<SyncBundle> {
	const db = await getDb();
	const [chatRows, msgRows, nodes, chains, cardRows, tombstones] = await Promise.all([
		db.getAllAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string }>(
			"SELECT * FROM chats ORDER BY updated_at DESC",
		),
		db.getAllAsync<{
			id: string; chat_id: string; role: string; text: string; question_json: string | null;
			answer_json: string | null; plan_json: string | null; thinking: string | null; confidence: number | null; created_at: string;
		}>("SELECT * FROM messages ORDER BY created_at ASC"),
		listGraphNodes(),
		listGraphChains(),
		db.getAllAsync<{
			id: string; deck: string; front: string; back: string; due_at: string;
			interval_days: number; ease: number; reps: number; lapses: number; updated_at: string; deleted: number;
		}>("SELECT * FROM flashcards"),
		db.getAllAsync<{ kind: string; id: string }>("SELECT kind, id FROM deleted_tombstones"),
	]);

	const msgsByChat = new Map<string, SyncMessage[]>();
	for (const m of msgRows) {
		const list = msgsByChat.get(m.chat_id) ?? [];
		list.push({
			id: m.id,
			role: m.role === "assistant" ? "assistant" : "user",
			text: m.text,
			questionJson: m.question_json ?? undefined,
			answerJson: m.answer_json ?? undefined,
			planJson: m.plan_json ?? undefined,
			thinking: m.thinking ?? undefined,
			confidence: typeof m.confidence === "number" ? m.confidence : undefined,
			createdAt: m.created_at,
		});
		msgsByChat.set(m.chat_id, list);
	}

	const chats: SyncChat[] = chatRows.map((r) => ({
		id: r.id,
		title: r.title,
		kind: r.kind === "practice" ? "practice" : "teach",
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		messages: msgsByChat.get(r.id) ?? [],
	}));

	const flashcards: SyncFlashcard[] = cardRows.map((r) => ({
		id: r.id,
		deck: r.deck,
		front: r.front,
		back: r.back,
		dueAt: r.due_at,
		intervalDays: r.interval_days,
		ease: r.ease,
		reps: r.reps,
		lapses: r.lapses,
		updatedAt: r.updated_at,
		deleted: r.deleted === 1,
	}));

	return {
		version: 1,
		exportedAt: new Date().toISOString(),
		chats,
		nodes,
		chains,
		flashcards,
		deletedChatIds: tombstones.filter((t) => t.kind === "chat").map((t) => t.id),
		deletedNodeIds: tombstones.filter((t) => t.kind === "node").map((t) => t.id),
	};
}

/** Transactional merge respecting local tombstones and deduping strictly by message id. */
export async function mergeRemoteBundle(bundle: SyncBundle): Promise<{ chats: number; nodes: number; cards: number }> {
	const db = await getDb();
	let chatsCount = 0;
	let nodesCount = 0;
	let cardsCount = 0;

	await db.withTransactionAsync(async () => {
		const localTombs = await db.getAllAsync<{ kind: string; id: string }>("SELECT kind, id FROM deleted_tombstones");
		const deletedChats = new Set([
			...(bundle.deletedChatIds ?? []),
			...localTombs.filter((t) => t.kind === "chat").map((t) => t.id),
		]);
		const deletedNodes = new Set([
			...(bundle.deletedNodeIds ?? []),
			...localTombs.filter((t) => t.kind === "node").map((t) => t.id),
		]);

		for (const id of bundle.deletedChatIds ?? []) {
			await db.runAsync("DELETE FROM messages WHERE chat_id = ?", [id]);
			await db.runAsync("DELETE FROM chats WHERE id = ?", [id]);
			await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('chat', ?, ?)", [id, new Date().toISOString()]);
		}
		for (const id of bundle.deletedNodeIds ?? []) {
			await db.runAsync("UPDATE graph_nodes SET deleted = 1 WHERE id = ?", [id]);
			await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('node', ?, ?)", [id, new Date().toISOString()]);
		}

		for (const chat of bundle.chats) {
			if (deletedChats.has(chat.id) || chat.messages.length === 0) continue;
			const existing = await db.getFirstAsync<{ updated_at: string; title: string }>(
				"SELECT updated_at, title FROM chats WHERE id = ?",
				[chat.id],
			);
			if (!existing) {
				await db.runAsync(
					"INSERT INTO chats (id, title, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
					[chat.id, chat.title, chat.kind, chat.createdAt, chat.updatedAt],
				);
				chatsCount += 1;
			} else if (Date.parse(chat.updatedAt) > Date.parse(existing.updated_at)) {
				await db.runAsync(
					"UPDATE chats SET title = ?, updated_at = ? WHERE id = ?",
					[chat.title, chat.updatedAt, chat.id],
				);
			}
			// Deduplicate strictly by message.id so repeated replies like "I don't know." are never dropped
			for (const msg of chat.messages) {
				await db.runAsync(
					"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, answer_json, plan_json, thinking, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
					[msg.id, chat.id, msg.role, msg.text, msg.questionJson ?? null, msg.answerJson ?? null, msg.planJson ?? null, msg.thinking ?? null, msg.confidence ?? null, msg.createdAt],
				);
				if (msg.planJson) {
					await db.runAsync("UPDATE messages SET plan_json = ? WHERE id = ? AND plan_json IS NULL", [msg.planJson, msg.id]);
				}
				if (msg.answerJson) {
					await db.runAsync("UPDATE messages SET answer_json = ? WHERE id = ? AND answer_json IS NULL", [msg.answerJson, msg.id]);
				}
			}
		}

		for (const node of bundle.nodes) {
			if (node.deleted || deletedNodes.has(node.id)) continue;
			const existing = await db.getFirstAsync<{ id: string; created_at: string; updated_at: string | null }>(
				"SELECT id, created_at, updated_at FROM graph_nodes WHERE id = ?",
				[node.id],
			);
			const incomingTs = Date.parse(node.updatedAt || node.createdAt) || 0;
			if (!existing) {
				await db.runAsync(
					"INSERT INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, 0)",
					[node.id, node.name, node.statement, node.sessionId ?? null, node.createdAt, node.updatedAt ?? node.createdAt],
				);
				nodesCount += 1;
			} else {
				const localTs = Date.parse(existing.updated_at || existing.created_at) || 0;
				if (incomingTs > localTs) {
					await db.runAsync(
						"UPDATE graph_nodes SET name = ?, statement = ?, updated_at = ?, deleted = 0 WHERE id = ?",
						[node.name, node.statement, node.updatedAt ?? node.createdAt, node.id],
					);
					nodesCount += 1;
				}
			}
		}

		for (const chain of bundle.chains) {
			await db.runAsync(
				"INSERT OR IGNORE INTO graph_chains (id, premises_json, conclusion, session_id, created_at) VALUES (?, ?, ?, ?, ?)",
				[chain.id, JSON.stringify(chain.premises), chain.conclusion, chain.sessionId ?? null, chain.createdAt],
			);
		}

		for (const card of bundle.flashcards) {
			const existing = await db.getFirstAsync<{ updated_at: string }>(
				"SELECT updated_at FROM flashcards WHERE id = ?",
				[card.id],
			);
			if (!existing || Date.parse(card.updatedAt) > Date.parse(existing.updated_at)) {
				await db.runAsync(
					`INSERT OR REPLACE INTO flashcards
					(id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[
						card.id, card.deck.trim() || "General", card.front.trim(), card.back.trim(),
						card.dueAt, card.intervalDays, card.ease, card.reps, card.lapses, card.updatedAt,
						card.deleted ? 1 : 0,
					],
				);
				cardsCount += 1;
			}
		}
	});

	return { chats: chatsCount, nodes: nodesCount, cards: cardsCount };
}
