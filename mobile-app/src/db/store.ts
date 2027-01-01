import * as SQLite from "expo-sqlite";
import { mergeFlashcardThreeWay, threeWayMergeFields } from "../lib/sync-conflict";
import type {
	SideThread,
	SideThreadMessage,
	SyncBundle,
	SyncChat,
	SyncConflictRecord,
	SyncEntityKind,
	SyncFlashcard,
	SyncGraphChain,
	SyncGraphNode,
	SyncMessage,
	SyncNote,
	SyncOnboardingState,
	SyncOutboxOp,
	SyncStudyEvent,
	SyncTopic,
} from "../types";

export type StoreChangeArea = "chats" | "messages" | "graph" | "flashcards" | "study" | "sync" | "knowledge" | "onboarding";
type StoreChangeListener = (area: StoreChangeArea) => void;
const storeListeners = new Set<StoreChangeListener>();

export function subscribeStoreChanges(listener: StoreChangeListener): () => void {
	storeListeners.add(listener);
	return () => {
		storeListeners.delete(listener);
	};
}

function emitStoreChange(area: StoreChangeArea): void {
	for (const fn of storeListeners) {
		try {
			fn(area);
		} catch {
			// ignore listener errors
		}
	}
}

export function localDateKey(d = new Date()): string {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd}`;
}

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
				pinned INTEGER DEFAULT 0,
				version INTEGER DEFAULT 1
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
				attachment_json TEXT,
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
				deleted INTEGER DEFAULT 0,
				version INTEGER DEFAULT 1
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
				deleted INTEGER DEFAULT 0,
				version INTEGER DEFAULT 1
			);
			CREATE TABLE IF NOT EXISTS study_meta (
				key TEXT PRIMARY KEY,
				value TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS study_events (
				id TEXT PRIMARY KEY,
				date_key TEXT,
				kind TEXT NOT NULL,
				minutes INTEGER DEFAULT 0,
				created_at TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS idx_study_events_created ON study_events(created_at);
			CREATE TABLE IF NOT EXISTS deleted_tombstones (
				kind TEXT NOT NULL,
				id TEXT NOT NULL,
				deleted_at TEXT NOT NULL,
				PRIMARY KEY (kind, id)
			);
			CREATE TABLE IF NOT EXISTS sync_outbox (
				op_id TEXT PRIMARY KEY,
				entity_kind TEXT NOT NULL,
				entity_id TEXT NOT NULL,
				action TEXT NOT NULL,
				base_version INTEGER NOT NULL,
				payload_json TEXT NOT NULL,
				created_at TEXT NOT NULL,
				attempts INTEGER DEFAULT 0,
				last_error TEXT,
				next_retry_at TEXT
			);
			CREATE INDEX IF NOT EXISTS idx_sync_outbox_created ON sync_outbox(created_at ASC);
			CREATE TABLE IF NOT EXISTS sync_baselines (
				entity_kind TEXT NOT NULL,
				entity_id TEXT NOT NULL,
				version INTEGER NOT NULL,
				snapshot_json TEXT NOT NULL,
				synced_at TEXT NOT NULL,
				PRIMARY KEY (entity_kind, entity_id)
			);
			CREATE TABLE IF NOT EXISTS sync_conflicts (
				id TEXT PRIMARY KEY,
				entity_kind TEXT NOT NULL,
				entity_id TEXT NOT NULL,
				title TEXT NOT NULL,
				conflict_fields_json TEXT NOT NULL,
				local_json TEXT NOT NULL,
				remote_json TEXT NOT NULL,
				base_json TEXT NOT NULL,
				created_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS topics (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				description TEXT,
				color TEXT,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				deleted INTEGER DEFAULT 0,
				version INTEGER DEFAULT 1
			);
			CREATE TABLE IF NOT EXISTS notes (
				id TEXT PRIMARY KEY,
				topic_id TEXT,
				title TEXT NOT NULL,
				content TEXT NOT NULL,
				linked_node_ids_json TEXT,
				linked_chat_ids_json TEXT,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				deleted INTEGER DEFAULT 0,
				version INTEGER DEFAULT 1
			);
			CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(deleted, updated_at DESC);
		`);
		// Safe column migrations for existing installs
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN thinking TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN confidence INTEGER"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN answer_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN plan_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN focus_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN agent_steps_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE messages ADD COLUMN attachment_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE graph_nodes ADD COLUMN updated_at TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE graph_nodes ADD COLUMN version INTEGER DEFAULT 1"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN pinned INTEGER DEFAULT 0"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN version INTEGER DEFAULT 1"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE flashcards ADD COLUMN version INTEGER DEFAULT 1"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE study_events ADD COLUMN date_key TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE study_events ADD COLUMN minutes INTEGER DEFAULT 0"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE study_events ADD COLUMN meta_json TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN mode TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN topic_id TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE chats ADD COLUMN archived INTEGER DEFAULT 0"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE graph_nodes ADD COLUMN topic_id TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE flashcards ADD COLUMN topic_id TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE flashcards ADD COLUMN source_note_id TEXT"); } catch { /* exists */ }
		try { await db.execAsync("ALTER TABLE flashcards ADD COLUMN source_node_id TEXT"); } catch { /* exists */ }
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

async function enqueueOutboxOp(
	db: SQLite.SQLiteDatabase,
	entityKind: SyncEntityKind,
	entityId: string,
	action: "upsert" | "delete" | "merge",
	baseVersion: number,
	payload: unknown,
): Promise<string> {
	const opId = makeId("op");
	await db.runAsync(
		`INSERT INTO sync_outbox (op_id, entity_kind, entity_id, action, base_version, payload_json, created_at, attempts, last_error, next_retry_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL)`,
		[opId, entityKind, entityId, action, baseVersion, JSON.stringify(payload), new Date().toISOString()],
	);
	emitStoreChange("sync");
	return opId;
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
	const row = await db.getFirstAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string; version?: number }>(
		"SELECT * FROM chats WHERE id = ?",
		[chatId],
	);
	if (!row) return null;
	const msgs = await db.getAllAsync<{
		id: string; role: string; text: string; question_json: string | null; answer_json: string | null; plan_json: string | null;
		thinking: string | null; agent_steps_json: string | null; attachment_json: string | null; confidence: number | null; created_at: string;
	}>("SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC", [chatId]);
	return {
		id: row.id,
		title: row.title,
		kind: row.kind === "practice" ? "practice" : "teach",
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		version: row.version ?? 1,
		messages: msgs.map((m) => ({
			id: m.id,
			role: m.role === "assistant" ? "assistant" : "user",
			text: m.text,
			questionJson: m.question_json ?? undefined,
			answerJson: m.answer_json ?? undefined,
			planJson: m.plan_json ?? undefined,
			thinking: m.thinking ?? undefined,
			agentStepsJson: m.agent_steps_json ?? undefined,
			attachmentJson: m.attachment_json ?? undefined,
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
	await db.withTransactionAsync(async () => {
		await db.runAsync(
			"INSERT INTO chats (id, title, kind, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)",
			[id, clean, kind, now, now],
		);
		await enqueueOutboxOp(db, "chat", id, "upsert", 1, { id, title: clean, kind, updatedAt: now });
	});
	emitStoreChange("chats");
	return { id, title: clean, kind, createdAt: now, updatedAt: now, version: 1, messages: [] };
}

export async function renameChat(chatId: string, title: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	const clean = title.trim();
	await db.withTransactionAsync(async () => {
		const row = await db.getFirstAsync<{ version?: number }>("SELECT version FROM chats WHERE id = ?", [chatId]);
		const nextVer = (row?.version ?? 1) + 1;
		await db.runAsync("UPDATE chats SET title = ?, updated_at = ?, version = ? WHERE id = ?", [clean, now, nextVer, chatId]);
		await enqueueOutboxOp(db, "chat", chatId, "upsert", nextVer, { id: chatId, title: clean, updatedAt: now });
	});
	emitStoreChange("chats");
}

export async function deleteChat(chatId: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		await db.runAsync("DELETE FROM messages WHERE chat_id = ?", [chatId]);
		await db.runAsync("DELETE FROM chats WHERE id = ?", [chatId]);
		await db.runAsync(
			"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('chat', ?, ?)",
			[chatId, now],
		);
		await db.runAsync("DELETE FROM sync_conflicts WHERE entity_kind = 'chat' AND entity_id = ?", [chatId]);
		await enqueueOutboxOp(db, "chat", chatId, "delete", 1, { id: chatId, deletedAt: now });
	});
	emitStoreChange("chats");
}

export async function saveMessageAnswer(messageId: string, answerJson: string): Promise<void> {
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		await db.runAsync("UPDATE messages SET answer_json = ? WHERE id = ?", [answerJson, messageId]);
		await enqueueOutboxOp(db, "message", messageId, "upsert", 1, { id: messageId, answerJson });
	});
	emitStoreChange("messages");
}

export async function deleteMessage(messageId: string): Promise<void> {
	const db = await getDb();
	await db.runAsync("DELETE FROM messages WHERE id = ?", [messageId]);
	emitStoreChange("messages");
}

export async function addMessage(
	chatId: string,
	message: Omit<SyncMessage, "id" | "createdAt"> & { id?: string; createdAt?: string },
): Promise<SyncMessage> {
	const db = await getDb();
	const id = message.id ?? makeId("msg");
	const createdAt = message.createdAt ?? new Date().toISOString();
	await db.withTransactionAsync(async () => {
		await db.runAsync(
			"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, answer_json, plan_json, focus_json, thinking, agent_steps_json, attachment_json, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
			[
				id, chatId, message.role, message.text,
				message.questionJson ?? null,
				message.answerJson ?? null,
				message.planJson ?? null,
				message.focusJson ?? null,
				message.thinking ?? null,
				message.agentStepsJson ?? null,
				message.attachmentJson ?? null,
				typeof message.confidence === "number" ? message.confidence : null,
				createdAt,
			],
		);
		await db.runAsync("UPDATE chats SET updated_at = ? WHERE id = ?", [createdAt, chatId]);
		await enqueueOutboxOp(db, "message", id, "upsert", 1, { id, chatId, role: message.role, createdAt });
	});
	emitStoreChange("messages");
	emitStoreChange("chats");
	return {
		id,
		role: message.role,
		text: message.text,
		questionJson: message.questionJson,
		answerJson: message.answerJson,
		planJson: message.planJson,
		focusJson: message.focusJson,
		thinking: message.thinking,
		agentStepsJson: message.agentStepsJson,
		attachmentJson: message.attachmentJson,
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
		version?: number;
	}>("SELECT * FROM graph_nodes WHERE deleted = 0 ORDER BY created_at DESC");
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		statement: r.statement,
		sessionId: r.session_id ?? undefined,
		createdAt: r.created_at,
		updatedAt: r.updated_at ?? r.created_at,
		version: r.version ?? 1,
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
	let nextVer = node.version ?? 1;
	await db.withTransactionAsync(async () => {
		const existing = node.id
			? await db.getFirstAsync<{ created_at: string; version?: number }>("SELECT created_at, version FROM graph_nodes WHERE id = ?", [id])
			: null;
		if (!createdAt && existing) createdAt = existing.created_at;
		if (existing) nextVer = (existing.version ?? 1) + 1;
		createdAt = createdAt ?? now;
		const updatedAt = node.updatedAt ?? now;
		await db.runAsync(
			"INSERT OR REPLACE INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
			[id, node.name.trim(), node.statement.trim(), node.sessionId ?? null, createdAt, updatedAt, nextVer],
		);
		await enqueueOutboxOp(db, "node", id, "upsert", nextVer, {
			id,
			name: node.name.trim(),
			statement: node.statement.trim(),
			updatedAt,
			version: nextVer,
		});
	});
	const updatedAt = node.updatedAt ?? now;
	emitStoreChange("graph");
	return { id, name: node.name.trim(), statement: node.statement.trim(), sessionId: node.sessionId, createdAt: createdAt ?? now, updatedAt, version: nextVer };
}

export async function deleteGraphNode(id: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		const existing = await db.getFirstAsync<{ version?: number }>("SELECT version FROM graph_nodes WHERE id = ?", [id]);
		const nextVer = (existing?.version ?? 1) + 1;
		await db.runAsync("UPDATE graph_nodes SET deleted = 1, updated_at = ?, version = ? WHERE id = ?", [now, nextVer, id]);
		await db.runAsync(
			"INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('node', ?, ?)",
			[id, now],
		);
		await db.runAsync("DELETE FROM sync_conflicts WHERE entity_kind = 'node' AND entity_id = ?", [id]);
		await enqueueOutboxOp(db, "node", id, "delete", nextVer, { id, deletedAt: now, version: nextVer });
	});
	emitStoreChange("graph");
}

export async function addGraphChain(chain: Omit<SyncGraphChain, "id" | "createdAt"> & { id?: string; createdAt?: string }): Promise<void> {
	const db = await getDb();
	const id = chain.id ?? `${chain.conclusion}::${chain.premises.join("|")}`;
	const createdAt = chain.createdAt ?? new Date().toISOString();
	await db.withTransactionAsync(async () => {
		await db.runAsync(
			"INSERT OR IGNORE INTO graph_chains (id, premises_json, conclusion, session_id, created_at) VALUES (?, ?, ?, ?, ?)",
			[id, JSON.stringify(chain.premises), chain.conclusion, chain.sessionId ?? null, createdAt],
		);
		await enqueueOutboxOp(db, "chain", id, "upsert", 1, { id, conclusion: chain.conclusion, premises: chain.premises });
	});
	emitStoreChange("graph");
}

// ── Flashcards ───────────────────────────────────────────────────────────────

export async function listFlashcards(): Promise<SyncFlashcard[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		id: string; deck: string; front: string; back: string; due_at: string;
		interval_days: number; ease: number; reps: number; lapses: number; updated_at: string; version?: number;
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
		version: r.version ?? 1,
	}));
}

export async function saveFlashcard(
	card: SyncFlashcard,
	options?: { logReview?: boolean },
): Promise<void> {
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		const existing = await db.getFirstAsync<{ version?: number }>("SELECT version FROM flashcards WHERE id = ?", [card.id]);
		const nextVer = (existing ? (existing.version ?? 1) + 1 : card.version ?? 1);
		await db.runAsync(
			`INSERT OR REPLACE INTO flashcards
			(id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted, version)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			[
				card.id, card.deck.trim() || "General", card.front.trim(), card.back.trim(),
				card.dueAt, card.intervalDays, card.ease, card.reps, card.lapses, card.updatedAt,
				card.deleted ? 1 : 0, nextVer,
			],
		);
		await enqueueOutboxOp(db, "flashcard", card.id, card.deleted ? "delete" : "upsert", nextVer, {
			id: card.id,
			deck: card.deck.trim() || "General",
			front: card.front.trim(),
			updatedAt: card.updatedAt,
			version: nextVer,
		});
	});
	if (options?.logReview && !card.deleted) {
		await logStudyEvent("review", 1);
	}
	emitStoreChange("flashcards");
}

export async function deleteFlashcard(id: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		const existing = await db.getFirstAsync<{ version?: number }>("SELECT version FROM flashcards WHERE id = ?", [id]);
		const nextVer = (existing?.version ?? 1) + 1;
		await db.runAsync("UPDATE flashcards SET deleted = 1, updated_at = ?, version = ? WHERE id = ?", [now, nextVer, id]);
		await db.runAsync("DELETE FROM sync_conflicts WHERE entity_kind = 'flashcard' AND entity_id = ?", [id]);
		await enqueueOutboxOp(db, "flashcard", id, "delete", nextVer, { id, deletedAt: now, version: nextVer });
	});
	emitStoreChange("flashcards");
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

export async function logStudyEvent(
	kind: "review" | "focus" | "chat" | "session_study" | "intercept" | "app_leave",
	minutes = 0,
	meta?: Record<string, unknown>,
): Promise<void> {
	const db = await getDb();
	const id = makeId("ev");
	const createdAt = new Date().toISOString();
	const dateKey = localDateKey(new Date());
	const metaJson = meta ? JSON.stringify(meta) : null;
	await db.withTransactionAsync(async () => {
		await db.runAsync(
			"INSERT INTO study_events (id, date_key, kind, minutes, created_at, meta_json) VALUES (?, ?, ?, ?, ?, ?)",
			[id, dateKey, kind, minutes, createdAt, metaJson],
		);
		// Keep outbox compatible with core study_event sync kinds; local shield telemetry stays crisp offline too
		if (kind === "focus" || kind === "review" || kind === "chat" || kind === "session_study") {
			await enqueueOutboxOp(db, "study_event", id, "upsert", 1, { id, dateKey, kind, minutes, createdAt });
		}
	});
	emitStoreChange("study");
}

export interface AnalyticsRawData {
	studyEvents: {
		id: string;
		dateKey: string;
		kind: string;
		minutes: number;
		createdAt: string;
		metaJson?: string;
	}[];
	messages: {
		id: string;
		chatId: string;
		role: string;
		createdAt: string;
	}[];
	chats: {
		id: string;
		title: string;
		kind: "teach" | "practice";
		updatedAt: string;
	}[];
	calibrations: {
		confidence: number;
		isCorrect: boolean;
		createdAt: string;
	}[];
	flashcards: {
		id: string;
		deck: string;
		front: string;
		dueAt: string;
		intervalDays: number;
		ease: number;
		reps: number;
		lapses: number;
	}[];
	nodes: {
		id: string;
		name: string;
		sessionId?: string;
	}[];
	chains: {
		id: string;
		premises: string[];
		conclusion: string;
	}[];
}

export async function getAnalyticsRawData(): Promise<AnalyticsRawData> {
	const db = await getDb();
	const [eventRows, msgRows, chatRows, calRows, cardRows, nodeRows, chainRows] = await Promise.all([
		db.getAllAsync<{
			id: string;
			date_key: string | null;
			kind: string;
			minutes: number | null;
			created_at: string;
			meta_json?: string | null;
		}>("SELECT id, date_key, kind, minutes, created_at, meta_json FROM study_events ORDER BY created_at DESC LIMIT 2000"),
		db.getAllAsync<{ id: string; chat_id: string; role: string; created_at: string }>(
			"SELECT id, chat_id, role, created_at FROM messages WHERE role = 'user' ORDER BY created_at DESC LIMIT 2500",
		),
		db.getAllAsync<{ id: string; title: string; kind: string; updated_at: string }>(
			"SELECT id, title, kind, updated_at FROM chats ORDER BY updated_at DESC",
		),
		db.getAllAsync<{ confidence: number; is_correct: number; created_at: string }>(
			"SELECT confidence, is_correct, created_at FROM calibration_events ORDER BY created_at DESC LIMIT 1000",
		),
		db.getAllAsync<{
			id: string;
			deck: string;
			front: string;
			due_at: string;
			interval_days: number;
			ease: number;
			reps: number;
			lapses: number;
		}>("SELECT id, deck, front, due_at, interval_days, ease, reps, lapses FROM flashcards WHERE COALESCE(deleted, 0) = 0"),
		db.getAllAsync<{ id: string; name: string; session_id: string | null }>(
			"SELECT id, name, session_id FROM graph_nodes WHERE COALESCE(deleted, 0) = 0",
		),
		db.getAllAsync<{ id: string; premises_json: string; conclusion: string }>(
			"SELECT id, premises_json, conclusion FROM graph_chains",
		),
	]);

	return {
		studyEvents: eventRows.map((r) => ({
			id: r.id,
			dateKey: r.date_key || r.created_at.slice(0, 10),
			kind: r.kind,
			minutes: Number(r.minutes ?? 0),
			createdAt: r.created_at,
			metaJson: r.meta_json ?? undefined,
		})),
		messages: msgRows.map((m) => ({
			id: m.id,
			chatId: m.chat_id,
			role: m.role,
			createdAt: m.created_at,
		})),
		chats: chatRows.map((c) => ({
			id: c.id,
			title: c.title,
			kind: c.kind === "practice" ? "practice" : "teach",
			updatedAt: c.updated_at,
		})),
		calibrations: calRows.map((r) => ({
			confidence: r.confidence,
			isCorrect: r.is_correct === 1,
			createdAt: r.created_at,
		})),
		flashcards: cardRows.map((c) => ({
			id: c.id,
			deck: c.deck || "General",
			front: c.front,
			dueAt: c.due_at,
			intervalDays: c.interval_days,
			ease: c.ease,
			reps: c.reps,
			lapses: c.lapses,
		})),
		nodes: nodeRows.map((n) => ({
			id: n.id,
			name: n.name,
			sessionId: n.session_id ?? undefined,
		})),
		chains: chainRows.map((ch) => {
			let premises: string[] = [];
			try {
				const parsed = JSON.parse(ch.premises_json) as unknown;
				if (Array.isArray(parsed)) premises = parsed.filter((x): x is string => typeof x === "string");
			} catch { /* ignore */ }
			return { id: ch.id, premises, conclusion: ch.conclusion };
		}),
	};
}

export async function getRestDays(): Promise<string[]> {
	const raw = await getMeta("rest_days");
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw) as unknown;
		return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
	} catch {
		return [];
	}
}

export async function setRestDays(days: string[]): Promise<void> {
	const db = await getDb();
	const clean = Array.from(new Set(days)).sort();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES ('rest_days', ?)", [JSON.stringify(clean)]);
		await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES ('rest_days_updated_at', ?)", [now]);
		await enqueueOutboxOp(db, "study_prefs", "rest_days", "upsert", 1, { restDays: clean, restDaysUpdatedAt: now });
	});
	emitStoreChange("study");
}

/** Reads durable historical timestamps (never overwritten `updated_at`). */
export async function getStudyActivityDates(): Promise<string[]> {
	const db = await getDb();
	const userMsgs = await db.getAllAsync<{ created_at: string }>("SELECT created_at FROM messages WHERE role = 'user'");
	const events = await db.getAllAsync<{ date_key: string | null; created_at: string }>("SELECT date_key, created_at FROM study_events");
	return [
		...userMsgs.map((r) => r.created_at),
		...events.map((r) => r.date_key || r.created_at),
	];
}

// ── Durable Outbox & Conflict Resolution ─────────────────────────────────────

export async function listPendingSyncOps(limit = 500): Promise<SyncOutboxOp[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		op_id: string;
		entity_kind: string;
		entity_id: string;
		action: string;
		base_version: number;
		payload_json: string;
		created_at: string;
		attempts: number;
		last_error: string | null;
		next_retry_at: string | null;
	}>("SELECT * FROM sync_outbox ORDER BY created_at ASC LIMIT ?", [limit]);
	return rows.map((r) => ({
		opId: r.op_id,
		entityKind: r.entity_kind as SyncEntityKind,
		entityId: r.entity_id,
		action: (r.action as SyncOutboxOp["action"]) || "upsert",
		baseVersion: r.base_version ?? 1,
		payloadJson: r.payload_json,
		createdAt: r.created_at,
		attempts: r.attempts ?? 0,
		lastError: r.last_error,
		nextRetryAt: r.next_retry_at,
	}));
}

export async function getPendingSyncCount(): Promise<number> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ c: number }>("SELECT COUNT(*) AS c FROM sync_outbox");
	return row?.c ?? 0;
}

/** Delete ONLY ops explicitly ACKed by remote server and refresh baselines for synced entities. */
export async function acknowledgeSyncOps(opIds: string[], syncedBundle?: SyncBundle): Promise<void> {
	if (opIds.length === 0 && !syncedBundle) return;
	const db = await getDb();
	const now = new Date().toISOString();
	await db.withTransactionAsync(async () => {
		for (const opId of opIds) {
			await db.runAsync("DELETE FROM sync_outbox WHERE op_id = ?", [opId]);
		}
		if (syncedBundle) {
			for (const c of syncedBundle.chats) {
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('chat', ?, ?, ?, ?)",
					[c.id, c.version ?? 1, JSON.stringify({ id: c.id, title: c.title, kind: c.kind, updatedAt: c.updatedAt }), now],
				);
			}
			for (const n of syncedBundle.nodes) {
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('node', ?, ?, ?, ?)",
					[n.id, n.version ?? 1, JSON.stringify(n), now],
				);
			}
			for (const f of syncedBundle.flashcards) {
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('flashcard', ?, ?, ?, ?)",
					[f.id, f.version ?? 1, JSON.stringify(f), now],
				);
			}
		}
	});
	emitStoreChange("sync");
}

export async function markSyncOpsFailed(opIds: string[], error: string, retryDelayMs = 10_000): Promise<void> {
	if (opIds.length === 0) return;
	const db = await getDb();
	const nextRetryAt = new Date(Date.now() + retryDelayMs).toISOString();
	await db.withTransactionAsync(async () => {
		for (const opId of opIds) {
			await db.runAsync(
				"UPDATE sync_outbox SET attempts = attempts + 1, last_error = ?, next_retry_at = ? WHERE op_id = ?",
				[error.slice(0, 300), nextRetryAt, opId],
			);
		}
	});
	emitStoreChange("sync");
}

export async function listSyncConflicts(): Promise<SyncConflictRecord[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{
		id: string;
		entity_kind: string;
		entity_id: string;
		title: string;
		conflict_fields_json: string;
		local_json: string;
		remote_json: string;
		base_json: string;
		created_at: string;
	}>("SELECT * FROM sync_conflicts ORDER BY created_at DESC");
	return rows.map((r) => {
		let conflictFields: string[] = [];
		try {
			const parsed = JSON.parse(r.conflict_fields_json) as unknown;
			if (Array.isArray(parsed)) conflictFields = parsed.filter((x): x is string => typeof x === "string");
		} catch { /* ignore */ }
		return {
			id: r.id,
			entityKind: r.entity_kind as SyncConflictRecord["entityKind"],
			entityId: r.entity_id,
			title: r.title,
			conflictFields,
			localJson: r.local_json,
			remoteJson: r.remote_json,
			baseJson: r.base_json,
			createdAt: r.created_at,
		};
	});
}

export async function getSyncConflictCount(): Promise<number> {
	const db = await getDb();
	const row = await db.getFirstAsync<{ c: number }>("SELECT COUNT(*) AS c FROM sync_conflicts");
	return row?.c ?? 0;
}

export async function resolveSyncConflict(
	conflictId: string,
	resolution: "keep_local" | "keep_remote" | "merge_both",
): Promise<void> {
	const db = await getDb();
	const row = await db.getFirstAsync<{
		id: string;
		entity_kind: string;
		entity_id: string;
		local_json: string;
		remote_json: string;
	}>("SELECT * FROM sync_conflicts WHERE id = ?", [conflictId]);
	if (!row) return;
	const now = new Date().toISOString();

	await db.withTransactionAsync(async () => {
		if (row.entity_kind === "node") {
			const local = JSON.parse(row.local_json) as SyncGraphNode;
			const remote = JSON.parse(row.remote_json) as SyncGraphNode;
			const nextVer = Math.max(local.version ?? 1, remote.version ?? 1) + 1;
			if (resolution === "keep_remote") {
				await db.runAsync(
					"INSERT OR REPLACE INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
					[remote.id, remote.name, remote.statement, remote.sessionId ?? null, remote.createdAt, remote.updatedAt ?? now, remote.deleted ? 1 : 0, remote.version ?? nextVer],
				);
				await db.runAsync("DELETE FROM sync_outbox WHERE entity_kind = 'node' AND entity_id = ?", [remote.id]);
			} else {
				const chosen = resolution === "merge_both"
					? {
						...local,
						name: local.name === remote.name ? local.name : `${local.name} / ${remote.name}`,
						statement: local.statement === remote.statement ? local.statement : `${local.statement}\n\n---\n\n${remote.statement}`,
					}
					: local;
				await db.runAsync(
					"INSERT OR REPLACE INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
					[chosen.id, chosen.name, chosen.statement, chosen.sessionId ?? null, chosen.createdAt, now, chosen.deleted ? 1 : 0, nextVer],
				);
				await enqueueOutboxOp(db, "node", chosen.id, chosen.deleted ? "delete" : "upsert", nextVer, chosen);
			}
			await db.runAsync(
				"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('node', ?, ?, ?, ?)",
				[remote.id, remote.version ?? 1, row.remote_json, now],
			);
		} else if (row.entity_kind === "flashcard") {
			const local = JSON.parse(row.local_json) as SyncFlashcard;
			const remote = JSON.parse(row.remote_json) as SyncFlashcard;
			const nextVer = Math.max(local.version ?? 1, remote.version ?? 1) + 1;
			if (resolution === "keep_remote") {
				await db.runAsync(
					`INSERT OR REPLACE INTO flashcards (id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted, version)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[remote.id, remote.deck, remote.front, remote.back, remote.dueAt, remote.intervalDays, remote.ease, remote.reps, remote.lapses, remote.updatedAt, remote.deleted ? 1 : 0, remote.version ?? nextVer],
				);
				await db.runAsync("DELETE FROM sync_outbox WHERE entity_kind = 'flashcard' AND entity_id = ?", [remote.id]);
			} else {
				const chosen = resolution === "merge_both"
					? {
						...local,
						front: local.front === remote.front ? local.front : `${local.front}\n(${remote.front})`,
						back: local.back === remote.back ? local.back : `${local.back}\n\n---\n\n${remote.back}`,
						reps: Math.max(local.reps, remote.reps),
						lapses: Math.max(local.lapses, remote.lapses),
					}
					: local;
				await db.runAsync(
					`INSERT OR REPLACE INTO flashcards (id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted, version)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[chosen.id, chosen.deck, chosen.front, chosen.back, chosen.dueAt, chosen.intervalDays, chosen.ease, chosen.reps, chosen.lapses, now, chosen.deleted ? 1 : 0, nextVer],
				);
				await enqueueOutboxOp(db, "flashcard", chosen.id, chosen.deleted ? "delete" : "upsert", nextVer, chosen);
			}
			await db.runAsync(
				"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('flashcard', ?, ?, ?, ?)",
				[remote.id, remote.version ?? 1, row.remote_json, now],
			);
		} else if (row.entity_kind === "chat") {
			const local = JSON.parse(row.local_json) as { id: string; title: string; kind: string; version?: number };
			const remote = JSON.parse(row.remote_json) as { id: string; title: string; kind: string; updatedAt: string; version?: number };
			const nextVer = Math.max(local.version ?? 1, remote.version ?? 1) + 1;
			if (resolution === "keep_remote") {
				await db.runAsync("UPDATE chats SET title = ?, updated_at = ?, version = ? WHERE id = ?", [remote.title, remote.updatedAt, remote.version ?? nextVer, remote.id]);
				await db.runAsync("DELETE FROM sync_outbox WHERE entity_kind = 'chat' AND entity_id = ?", [remote.id]);
			} else {
				const chosenTitle = resolution === "merge_both" && local.title !== remote.title
					? `${local.title} / ${remote.title}`
					: local.title;
				await db.runAsync("UPDATE chats SET title = ?, updated_at = ?, version = ? WHERE id = ?", [chosenTitle, now, nextVer, local.id]);
				await enqueueOutboxOp(db, "chat", local.id, "upsert", nextVer, { id: local.id, title: chosenTitle, updatedAt: now });
			}
			await db.runAsync(
				"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('chat', ?, ?, ?, ?)",
				[remote.id, remote.version ?? 1, row.remote_json, now],
			);
		}
		await db.runAsync("DELETE FROM sync_conflicts WHERE id = ?", [conflictId]);
	});

	emitStoreChange("graph");
	emitStoreChange("flashcards");
	emitStoreChange("chats");
	emitStoreChange("sync");
}

// ── Sync Export / Merge ──────────────────────────────────────────────────────

/** Single-query export (no N+1) including `deleted = 1` flashcards, study events, and rest days. */
export async function exportLocalBundle(): Promise<SyncBundle> {
	const db = await getDb();
	const [chatRows, msgRows, nodes, chains, cardRows, tombstones, studyRows, restDaysRaw, restDaysUpdatedAt] = await Promise.all([
		db.getAllAsync<{ id: string; title: string; kind: string; created_at: string; updated_at: string; version?: number }>(
			"SELECT * FROM chats ORDER BY updated_at DESC",
		),
		db.getAllAsync<{
			id: string; chat_id: string; role: string; text: string; question_json: string | null;
			answer_json: string | null; plan_json: string | null; thinking: string | null;
			agent_steps_json: string | null; focus_json: string | null; attachment_json: string | null; confidence: number | null; created_at: string;
		}>("SELECT * FROM messages ORDER BY created_at ASC"),
		listGraphNodes(),
		listGraphChains(),
		db.getAllAsync<{
			id: string; deck: string; front: string; back: string; due_at: string;
			interval_days: number; ease: number; reps: number; lapses: number; updated_at: string; deleted: number; version?: number;
		}>("SELECT * FROM flashcards"),
		db.getAllAsync<{ kind: string; id: string }>("SELECT kind, id FROM deleted_tombstones"),
		db.getAllAsync<{ id: string; date_key: string | null; kind: string; minutes: number | null; created_at: string; meta_json: string | null }>(
			"SELECT id, date_key, kind, minutes, created_at, meta_json FROM study_events ORDER BY created_at DESC LIMIT 1000",
		),
		getRestDays(),
		getMeta("rest_days_updated_at"),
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
			agentStepsJson: m.agent_steps_json ?? undefined,
			focusJson: m.focus_json ?? undefined,
			attachmentJson: m.attachment_json ?? undefined,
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
		version: r.version ?? 1,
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
		version: r.version ?? 1,
	}));

	const ALLOWED_STUDY_KINDS = new Set<SyncStudyEvent["kind"]>([
		"focus",
		"review",
		"chat",
		"session_study",
		"intercept",
		"app_leave",
	]);
	const studyEvents: SyncStudyEvent[] = studyRows.map((s) => ({
		id: s.id,
		dateKey: s.date_key || s.created_at.slice(0, 10),
		kind: ALLOWED_STUDY_KINDS.has(s.kind as SyncStudyEvent["kind"]) ? (s.kind as SyncStudyEvent["kind"]) : "chat",
		minutes: s.minutes ?? 0,
		createdAt: s.created_at,
		...(s.meta_json ? { metaJson: s.meta_json } : {}),
	}));

	return {
		version: 1,
		exportedAt: new Date().toISOString(),
		chats,
		nodes,
		chains,
		flashcards,
		topics: await listTopics(),
		notes: await listNotes(),
		onboardingState: await getOnboardingState(),
		deletedChatIds: tombstones.filter((t) => t.kind === "chat").map((t) => t.id),
		deletedNodeIds: tombstones.filter((t) => t.kind === "node").map((t) => t.id),
		deletedTopicIds: tombstones.filter((t) => t.kind === "topic").map((t) => t.id),
		deletedNoteIds: tombstones.filter((t) => t.kind === "note").map((t) => t.id),
		studyEvents,
		restDays: restDaysRaw,
		restDaysUpdatedAt: restDaysUpdatedAt ?? undefined,
	};
}

/** Transactional 3-way merge respecting local tombstones, baselines, and conflict detection. */
export async function mergeRemoteBundle(bundle: SyncBundle): Promise<{ chats: number; nodes: number; cards: number; conflicts: number }> {
	const db = await getDb();
	let chatsCount = 0;
	let nodesCount = 0;
	let cardsCount = 0;
	let conflictsCount = 0;
	const now = new Date().toISOString();

	await db.withTransactionAsync(async () => {
		const [localTombs, baselineRows, pendingRows] = await Promise.all([
			db.getAllAsync<{ kind: string; id: string }>("SELECT kind, id FROM deleted_tombstones"),
			db.getAllAsync<{ entity_kind: string; entity_id: string; snapshot_json: string }>(
				"SELECT entity_kind, entity_id, snapshot_json FROM sync_baselines",
			),
			db.getAllAsync<{ entity_kind: string; entity_id: string }>("SELECT DISTINCT entity_kind, entity_id FROM sync_outbox"),
		]);

		const baselines = new Map<string, string>();
		for (const b of baselineRows) baselines.set(`${b.entity_kind}:${b.entity_id}`, b.snapshot_json);
		const pendingSet = new Set<string>(pendingRows.map((p) => `${p.entity_kind}:${p.entity_id}`));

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
			await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('chat', ?, ?)", [id, now]);
		}
		for (const id of bundle.deletedNodeIds ?? []) {
			await db.runAsync("UPDATE graph_nodes SET deleted = 1 WHERE id = ?", [id]);
			await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('node', ?, ?)", [id, now]);
		}

		for (const chat of bundle.chats) {
			if (deletedChats.has(chat.id) || chat.messages.length === 0) continue;
			const existing = await db.getFirstAsync<{ id: string; title: string; kind: string; updated_at: string; version?: number }>(
				"SELECT id, title, kind, updated_at, version FROM chats WHERE id = ?",
				[chat.id],
			);
			if (!existing) {
				await db.runAsync(
					"INSERT INTO chats (id, title, kind, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?)",
					[chat.id, chat.title, chat.kind, chat.createdAt, chat.updatedAt, chat.version ?? 1],
				);
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('chat', ?, ?, ?, ?)",
					[chat.id, chat.version ?? 1, JSON.stringify({ id: chat.id, title: chat.title, kind: chat.kind, updatedAt: chat.updatedAt }), now],
				);
				chatsCount += 1;
			} else if (existing.title !== chat.title) {
				const baseRaw = baselines.get(`chat:${chat.id}`);
				const base = baseRaw ? (JSON.parse(baseRaw) as { title: string; kind: string; updatedAt: string }) : null;
				const hasPending = pendingSet.has(`chat:${chat.id}`);
				const merge = threeWayMergeFields(
					base ? { title: base.title, kind: base.kind } : null,
					{ title: existing.title, kind: existing.kind },
					{ title: chat.title, kind: chat.kind },
					["title"],
					!hasPending && Date.parse(chat.updatedAt) > Date.parse(existing.updated_at),
				);
				if (merge.kind === "conflict") {
					await db.runAsync(
						`INSERT OR REPLACE INTO sync_conflicts (id, entity_kind, entity_id, title, conflict_fields_json, local_json, remote_json, base_json, created_at)
						VALUES (?, 'chat', ?, ?, ?, ?, ?, ?, ?)`,
						[
							`conf_chat_${chat.id}`,
							chat.id,
							existing.title,
							JSON.stringify(merge.conflictFields),
							JSON.stringify({ id: existing.id, title: existing.title, kind: existing.kind, updatedAt: existing.updated_at, version: existing.version ?? 1 }),
							JSON.stringify({ id: chat.id, title: chat.title, kind: chat.kind, updatedAt: chat.updatedAt, version: chat.version ?? 1 }),
							baseRaw ?? "{}",
							now,
						],
					);
					conflictsCount += 1;
				} else {
					await db.runAsync(
						"UPDATE chats SET title = ?, updated_at = ?, version = ? WHERE id = ?",
						[merge.merged.title, chat.updatedAt, Math.max(existing.version ?? 1, chat.version ?? 1), chat.id],
					);
					await db.runAsync(
						"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('chat', ?, ?, ?, ?)",
						[chat.id, chat.version ?? 1, JSON.stringify({ id: chat.id, title: chat.title, kind: chat.kind, updatedAt: chat.updatedAt }), now],
					);
				}
			}
			// Deduplicate strictly by message.id so repeated replies like "I don't know." are never dropped
			for (const msg of chat.messages) {
				await db.runAsync(
					"INSERT OR IGNORE INTO messages (id, chat_id, role, text, question_json, answer_json, plan_json, thinking, agent_steps_json, attachment_json, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
					[msg.id, chat.id, msg.role, msg.text, msg.questionJson ?? null, msg.answerJson ?? null, msg.planJson ?? null, msg.thinking ?? null, msg.agentStepsJson ?? null, msg.attachmentJson ?? null, msg.confidence ?? null, msg.createdAt],
				);
				if (msg.questionJson) {
					await db.runAsync("UPDATE messages SET question_json = ? WHERE id = ? AND question_json IS NULL", [msg.questionJson, msg.id]);
				}
				if (msg.planJson) {
					await db.runAsync("UPDATE messages SET plan_json = ? WHERE id = ? AND plan_json IS NULL", [msg.planJson, msg.id]);
				}
				if (msg.answerJson) {
					await db.runAsync("UPDATE messages SET answer_json = ? WHERE id = ? AND answer_json IS NULL", [msg.answerJson, msg.id]);
				}
				if (msg.thinking) {
					await db.runAsync("UPDATE messages SET thinking = ? WHERE id = ? AND thinking IS NULL", [msg.thinking, msg.id]);
				}
				if (msg.agentStepsJson) {
					await db.runAsync("UPDATE messages SET agent_steps_json = ? WHERE id = ? AND agent_steps_json IS NULL", [msg.agentStepsJson, msg.id]);
				}
				if (msg.attachmentJson) {
					await db.runAsync("UPDATE messages SET attachment_json = ? WHERE id = ? AND attachment_json IS NULL", [msg.attachmentJson, msg.id]);
				}
				if (msg.text && msg.text !== "Question" && msg.text !== "Learning Plan") {
					await db.runAsync(
						"UPDATE messages SET text = ? WHERE id = ? AND (text IS NULL OR text = '' OR text = 'Question' OR text = 'Learning Plan')",
						[msg.text, msg.id],
					);
				}
			}
		}

		for (const node of bundle.nodes) {
			if (node.deleted || deletedNodes.has(node.id)) continue;
			const existing = await db.getFirstAsync<{ id: string; name: string; statement: string; session_id: string | null; created_at: string; updated_at: string | null; deleted: number; version?: number }>(
				"SELECT * FROM graph_nodes WHERE id = ?",
				[node.id],
			);
			const incomingTs = Date.parse(node.updatedAt || node.createdAt) || 0;
			if (!existing) {
				await db.runAsync(
					"INSERT INTO graph_nodes (id, name, statement, session_id, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
					[node.id, node.name, node.statement, node.sessionId ?? null, node.createdAt, node.updatedAt ?? node.createdAt, node.version ?? 1],
				);
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('node', ?, ?, ?, ?)",
					[node.id, node.version ?? 1, JSON.stringify(node), now],
				);
				nodesCount += 1;
			} else {
				const localNode: SyncGraphNode = {
					id: existing.id,
					name: existing.name,
					statement: existing.statement,
					sessionId: existing.session_id ?? undefined,
					createdAt: existing.created_at,
					updatedAt: existing.updated_at ?? existing.created_at,
					deleted: existing.deleted === 1,
					version: existing.version ?? 1,
				};
				const localTs = Date.parse(localNode.updatedAt || localNode.createdAt) || 0;
				const baseRaw = baselines.get(`node:${node.id}`);
				const baseNode = baseRaw ? (JSON.parse(baseRaw) as SyncGraphNode) : null;
				const hasPending = pendingSet.has(`node:${node.id}`);
				const merge = threeWayMergeFields(
					baseNode as unknown as Record<string, unknown> | null,
					localNode as unknown as Record<string, unknown>,
					node as unknown as Record<string, unknown>,
					["name", "statement", "deleted"],
					!hasPending && incomingTs > localTs,
				);
				if (merge.kind === "conflict") {
					await db.runAsync(
						`INSERT OR REPLACE INTO sync_conflicts (id, entity_kind, entity_id, title, conflict_fields_json, local_json, remote_json, base_json, created_at)
						VALUES (?, 'node', ?, ?, ?, ?, ?, ?, ?)`,
						[
							`conf_node_${node.id}`,
							node.id,
							localNode.name,
							JSON.stringify(merge.conflictFields),
							JSON.stringify(localNode),
							JSON.stringify(node),
							baseRaw ?? "{}",
							now,
						],
					);
					conflictsCount += 1;
				} else {
					const m = merge.merged as unknown as SyncGraphNode;
					const changedLocally = m.name !== localNode.name || m.statement !== localNode.statement || Boolean(m.deleted) !== Boolean(localNode.deleted);
					const nextVer = Math.max(localNode.version ?? 1, node.version ?? 1);
					if (changedLocally) {
						await db.runAsync(
							"UPDATE graph_nodes SET name = ?, statement = ?, updated_at = ?, deleted = ?, version = ? WHERE id = ?",
							[m.name, m.statement, node.updatedAt ?? node.createdAt, m.deleted ? 1 : 0, nextVer, node.id],
						);
						nodesCount += 1;
						// If auto-merged cleanly across both sides (name from one, statement from other), queue back to cloud
						if (m.name !== node.name || m.statement !== node.statement) {
							await enqueueOutboxOp(db, "node", node.id, "merge", nextVer + 1, m);
						}
					}
					if (m.name === node.name && m.statement === node.statement) {
						await db.runAsync(
							"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('node', ?, ?, ?, ?)",
							[node.id, node.version ?? 1, JSON.stringify(node), now],
						);
					}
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
			const existing = await db.getFirstAsync<{
				id: string; deck: string; front: string; back: string; due_at: string;
				interval_days: number; ease: number; reps: number; lapses: number; updated_at: string; deleted: number; version?: number;
			}>("SELECT * FROM flashcards WHERE id = ?", [card.id]);
			if (!existing) {
				await db.runAsync(
					`INSERT INTO flashcards
					(id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted, version)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[
						card.id, card.deck.trim() || "General", card.front.trim(), card.back.trim(),
						card.dueAt, card.intervalDays, card.ease, card.reps, card.lapses, card.updatedAt,
						card.deleted ? 1 : 0, card.version ?? 1,
					],
				);
				await db.runAsync(
					"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('flashcard', ?, ?, ?, ?)",
					[card.id, card.version ?? 1, JSON.stringify(card), now],
				);
				cardsCount += 1;
			} else {
				const localCard: SyncFlashcard = {
					id: existing.id,
					deck: existing.deck,
					front: existing.front,
					back: existing.back,
					dueAt: existing.due_at,
					intervalDays: existing.interval_days,
					ease: existing.ease,
					reps: existing.reps,
					lapses: existing.lapses,
					updatedAt: existing.updated_at,
					deleted: existing.deleted === 1,
					version: existing.version ?? 1,
				};
				const baseRaw = baselines.get(`flashcard:${card.id}`);
				const baseCard = baseRaw ? (JSON.parse(baseRaw) as SyncFlashcard) : null;
				const hasPending = pendingSet.has(`flashcard:${card.id}`);
				const merge = !baseCard && hasPending && (localCard.front !== card.front || localCard.back !== card.back)
					? {
						kind: "conflict" as const,
						merged: localCard,
						conflictFields: ["front", "back"],
						baseUsed: card,
					}
					: mergeFlashcardThreeWay(baseCard, localCard, card);
				if (merge.kind === "conflict") {
					await db.runAsync(
						`INSERT OR REPLACE INTO sync_conflicts (id, entity_kind, entity_id, title, conflict_fields_json, local_json, remote_json, base_json, created_at)
						VALUES (?, 'flashcard', ?, ?, ?, ?, ?, ?, ?)`,
						[
							`conf_card_${card.id}`,
							card.id,
							localCard.front.slice(0, 60),
							JSON.stringify(merge.conflictFields),
							JSON.stringify(localCard),
							JSON.stringify(card),
							baseRaw ?? "{}",
							now,
						],
					);
					conflictsCount += 1;
				} else {
					const m = merge.merged;
					const differsFromLocal =
						m.deck !== localCard.deck ||
						m.front !== localCard.front ||
						m.back !== localCard.back ||
						m.dueAt !== localCard.dueAt ||
						m.reps !== localCard.reps ||
						Boolean(m.deleted) !== Boolean(localCard.deleted);
					if (differsFromLocal) {
						await db.runAsync(
							`INSERT OR REPLACE INTO flashcards
							(id, deck, front, back, due_at, interval_days, ease, reps, lapses, updated_at, deleted, version)
							VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
							[
								m.id, m.deck.trim() || "General", m.front.trim(), m.back.trim(),
								m.dueAt, m.intervalDays, m.ease, m.reps, m.lapses, m.updatedAt,
								m.deleted ? 1 : 0, m.version ?? 1,
							],
						);
						cardsCount += 1;
					}
					if (m.front === card.front && m.back === card.back && m.deck === card.deck) {
						await db.runAsync(
							"INSERT OR REPLACE INTO sync_baselines (entity_kind, entity_id, version, snapshot_json, synced_at) VALUES ('flashcard', ?, ?, ?, ?)",
							[card.id, card.version ?? 1, JSON.stringify(card), now],
						);
					}
				}
			}
		}

		for (const ev of bundle.studyEvents ?? []) {
			await db.runAsync(
				"INSERT OR IGNORE INTO study_events (id, date_key, kind, minutes, created_at, meta_json) VALUES (?, ?, ?, ?, ?, ?)",
				[ev.id, ev.dateKey, ev.kind, ev.minutes, ev.createdAt, ev.metaJson ?? null],
			);
		}

		if (bundle.restDays && bundle.restDaysUpdatedAt) {
			const localUpdatedRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM study_meta WHERE key = 'rest_days_updated_at'");
			const localTs = localUpdatedRow?.value ? Date.parse(localUpdatedRow.value) || 0 : 0;
			const remoteTs = Date.parse(bundle.restDaysUpdatedAt) || 0;
			if (remoteTs > localTs) {
				await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES ('rest_days', ?)", [JSON.stringify(bundle.restDays)]);
				await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES ('rest_days_updated_at', ?)", [bundle.restDaysUpdatedAt]);
			}
		}

		// Merge Topics
		const deletedTopics = new Set([
			...(bundle.deletedTopicIds ?? []),
			...localTombs.filter((t) => t.kind === "topic").map((t) => t.id),
		]);
		for (const tid of bundle.deletedTopicIds ?? []) {
			await db.runAsync("UPDATE topics SET deleted = 1 WHERE id = ?", [tid]);
			await db.runAsync("INSERT OR IGNORE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('topic', ?, ?)", [tid, now]);
		}
		for (const topic of bundle.topics ?? []) {
			if (deletedTopics.has(topic.id) || topic.deleted) continue;
			const existing = await db.getFirstAsync<{ id: string; name: string; description: string | null; color: string | null; created_at: string; updated_at: string; version: number | null }>(
				"SELECT id, name, description, color, created_at, updated_at, version FROM topics WHERE id = ? AND deleted = 0",
				[topic.id],
			);
			if (!existing) {
				await db.runAsync(
					"INSERT OR REPLACE INTO topics (id, name, description, color, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
					[topic.id, topic.name, topic.description ?? null, topic.color ?? null, topic.createdAt, topic.updatedAt, topic.version ?? 1],
				);
			} else if (Date.parse(topic.updatedAt) >= Date.parse(existing.updated_at)) {
				await db.runAsync(
					"UPDATE topics SET name = ?, description = ?, color = ?, updated_at = ?, version = ? WHERE id = ?",
					[topic.name, topic.description ?? null, topic.color ?? null, topic.updatedAt, Math.max(existing.version ?? 1, topic.version ?? 1), topic.id],
				);
			}
		}

		// Merge Notes with 3-way conflict detection
		const deletedNotes = new Set([
			...(bundle.deletedNoteIds ?? []),
			...localTombs.filter((t) => t.kind === "note").map((t) => t.id),
		]);
		for (const nid of bundle.deletedNoteIds ?? []) {
			await db.runAsync("UPDATE notes SET deleted = 1 WHERE id = ?", [nid]);
			await db.runAsync("INSERT OR IGNORE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('note', ?, ?)", [nid, now]);
		}
		for (const note of bundle.notes ?? []) {
			if (deletedNotes.has(note.id) || note.deleted) continue;
			const existing = await db.getFirstAsync<{ id: string; topic_id: string | null; title: string; content: string; linked_node_ids_json: string | null; linked_chat_ids_json: string | null; created_at: string; updated_at: string; version: number | null }>(
				"SELECT id, topic_id, title, content, linked_node_ids_json, linked_chat_ids_json, created_at, updated_at, version FROM notes WHERE id = ? AND deleted = 0",
				[note.id],
			);
			if (!existing) {
				await db.runAsync(
					"INSERT OR REPLACE INTO notes (id, topic_id, title, content, linked_node_ids_json, linked_chat_ids_json, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
					[
						note.id,
						note.topicId ?? null,
						note.title,
						note.content,
						note.linkedNodeIds ? JSON.stringify(note.linkedNodeIds) : null,
						note.linkedChatIds ? JSON.stringify(note.linkedChatIds) : null,
						note.createdAt,
						note.updatedAt,
						note.version ?? 1,
					],
				);
			} else {
				const baseRaw = baselines.get(`note:${note.id}`);
				const baseObj = baseRaw ? (JSON.parse(baseRaw) as SyncNote) : null;
				const localObj: SyncNote = {
					id: existing.id,
					topicId: existing.topic_id ?? undefined,
					title: existing.title,
					content: existing.content,
					createdAt: existing.created_at,
					updatedAt: existing.updated_at,
					version: existing.version ?? 1,
				};
				const hasPending = pendingSet.has(`note:${note.id}`);
				const merge = threeWayMergeFields(
					baseObj ? { title: baseObj.title, content: baseObj.content } : null,
					{ title: localObj.title, content: localObj.content },
					{ title: note.title, content: note.content },
					["title", "content"],
					!hasPending,
				);
				if (merge.kind === "conflict") {
					await db.runAsync(
						`INSERT OR REPLACE INTO sync_conflicts (id, entity_kind, entity_id, title, conflict_fields_json, local_json, remote_json, base_json, created_at)
						VALUES (?, 'note', ?, ?, ?, ?, ?, ?, ?)`,
						[
							`conf_note_${note.id}`,
							note.id,
							localObj.title.slice(0, 60),
							JSON.stringify(merge.conflictFields),
							JSON.stringify(localObj),
							JSON.stringify(note),
							baseRaw ?? "{}",
							now,
						],
					);
					conflictsCount += 1;
				} else if (merge.merged.title !== localObj.title || merge.merged.content !== localObj.content) {
					await db.runAsync(
						"UPDATE notes SET topic_id = ?, title = ?, content = ?, linked_node_ids_json = ?, linked_chat_ids_json = ?, updated_at = ?, version = ? WHERE id = ?",
						[
							note.topicId ?? existing.topic_id,
							merge.merged.title,
							merge.merged.content,
							note.linkedNodeIds ? JSON.stringify(note.linkedNodeIds) : existing.linked_node_ids_json,
							note.linkedChatIds ? JSON.stringify(note.linkedChatIds) : existing.linked_chat_ids_json,
							note.updatedAt,
							Math.max(existing.version ?? 1, note.version ?? 1),
							note.id,
						],
					);
				}
			}
		}

		// Merge Onboarding state monotonically
		if (bundle.onboardingState) {
			const localObRow = await db.getFirstAsync<{ value: string }>("SELECT value FROM study_meta WHERE key = 'onboarding_state'");
			let localOb: SyncOnboardingState = { completed: false, currentStep: 0, goals: [], updatedAt: new Date(0).toISOString() };
			if (localObRow?.value) {
				try { localOb = JSON.parse(localObRow.value) as SyncOnboardingState; } catch { /* ignore */ }
			}
			const incomingTs = Date.parse(bundle.onboardingState.updatedAt) || 0;
			const localTs = Date.parse(localOb.updatedAt) || 0;
			const mergedOb: SyncOnboardingState = {
				completed: localOb.completed || bundle.onboardingState.completed,
				currentStep: incomingTs >= localTs ? bundle.onboardingState.currentStep : localOb.currentStep,
				goals: incomingTs >= localTs ? bundle.onboardingState.goals : localOb.goals,
				firstTopicId: bundle.onboardingState.firstTopicId ?? localOb.firstTopicId,
				updatedAt: incomingTs >= localTs ? bundle.onboardingState.updatedAt : localOb.updatedAt,
			};
			await db.runAsync("INSERT OR REPLACE INTO study_meta (key, value) VALUES ('onboarding_state', ?)", [JSON.stringify(mergedOb)]);
		}
	});

	emitStoreChange("chats");
	emitStoreChange("graph");
	emitStoreChange("flashcards");
	emitStoreChange("study");
	emitStoreChange("knowledge");
	emitStoreChange("onboarding");
	emitStoreChange("sync");
	return { chats: chatsCount, nodes: nodesCount, cards: cardsCount, conflicts: conflictsCount };
}

export async function listTopics(): Promise<SyncTopic[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; name: string; description: string | null; color: string | null; created_at: string; updated_at: string; version: number | null }>(
		"SELECT id, name, description, color, created_at, updated_at, version FROM topics WHERE deleted = 0 ORDER BY name ASC",
	);
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		description: r.description ?? undefined,
		color: r.color ?? undefined,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		version: r.version ?? 1,
	}));
}

export async function upsertTopic(input: { id?: string; name: string; description?: string; color?: string }): Promise<SyncTopic> {
	const db = await getDb();
	const now = new Date().toISOString();
	const id = input.id?.trim() || makeId("topic");
	const existing = await db.getFirstAsync<{ created_at: string; version: number | null }>(
		"SELECT created_at, version FROM topics WHERE id = ?",
		[id],
	);
	const nextVer = (existing?.version ?? 0) + 1;
	const topic: SyncTopic = {
		id,
		name: input.name.trim(),
		description: input.description?.trim() || undefined,
		color: input.color?.trim() || undefined,
		createdAt: existing?.created_at ?? now,
		updatedAt: now,
		version: nextVer,
	};
	await db.runAsync(
		"INSERT OR REPLACE INTO topics (id, name, description, color, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
		[topic.id, topic.name, topic.description ?? null, topic.color ?? null, topic.createdAt, topic.updatedAt, nextVer],
	);
	await enqueueOutboxOp(db, "topic", topic.id, "upsert", nextVer - 1, topic);
	emitStoreChange("knowledge");
	return topic;
}

export async function deleteTopic(id: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.runAsync("UPDATE topics SET deleted = 1, updated_at = ? WHERE id = ?", [now, id]);
	await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('topic', ?, ?)", [id, now]);
	await enqueueOutboxOp(db, "topic", id, "delete", 1, { id });
	emitStoreChange("knowledge");
}

export async function listNotes(): Promise<SyncNote[]> {
	const db = await getDb();
	const rows = await db.getAllAsync<{ id: string; topic_id: string | null; title: string; content: string; linked_node_ids_json: string | null; linked_chat_ids_json: string | null; created_at: string; updated_at: string; version: number | null }>(
		"SELECT id, topic_id, title, content, linked_node_ids_json, linked_chat_ids_json, created_at, updated_at, version FROM notes WHERE deleted = 0 ORDER BY updated_at DESC",
	);
	return rows.map((r) => ({
		id: r.id,
		topicId: r.topic_id ?? undefined,
		title: r.title,
		content: r.content,
		linkedNodeIds: r.linked_node_ids_json ? (JSON.parse(r.linked_node_ids_json) as string[]) : undefined,
		linkedChatIds: r.linked_chat_ids_json ? (JSON.parse(r.linked_chat_ids_json) as string[]) : undefined,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		version: r.version ?? 1,
	}));
}

export async function upsertNote(input: { id?: string; topicId?: string; title: string; content: string; linkedNodeIds?: string[]; linkedChatIds?: string[] }): Promise<SyncNote> {
	const db = await getDb();
	const now = new Date().toISOString();
	const id = input.id?.trim() || makeId("note");
	const existing = await db.getFirstAsync<{ created_at: string; version: number | null }>(
		"SELECT created_at, version FROM notes WHERE id = ?",
		[id],
	);
	const nextVer = (existing?.version ?? 0) + 1;
	const note: SyncNote = {
		id,
		topicId: input.topicId?.trim() || undefined,
		title: input.title.trim() || "Untitled Note",
		content: input.content,
		linkedNodeIds: input.linkedNodeIds?.length ? [...new Set(input.linkedNodeIds)] : undefined,
		linkedChatIds: input.linkedChatIds?.length ? [...new Set(input.linkedChatIds)] : undefined,
		createdAt: existing?.created_at ?? now,
		updatedAt: now,
		version: nextVer,
	};
	await db.runAsync(
		"INSERT OR REPLACE INTO notes (id, topic_id, title, content, linked_node_ids_json, linked_chat_ids_json, created_at, updated_at, deleted, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
		[
			note.id,
			note.topicId ?? null,
			note.title,
			note.content,
			note.linkedNodeIds ? JSON.stringify(note.linkedNodeIds) : null,
			note.linkedChatIds ? JSON.stringify(note.linkedChatIds) : null,
			note.createdAt,
			note.updatedAt,
			nextVer,
		],
	);
	await enqueueOutboxOp(db, "note", note.id, "upsert", nextVer - 1, note);
	emitStoreChange("knowledge");
	return note;
}

export async function deleteNote(id: string): Promise<void> {
	const db = await getDb();
	const now = new Date().toISOString();
	await db.runAsync("UPDATE notes SET deleted = 1, updated_at = ? WHERE id = ?", [now, id]);
	await db.runAsync("INSERT OR REPLACE INTO deleted_tombstones (kind, id, deleted_at) VALUES ('note', ?, ?)", [id, now]);
	await enqueueOutboxOp(db, "note", id, "delete", 1, { id });
	emitStoreChange("knowledge");
}

export async function getOnboardingState(): Promise<SyncOnboardingState> {
	const raw = await getMeta("onboarding_state");
	if (raw) {
		try {
			const parsed = JSON.parse(raw) as Partial<SyncOnboardingState>;
			return {
				completed: Boolean(parsed.completed),
				currentStep: typeof parsed.currentStep === "number" ? parsed.currentStep : 0,
				goals: Array.isArray(parsed.goals) ? parsed.goals.filter((g): g is string => typeof g === "string") : [],
				firstTopicId: typeof parsed.firstTopicId === "string" ? parsed.firstTopicId : undefined,
				updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date(0).toISOString(),
			};
		} catch {
			// fallback
		}
	}
	return { completed: false, currentStep: 0, goals: [], updatedAt: new Date(0).toISOString() };
}

export async function saveOnboardingState(patch: Partial<SyncOnboardingState>): Promise<SyncOnboardingState> {
	const cur = await getOnboardingState();
	const next: SyncOnboardingState = {
		completed: patch.completed !== undefined ? patch.completed : cur.completed,
		currentStep: patch.currentStep !== undefined ? patch.currentStep : cur.currentStep,
		goals: patch.goals !== undefined ? patch.goals : cur.goals,
		firstTopicId: patch.firstTopicId !== undefined ? patch.firstTopicId : cur.firstTopicId,
		updatedAt: patch.updatedAt ?? new Date().toISOString(),
	};
	await setMeta("onboarding_state", JSON.stringify(next));
	const db = await getDb();
	await enqueueOutboxOp(db, "onboarding", "singleton", "upsert", 0, next);
	emitStoreChange("onboarding");
	return next;
}

/** Wipe all user-scoped local SQLite rows on sign-out or account deletion so accounts never leak data. */
export async function wipeLocalUserData(): Promise<void> {
	const db = await getDb();
	await db.withTransactionAsync(async () => {
		const tables = [
			"messages",
			"chats",
			"graph_nodes",
			"graph_chains",
			"flashcards",
			"study_meta",
			"study_events",
			"deleted_tombstones",
			"sync_outbox",
			"sync_baselines",
			"sync_conflicts",
			"topics",
			"notes",
			"side_threads",
			"calibration_events",
		];
		for (const table of tables) {
			await db.execAsync(`DELETE FROM ${table}`);
		}
	});
	emitStoreChange("chats");
	emitStoreChange("messages");
	emitStoreChange("graph");
	emitStoreChange("flashcards");
	emitStoreChange("study");
	emitStoreChange("sync");
	emitStoreChange("knowledge");
	emitStoreChange("onboarding");
}
