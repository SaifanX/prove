import * as SQLite from "expo-sqlite";
import type { SyncBundle, SyncChat, SyncFlashcard, SyncGraphChain, SyncGraphNode, SyncMessage } from "../types";

let dbInstance: SQLite.SQLiteDatabase | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
	if (dbInstance) return dbInstance;
	const db = await SQLite.openDatabaseAsync("learnharness.db");
	await db.execAsync(`
		PRAGMA journal_mode = WAL;
		CREATE TABLE IF NOT EXISTS chats (
			id TEXT PRIMARY KEY,
			title TEXT NOT NULL,
			kind TEXT NOT NULL,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS messages (
			id TEXT PRIMARY KEY,
			chat_id TEXT NOT NULL,
			role TEXT NOT NULL,
			text TEXT NOT NULL,
			question_json TEXT,
			thinking TEXT,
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
	dbInstance = db;
	return db;
}

export function makeId(prefix: string): string {
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ── Chats & Messages ─────────────────────────────────────────────────────────

export async function listChats(): Promise<SyncChat[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string }>(
		"SELECT * FROM chats ORDER BY updated_at DESC",
	);
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		kind: r.kind === "practice" ? "practice" : "teach",
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		messages: [],
	}));
}

export async function getChatWithMessages(chatId: string): Promise<SyncChat | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string }>(
		"SELECT * FROM chats WHERE id = ?",
		[chatId],
	);
	if (!row) return null;
	const msgs = await db.getAllAsync<{
		id: string; role: string; text: string; question_json: string | null;
		thinking: string | null; confidence: number | null; created_at: string;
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
			thinking: m.thinking ?? undefined,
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
	await db.runAsync("DELETE FROM messages WHERE chat_id = ?", [chatId]);
	await db.runAsync("DELETE FROM chats WHERE id = ?", [chatId]);
	await db.runAsync(
		"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('chat', ?, ?)",
		[chatId, new Date().toISOString()],
	);
}

export async function addMessage(
	chatId: string,
	message: Omit<SyncMessage, "id" | "createdAt"> & { id?: string; createdAt?: string },
): Promise<SyncMessage> {
	const db = await getDb();
	const id = message.id ?? makeId("msg");
	const createdAt = message.createdAt ?? new Date().toISOString();
	await db.runAsync(
		"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, thinking, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		[
			id, chatId, message.role, message.text,
			message.questionJson ?? null,
			message.thinking ?? null,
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
		thinking: message.thinking,
		confidence: message.confidence,
		createdAt,
	};
}

// ── Knowledge Graph ──────────────────────────────────────────────────────────

export async function listGraphNodes(): Promise<SyncGraphNode[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; name: string; statement: string; session_id: string | null; created_at: string }>(
		"SELECT * FROM graph_nodes WHERE deleted = 0 ORDER BY created_at DESC",
	);
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		statement: r.statement,
		sessionId: r.session_id ?? undefined,
		createdAt: r.created_at,
	}));
}

export async function listGraphChains(): Promise<SyncGraphChain[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; premises_json: string; conclusion: string; session_id: string | null; created_at: string }>(
		"SELECT * FROM graph_chains ORDER BY created_at DESC",
	);
	return rows.map((r) => ({
		id: r.id,
		premises: JSON.parse(r.premises_json) as string[],
		conclusion: r.conclusion,
		sessionId: r.session_id ?? undefined,
		createdAt: r.created_at,
	}));
}

export async function upsertGraphNode(node: Omit<SyncGraphNode, "id" | "createdAt"> & { id?: string; createdAt?: string }): Promise<SyncGraphNode> {
	const db = await getDb();
	const id = node.id ?? makeId("node");
	const createdAt = node.createdAt ?? new Date().toISOString();
	await db.runAsync(
		"INSERT OR REPLACE INTO graph_nodes (id, name, statement, session_id, created_at, deleted) VALUES (?, ?, ?, ?, ?, 0)",
		[id, node.name.trim(), node.statement.trim(), node.sessionId ?? null, createdAt],
	);
	return { id, name: node.name.trim(), statement: node.statement.trim(), sessionId: node.sessionId, createdAt };
}

export async function deleteGraphNode(id: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE graph_nodes SET deleted = 1 WHERE id = ?", [id]);
	await db.runAsync(
		"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('node', ?, ?)",
		[id, new Date().toISOString()],
	);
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

export async function saveFlashcard(card: SyncFlashcard): Promise<void> {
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
}

export async function deleteFlashcard(id: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("UPDATE flashcards SET deleted = 1, updated_at = ? WHERE id = ?", [new Date().toISOString(), id]);
}

// ── Study Metadata ───────────────────────────────────────────────────────────

export async function getMeta(key: string): Promise<string | null> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM study_meta WHERE key = ?", [key]);
	return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES (?, ?)", [key, value]);
}

export async function getStudyActivityDates(): Promise<string[]> {
	const db = await getDb();
	const chatDates = await db.getAllAsync<{ updated_at: string }>("SELECT updated_at FROM chats");
	const cardDates = await db.getAllAsync<{ updated_at: string }>("SELECT updated_at FROM flashcards WHERE reps > 0");
	return [...chatDates, ...cardDates].map((r) => r.updated_at);
}

// ── Sync Export / Merge ──────────────────────────────────────────────────────

export async function exportLocalBundle(): Promise<SyncBundle> {
	const db = await getDb();
	const summaries = await listChats();
	const chats: SyncChat[] = [];
	for (const s of summaries) {
		const full = await getChatWithMessages(s.id);
		if (full) chats.push(full);
	}
	const nodes = await listGraphNodes();
	const chains = await listGraphChains();
	const flashcards = await listFlashcards();
	const tombstones = await db.getAllAsync<{ kind: string; id: string }>("SELECT kind, id FROM deleted_tombstones");
	const deletedChatIds = tombstones.filter((t) => t.kind === "chat").map((t) => t.id);
	const deletedNodeIds = tombstones.filter((t) => t.kind === "node").map((t) => t.id);

	return {
		version: 1,
		exportedAt: new Date().toISOString(),
		chats,
		nodes,
		chains,
		flashcards,
		deletedChatIds,
		deletedNodeIds,
	};
}

export async function mergeRemoteBundle(bundle: SyncBundle): Promise<{ chats: number; nodes: number; cards: number }> {
	const db = await getDb();
	let chatsCount = 0;
	let nodesCount = 0;
	let cardsCount = 0;

	const deletedChats = new Set(bundle.deletedChatIds ?? []);
	for (const id of deletedChats) {
		await db.runAsync("DELETE FROM messages WHERE chat_id = ?", [id]);
		await db.runAsync("DELETE FROM chats WHERE id = ?", [id]);
	}

	const deletedNodes = new Set(bundle.deletedNodeIds ?? []);
	for (const id of deletedNodes) {
		await db.runAsync("UPDATE graph_nodes SET deleted = 1 WHERE id = ?", [id]);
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
		// Deduplicate by both message id AND (role, normalized text) inside the chat
		const existingMsgs = await db.getAllAsync<{ id: string; role: string; text: string }>(
			"SELECT id, role, text FROM messages WHERE chat_id = ?",
			[chat.id],
		);
		const seenIds = new Set(existingMsgs.map((m) => m.id));
		const seenSigs = new Set(existingMsgs.map((m) => `${m.role}::${m.text.trim()}`));
		for (const msg of chat.messages) {
			const sig = `${msg.role}::${msg.text.trim()}`;
			if (seenIds.has(msg.id) || seenSigs.has(sig)) continue;
			await db.runAsync(
				"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, thinking, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				[msg.id, chat.id, msg.role, msg.text, msg.questionJson ?? null, msg.thinking ?? null, msg.confidence ?? null, msg.createdAt],
			);
			seenIds.add(msg.id);
			seenSigs.add(sig);
		}
	}

	for (const node of bundle.nodes) {
		if (node.deleted || deletedNodes.has(node.id)) continue;
		const exists = await db.getFirstAsync<{ id: string }>("SELECT id FROM graph_nodes WHERE id = ?", [node.id]);
		if (!exists) {
			await db.runAsync(
				"INSERT INTO graph_nodes (id, name, statement, session_id, created_at, deleted) VALUES (?, ?, ?, ?, ?, 0)",
				[node.id, node.name, node.statement, node.sessionId ?? null, node.createdAt],
			);
			nodesCount += 1;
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
			await saveFlashcard(card);
			cardsCount += 1;
		}
	}

	return { chats: chatsCount, nodes: nodesCount, cards: cardsCount };
}
