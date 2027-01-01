import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";
import {
	mergeSyncChat,
	mergeSyncFlashcard,
	type SyncBundle,
	type SyncChat,
	type SyncFlashcard,
	type SyncGraphChain,
	type SyncGraphNode,
	type SyncMergeResult,
	type SyncMessage,
	type SyncStudyEvent,
} from "../core/sync.ts";
import type { ChatRecord, GraphChain, GraphNode } from "../core/contracts.ts";
import type { LhMessage } from "../core/native-messages.ts";
import { stores } from "./stores.ts";
import {
	getKnowledgeTombstonesForSync,
	listDesktopNotes,
	listDesktopTopics,
	mergeDesktopKnowledgeFromSync,
	readDesktopOnboarding,
} from "./knowledge-store.ts";
import { writeFileAtomicSync } from "../store/atomic-write.ts";

const MOBILE_FLASHCARDS_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "mobile-sync-flashcards.json");
const MOBILE_STUDY_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "mobile-sync-study.json");
const PLUGIN_FLASHCARDS_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "core-plugin-data", "flashcards", "flashcards.json");
const TOMBSTONES_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "mobile-sync-tombstones.json");
const ID_MAP_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "mobile-sync-id-map.json");

function readChatIdMap(): Record<string, string> {
	try {
		const raw = JSON.parse(fs.readFileSync(ID_MAP_FILE(), "utf8")) as unknown;
		return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
	} catch {
		return {};
	}
}

function writeChatIdMap(map: Record<string, string>): void {
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(ID_MAP_FILE(), JSON.stringify(map, null, 2) + "\n");
}

interface SyncTombstones {
	chats: string[];
	nodes: string[];
}

function readTombstones(): SyncTombstones {
	try {
		const raw = JSON.parse(fs.readFileSync(TOMBSTONES_FILE(), "utf8")) as Partial<SyncTombstones>;
		return {
			chats: Array.isArray(raw.chats) ? raw.chats.filter((x): x is string => typeof x === "string") : [],
			nodes: Array.isArray(raw.nodes) ? raw.nodes.filter((x): x is string => typeof x === "string") : [],
		};
	} catch {
		return { chats: [], nodes: [] };
	}
}

function recordTombstones(chats: readonly string[], nodes: readonly string[]): void {
	if (chats.length === 0 && nodes.length === 0) return;
	const cur = readTombstones();
	const next: SyncTombstones = {
		chats: [...new Set([...cur.chats, ...chats])].slice(-500),
		nodes: [...new Set([...cur.nodes, ...nodes])].slice(-500),
	};
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(TOMBSTONES_FILE(), JSON.stringify(next, null, 2) + "\n");
}

function normalizeDesktopPlan(args: Record<string, unknown>): string | undefined {
	const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Learning Plan";
	const rawNodes = Array.isArray(args.nodes)
		? args.nodes
		: Array.isArray(args.steps)
			? args.steps
			: [];
	if (rawNodes.length === 0) return undefined;

	const rawEdges = Array.isArray(args.edges) ? args.edges : [];
	const parentsById = new Map<string, string[]>();
	for (const e of rawEdges) {
		if (!e || typeof e !== "object") continue;
		const edge = e as { from?: unknown; to?: unknown; source?: unknown; target?: unknown };
		const from = typeof edge.from === "string" ? edge.from : typeof edge.source === "string" ? edge.source : "";
		const to = typeof edge.to === "string" ? edge.to : typeof edge.target === "string" ? edge.target : "";
		if (!from || !to) continue;
		const arr = parentsById.get(to) ?? [];
		if (!arr.includes(from)) arr.push(from);
		parentsById.set(to, arr);
	}

	const steps = rawNodes
		.map((n, idx) => {
			if (!n || typeof n !== "object") return null;
			const node = n as { id?: unknown; label?: unknown; title?: unknown; status?: unknown; parents?: unknown; dependsOn?: unknown };
			const id = typeof node.id === "string" && node.id ? node.id : String(idx + 1);
			const label = typeof node.label === "string" && node.label.trim()
				? node.label.trim()
				: typeof node.title === "string" && node.title.trim()
					? node.title.trim()
					: "";
			if (!label) return null;
			const status = node.status === "done" || node.status === "current" || node.status === "pending"
				? node.status
				: node.status === "completed"
					? "done"
					: node.status === "active"
						? "current"
						: "pending";
			const explicitParents = Array.isArray(node.parents)
				? node.parents.filter((p): p is string => typeof p === "string")
				: Array.isArray(node.dependsOn)
					? node.dependsOn.filter((p): p is string => typeof p === "string")
					: [];
			const parents = [...new Set([...(parentsById.get(id) ?? []), ...explicitParents])];
			return { id, label, status, ...(parents.length ? { parents } : {}) };
		})
		.filter((x): x is { id: string; label: string; status: "done" | "current" | "pending"; parents?: string[] } => Boolean(x));

	return steps.length > 0 ? JSON.stringify({ title, steps }) : undefined;
}

function stripLegacySyncThinkingSuffix(text: string): string {
	return text.replace(/\n*\s*_\(Thinking:\s*[\s\S]*?\)_\s*$/i, "").trim();
}

function summarizeSyncedQuestionText(questionJson: string): string {
	try {
		const q = JSON.parse(questionJson) as { question?: unknown; options?: unknown[] };
		const prompt = typeof q.question === "string" ? q.question.trim() : "";
		if (!prompt) return "Question";
		const opts = Array.isArray(q.options) && q.options.length > 0
			? `\n${q.options.map((o, i) => `- ${typeof o === "string" ? o : (o as { label?: string })?.label ?? `Option ${i + 1}`}`).join("\n")}`
			: "";
		return `${prompt}${opts}`;
	} catch {
		return "Question";
	}
}

function summarizeSyncedPlanText(planJson: string): string {
	try {
		const p = JSON.parse(planJson) as { title?: unknown; steps?: { label?: unknown; status?: unknown }[] };
		const title = typeof p.title === "string" && p.title.trim() ? p.title.trim() : "Learning Plan";
		const steps = Array.isArray(p.steps) ? p.steps : [];
		if (steps.length === 0) return title;
		const lines = steps.map((s, i) => `${i + 1}. ${String(s.label ?? "").trim()}`);
		return `**${title}**\n${lines.join("\n")}`;
	} catch {
		return "Learning Plan";
	}
}

function extractMessageParts(msg: LhMessage): {
	text: string;
	questionJson?: string;
	questionCallId?: string;
	planJson?: string;
	thinking?: string;
} {
	const raw = msg as { content?: unknown };
	if (typeof raw.content === "string") {
		return { text: stripLegacySyncThinkingSuffix(raw.content) };
	}
	if (!Array.isArray(raw.content)) return { text: "" };
	const texts: string[] = [];
	const thinkings: string[] = [];
	let questionJson: string | undefined;
	let questionCallId: string | undefined;
	let planJson: string | undefined;

	for (const p of raw.content) {
		if (!p || typeof p !== "object") continue;
		const part = p as {
			id?: string;
			type?: string;
			text?: string;
			thinking?: string;
			name?: string;
			arguments?: Record<string, unknown>;
		};
		if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
			texts.push(stripLegacySyncThinkingSuffix(part.text.trim()));
		} else if (part.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim()) {
			thinkings.push(part.thinking.trim());
		} else if (part.type === "toolCall" && part.name && part.arguments) {
			const args = part.arguments;
			if (
				part.name === "plan" ||
				part.name === "plan_init" ||
				part.name === "plan_update" ||
				part.name === "update_plan" ||
				part.name === "set_plan"
			) {
				const normalized = normalizeDesktopPlan(args);
				if (normalized) planJson = normalized;
			} else if (
				(part.name === "quiz" ||
					part.name === "probe" ||
					part.name === "ask_user_question" ||
					part.name === "explain" ||
					part.name === "recall" ||
					part.name === "problem" ||
					part.name === "practice_problem") &&
				typeof args.question === "string"
			) {
				const rawOpts = Array.isArray(args.options) ? args.options : undefined;
				const optionValues = rawOpts?.map((o) => {
					if (typeof o === "string") return o;
					const obj = o as { label?: unknown; value?: unknown };
					return String(obj?.value ?? obj?.label ?? "");
				});
				const options = rawOpts?.map((o) => (typeof o === "string" ? o : String((o as { label?: unknown })?.label ?? ""))).filter(Boolean);
				let correctIndices: number[] | undefined;
				if (options && optionValues && args.correctAnswer !== undefined) {
					const targets = Array.isArray(args.correctAnswer)
						? args.correctAnswer.map((x) => String(x))
						: [String(args.correctAnswer)];
					const matched = targets
						.map((t) => {
							const byVal = optionValues.indexOf(t);
							return byVal >= 0 ? byVal : options.indexOf(t);
						})
						.filter((idx) => idx >= 0);
					if (matched.length > 0) correctIndices = [...new Set(matched)];
				}
				const correctIndex = correctIndices?.length ? correctIndices[0] : undefined;
				const multiSelect = args.multiSelect === true || (correctIndices !== undefined && correctIndices.length > 1);
				const qType = part.name === "explain" || part.name === "recall"
					? "explain"
					: part.name === "ask_user_question"
						? "ask"
						: args.type === "predict"
							? "predict"
							: args.type === "check"
								? "check"
								: "quiz";
				const explanation = typeof args.explanation === "string"
					? args.explanation
					: typeof args.correctAnswer === "string" && qType === "explain"
						? args.correctAnswer
						: undefined;
				questionCallId = typeof part.id === "string" ? part.id : undefined;
				questionJson = JSON.stringify({
					type: qType,
					question: args.question,
					...(typeof args.details === "string" && args.details ? { details: args.details } : {}),
					...(options?.length ? { options } : {}),
					...(multiSelect ? { multiSelect: true } : {}),
					...(correctIndex !== undefined && correctIndex >= 0 ? { correctIndex } : {}),
					...(correctIndices?.length ? { correctIndices } : {}),
					...(qType === "ask" ? { allowCustom: true } : {}),
					...(explanation ? { explanation } : {}),
				});
			}
		}
	}

	return {
		text: texts.filter(Boolean).join("\n\n").trim(),
		questionJson,
		questionCallId,
		planJson,
		...(thinkings.length > 0 ? { thinking: thinkings.join("\n\n") } : {}),
	};
}

function buildAnswerJsonFromToolResult(
	toolResult: Record<string, unknown>,
	questionJson: string,
): string | undefined {
	try {
		const q = JSON.parse(questionJson) as { options?: unknown[] };
		const opts = Array.isArray(q.options)
			? q.options.map((o) => (typeof o === "string" ? o : String((o as { label?: unknown; value?: unknown })?.label ?? (o as { value?: unknown })?.value ?? "")))
			: [];
		const details = (toolResult.details && typeof toolResult.details === "object"
			? toolResult.details
			: {}) as Record<string, unknown>;
		const contentArr = Array.isArray(toolResult.content) ? toolResult.content : [];
		const contentText = contentArr
			.map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : ""))
			.join("\n")
			.trim();
		const dontKnow =
			details.dontKnow === true ||
			details.outcome === "dismissed" ||
			/i don't know|skipped/i.test(contentText);

		const pickedIndices: number[] = [];
		const rawSelected = Array.isArray(details.selected)
			? details.selected
			: typeof details.selected === "string"
				? [details.selected]
				: typeof details.answer === "string"
					? [details.answer]
					: [];
		for (const sel of rawSelected) {
			const idx = opts.findIndex((o) => o === String(sel));
			if (idx >= 0) pickedIndices.push(idx);
		}
		if (pickedIndices.length === 0 && contentText && opts.length > 0) {
			const idx = opts.findIndex((o) => contentText.includes(o));
			if (idx >= 0) pickedIndices.push(idx);
		}

		const customText =
			pickedIndices.length === 0 && !dontKnow
				? (typeof details.text === "string"
						? details.text
						: typeof details.answer === "string"
							? details.answer
							: contentText)
				: undefined;

		return JSON.stringify({
			pickedIndices,
			dontKnow,
			...(customText ? { customText } : {}),
			...(typeof details.thinking === "string" && details.thinking ? { thinking: details.thinking } : {}),
			...(typeof details.confidence === "number" ? { confidence: details.confidence } : {}),
		});
	} catch {
		return undefined;
	}
}

export function toSyncChat(record: ChatRecord): SyncChat {
	// Map toolResult answers back by toolCallId so answered Desktop questions stay answered cleanly on mobile
	const toolResultByCallId = new Map<string, Record<string, unknown>>();
	for (const msg of record.messages) {
		const m = msg as { role?: string; toolCallId?: unknown };
		if (m.role === "toolResult" && typeof m.toolCallId === "string" && m.toolCallId) {
			toolResultByCallId.set(m.toolCallId, msg as unknown as Record<string, unknown>);
		}
	}

	const messages: SyncMessage[] = [];
	for (const msg of record.messages) {
		const m = msg as { role?: string; timestamp?: number; id?: string };
		if (m.role !== "user" && m.role !== "assistant") continue;
		const { text, questionJson, questionCallId, planJson, thinking } = extractMessageParts(msg);
		if (!text && !questionJson && !planJson) continue;
		const id = typeof m.id === "string" && m.id ? m.id : `${record.id}_${messages.length}`;
		const createdAt = typeof m.timestamp === "number" ? new Date(m.timestamp).toISOString() : record.updatedAt;
		const tr = questionCallId ? toolResultByCallId.get(questionCallId) : undefined;
		const answerJson = tr && questionJson ? buildAnswerJsonFromToolResult(tr, questionJson) : undefined;
		messages.push({
			id,
			role: m.role,
			text: text || (planJson ? "Learning Plan" : "Question"),
			createdAt,
			...(questionJson ? { questionJson } : {}),
			...(answerJson ? { answerJson } : {}),
			...(planJson ? { planJson } : {}),
			...(thinking ? { thinking } : {}),
		});
	}
	return {
		id: record.id,
		title: record.title,
		kind: record.kind === "practice" ? "practice" : "teach",
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
		messages,
	};
}

export function toNativeMessage(m: SyncMessage): LhMessage {
	const timestamp = Date.parse(m.createdAt) || Date.now();
	const visibleText = stripLegacySyncThinkingSuffix(m.text).trim() || (m.role === "assistant" ? "" : "");

	if (m.role === "user") {
		return { id: m.id, role: "user", content: visibleText || m.text, timestamp } as unknown as LhMessage;
	}

	const content: Record<string, unknown>[] = [];
	if (m.thinking?.trim()) {
		content.push({ type: "thinking", thinking: m.thinking.trim() });
	}
	if (m.planJson) {
		try {
			const p = JSON.parse(m.planJson) as {
				title?: string;
				steps?: { id?: string; label?: string; status?: string; parents?: string[] }[];
			};
			if (Array.isArray(p.steps) && p.steps.length > 0) {
				const edges: { from: string; to: string }[] = [];
				const nodes = p.steps.map((s, idx) => {
					const id = s.id || String(idx + 1);
					for (const pid of s.parents ?? []) edges.push({ from: pid, to: id });
					return { id, label: s.label || `Step ${idx + 1}`, status: s.status || "pending" };
				});
				content.push({
					type: "toolCall",
					id: `${m.id}_plan`,
					name: "plan_init",
					arguments: { title: p.title || "Learning Plan", nodes, edges },
				});
			}
		} catch { /* fall back to text */ }
	}
	if (visibleText && visibleText !== "Learning Plan" && visibleText !== "Question") {
		content.push({ type: "text", text: visibleText });
	} else if (content.length === 0 && visibleText) {
		content.push({ type: "text", text: visibleText });
	}
	if (m.questionJson) {
		try {
			const q = JSON.parse(m.questionJson) as {
				type?: string;
				question?: string;
				details?: string;
				options?: string[];
				correctIndex?: number;
				correctIndices?: number[];
				explanation?: string;
			};
			if (q.question) {
				const toolName = q.type === "explain" ? "explain" : q.type === "ask" ? "ask_user_question" : "quiz";
				content.push({
					type: "toolCall",
					id: `${m.id}_q`,
					name: toolName,
					arguments: {
						type: q.type || "quiz",
						question: q.question,
						...(q.details ? { details: q.details } : {}),
						...(q.options?.length ? { options: q.options } : {}),
						...(typeof q.correctIndex === "number" && q.options?.[q.correctIndex]
							? { correctAnswer: q.options[q.correctIndex] }
							: {}),
						...(q.explanation ? { explanation: q.explanation } : {}),
					},
				});
			}
		} catch { /* ignore */ }
	}
	if (content.length === 0) {
		content.push({ type: "text", text: visibleText || "Assistant response" });
	}
	return {
		id: m.id,
		role: "assistant",
		content,
		timestamp,
		api: "mobile-sync",
		provider: "mobile",
		model: "mobile",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
	} as unknown as LhMessage;
}

interface PluginFlashcardsState {
	version: 1;
	revision: number;
	settings?: Record<string, unknown>;
	decks: { id: string; name: string; propositionIds: string[] }[];
	propositions: Record<string, {
		id: string;
		archived?: boolean;
		learningCueId?: string | null;
		schedule?: { due?: number; stability?: number; difficulty?: number; elapsedDays?: number; scheduledDays?: number; reps?: number; lapses?: number; state?: number; lastReview?: number | null };
		cues?: { id: string; question: string; answer: string; deleted?: boolean }[];
	}>;
	reviews?: unknown[];
	batches?: unknown[];
}

function readPluginFlashcards(): SyncFlashcard[] {
	try {
		const state = JSON.parse(fs.readFileSync(PLUGIN_FLASHCARDS_FILE(), "utf8")) as PluginFlashcardsState;
		if (!state || state.version !== 1 || !state.propositions) return [];
		const deckByProp = new Map<string, string>();
		for (const d of state.decks ?? []) {
			for (const pid of d.propositionIds ?? []) deckByProp.set(pid, d.name);
		}
		const out: SyncFlashcard[] = [];
		for (const prop of Object.values(state.propositions)) {
			if (prop.archived) continue;
			const cue = (prop.cues ?? []).find((c) => !c.deleted);
			if (!cue) continue;
			const sched = prop.schedule ?? {};
			const dueMs = typeof sched.due === "number" ? sched.due : Date.now();
			const updatedMs = typeof sched.lastReview === "number" ? sched.lastReview : Date.now();
			out.push({
				id: cue.id || prop.id,
				deck: deckByProp.get(prop.id) ?? "Desktop",
				front: cue.question,
				back: cue.answer,
				dueAt: new Date(dueMs).toISOString(),
				intervalDays: typeof sched.scheduledDays === "number" ? sched.scheduledDays : 0,
				ease: 2.5,
				reps: typeof sched.reps === "number" ? sched.reps : 0,
				lapses: typeof sched.lapses === "number" ? sched.lapses : 0,
				updatedAt: new Date(updatedMs).toISOString(),
			});
		}
		return out;
	} catch {
		return [];
	}
}

function upsertIntoPluginFlashcards(cards: readonly SyncFlashcard[]): void {
	let state: PluginFlashcardsState;
	try {
		state = JSON.parse(fs.readFileSync(PLUGIN_FLASHCARDS_FILE(), "utf8")) as PluginFlashcardsState;
		if (!state || state.version !== 1) return;
	} catch {
		return; // Only mirror into plugin store when plugin has initialized its store.
	}
	let changed = false;
	for (const card of cards) {
		if (card.deleted) continue;
		const existingProp = state.propositions[card.id] ?? Object.values(state.propositions).find((p) => p.cues?.some((c) => c.id === card.id));
		if (!existingProp) {
			const propId = card.id;
			let deck = state.decks.find((d) => d.name.toLowerCase() === card.deck.toLowerCase());
			if (!deck) {
				deck = { id: randomUUID(), name: card.deck || "Mobile", propositionIds: [] };
				state.decks.push(deck);
			}
			if (!deck.propositionIds.includes(propId)) deck.propositionIds.push(propId);
			state.propositions[propId] = {
				id: propId,
				archived: false,
				learningCueId: null,
				schedule: {
					due: Date.parse(card.dueAt) || Date.now(),
					stability: Math.max(0.5, card.intervalDays || 1),
					difficulty: 5,
					elapsedDays: 0,
					scheduledDays: card.intervalDays || 0,
					reps: card.reps || 0,
					lapses: card.lapses || 0,
					state: card.reps > 0 ? 2 : 0,
					lastReview: Date.parse(card.updatedAt) || null,
				},
				cues: [{ id: card.id, question: card.front, answer: card.back, deleted: false }],
			};
			changed = true;
		} else if (existingProp.schedule) {
			const remoteUpdated = Date.parse(card.updatedAt) || 0;
			const localUpdated = typeof existingProp.schedule.lastReview === "number" ? existingProp.schedule.lastReview : 0;
			if (remoteUpdated > localUpdated) {
				existingProp.schedule.due = Date.parse(card.dueAt) || existingProp.schedule.due;
				existingProp.schedule.scheduledDays = card.intervalDays;
				existingProp.schedule.reps = card.reps;
				existingProp.schedule.lapses = card.lapses;
				existingProp.schedule.lastReview = remoteUpdated;
				changed = true;
			}
		}
	}
	if (changed) {
		state.revision = (state.revision ?? 0) + 1;
		writeFileAtomicSync(PLUGIN_FLASHCARDS_FILE(), JSON.stringify(state));
	}
}

function readSyncedFlashcards(): SyncFlashcard[] {
	try {
		const raw = fs.readFileSync(MOBILE_FLASHCARDS_FILE(), "utf8");
		const parsed = JSON.parse(raw) as unknown;
		return Array.isArray(parsed) ? (parsed as SyncFlashcard[]) : [];
	} catch {
		return [];
	}
}

function writeSyncedFlashcards(cards: SyncFlashcard[]): void {
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(MOBILE_FLASHCARDS_FILE(), JSON.stringify(cards, null, 2) + "\n");
}

function readSyncedStudyState(): { studyEvents: SyncStudyEvent[]; restDays: string[]; restDaysUpdatedAt?: string } {
	try {
		const raw = JSON.parse(fs.readFileSync(MOBILE_STUDY_FILE(), "utf8")) as {
			studyEvents?: SyncStudyEvent[];
			restDays?: string[];
			restDaysUpdatedAt?: string;
		};
		return {
			studyEvents: Array.isArray(raw?.studyEvents) ? raw.studyEvents : [],
			restDays: Array.isArray(raw?.restDays) ? raw.restDays : [],
			restDaysUpdatedAt: typeof raw?.restDaysUpdatedAt === "string" ? raw.restDaysUpdatedAt : undefined,
		};
	} catch {
		return { studyEvents: [], restDays: [] };
	}
}

function writeSyncedStudyState(state: { studyEvents: SyncStudyEvent[]; restDays: string[]; restDaysUpdatedAt?: string }): void {
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(MOBILE_STUDY_FILE(), JSON.stringify(state, null, 2) + "\n");
}

/** Lightweight read-only summary of synced mobile flashcards for Desktop Home. */
export function readStudySummary(): { totalFlashcards: number; dueFlashcards: number } {
	const now = Date.now();
	const active = readSyncedFlashcards().filter((c) => !c.deleted);
	const dueFlashcards = active.filter((c) => {
		const ts = Date.parse(c.dueAt);
		return Number.isNaN(ts) || ts <= now;
	}).length;
	return { totalFlashcards: active.length, dueFlashcards };
}

function toSyncNode(node: GraphNode): SyncGraphNode {
	return {
		id: node.id,
		name: node.name,
		statement: node.statement,
		sessionId: node.provenance[0]?.chatId,
		createdAt: node.createdAt,
		updatedAt: node.createdAt,
	};
}

function toSyncChain(chain: GraphChain): SyncGraphChain {
	return {
		id: chain.id,
		premises: chain.premises,
		conclusion: chain.conclusion,
		sessionId: chain.provenance[0]?.chatId,
		createdAt: chain.createdAt,
	};
}

export function exportSyncBundle(sinceIso?: string): SyncBundle {
	const sinceMs = sinceIso ? Date.parse(sinceIso) : NaN;
	const filterBySince = (iso: string) => Number.isNaN(sinceMs) || Date.parse(iso) >= sinceMs;

	// Also map exported desktop chat IDs back to their original mobile IDs if known
	const reverseIdMap = new Map<string, string>();
	for (const [mobileId, desktopId] of Object.entries(readChatIdMap())) {
		reverseIdMap.set(desktopId, mobileId);
	}
	const chats: SyncChat[] = [];
	for (const summary of stores.chatStore.listChats()) {
		if (!filterBySince(summary.updatedAt)) continue;
		const full = stores.chatStore.getChat(summary.id);
		if (!full) continue;
		const sc = toSyncChat(full);
		chats.push({ ...sc, id: reverseIdMap.get(full.id) ?? sc.id });
	}

	const tombstones = readTombstones();
	const deletedNodeSet = new Set(tombstones.nodes);
	const nodes = stores.graphStore.readNodes().map(toSyncNode).filter((n) => !deletedNodeSet.has(n.id) && filterBySince(n.createdAt));
	const chains = stores.graphStore.readChains().map(toSyncChain).filter((c) => filterBySince(c.createdAt));

	// Merge desktop plugin flashcards + mobile-synced flashcards
	const cardMap = new Map<string, SyncFlashcard>();
	for (const c of readPluginFlashcards()) cardMap.set(c.id, c);
	for (const c of readSyncedFlashcards()) {
		const { card } = mergeSyncFlashcard(cardMap.get(c.id), c);
		cardMap.set(card.id, card);
	}
	const flashcards = [...cardMap.values()].filter((f) => filterBySince(f.updatedAt));

	const syncedStudy = readSyncedStudyState();
	const kTombs = getKnowledgeTombstonesForSync();
	return {
		version: 1,
		exportedAt: new Date().toISOString(),
		chats,
		nodes,
		chains,
		flashcards,
		topics: listDesktopTopics(),
		notes: listDesktopNotes(),
		onboardingState: readDesktopOnboarding(),
		studyEvents: syncedStudy.studyEvents,
		restDays: syncedStudy.restDays,
		...(syncedStudy.restDaysUpdatedAt ? { restDaysUpdatedAt: syncedStudy.restDaysUpdatedAt } : {}),
		deletedChatIds: tombstones.chats,
		deletedNodeIds: tombstones.nodes,
		deletedTopicIds: kTombs.topics,
		deletedNoteIds: kTombs.notes,
	};
}

export function mergeSyncBundle(bundle: SyncBundle): SyncMergeResult {
	let chatsMerged = 0;
	let messagesAdded = 0;

	const chatIdMap = readChatIdMap();
	const deletedChatSet = new Set(bundle.deletedChatIds ?? []);
	for (const id of deletedChatSet) {
		const mappedId = chatIdMap[id] ?? id;
		stores.chatStore.deleteChat(mappedId);
		delete chatIdMap[id];
	}
	recordTombstones(bundle.deletedChatIds ?? [], bundle.deletedNodeIds ?? []);

	let idMapChanged = false;
	for (const incoming of bundle.chats) {
		if (deletedChatSet.has(incoming.id)) continue;
		const resolvedId = chatIdMap[incoming.id] ?? incoming.id;
		const existing = stores.chatStore.getChat(resolvedId);
		if (!existing) {
			// Also skip empty draft sessions so blank chats never pollute desktop
			if (incoming.messages.length === 0) continue;
			const created = stores.chatStore.createChat(
				incoming.title || "Mobile Session",
				incoming.kind === "practice" ? "practice" : undefined,
			);
			stores.chatStore.saveMessages(created.id, incoming.messages.map(toNativeMessage));
			chatIdMap[incoming.id] = created.id;
			idMapChanged = true;
			chatsMerged += 1;
			messagesAdded += incoming.messages.length;
			continue;
		}
		const localSync = toSyncChat(existing);
		const { chat, added } = mergeSyncChat(localSync, { ...incoming, id: existing.id });
		if (chat.title !== existing.title) {
			stores.chatStore.renameChat(existing.id, chat.title);
			chatsMerged += 1;
		}
		if (added > 0) {
			const msgSig = (m: SyncMessage) =>
				`${m.role}::${stripLegacySyncThinkingSuffix(m.text).replace(/\s+/g, " ").trim()}`;
			const existingIds = new Set(localSync.messages.map((m) => m.id));
			const existingSigs = new Set(localSync.messages.map(msgSig));
			const seenAppendedSigs = new Set<string>();
			const appended: LhMessage[] = [];
			for (const m of chat.messages) {
				const sig = msgSig(m);
				if (existingIds.has(m.id) || existingSigs.has(sig) || seenAppendedSigs.has(sig)) continue;
				seenAppendedSigs.add(sig);
				appended.push(toNativeMessage(m));
			}
			if (appended.length > 0) {
				stores.chatStore.saveMessages(existing.id, [...existing.messages, ...appended]);
				chatsMerged += 1;
				messagesAdded += appended.length;
			}
		}
	}
	if (idMapChanged) writeChatIdMap(chatIdMap);

	const deletedNodeSet = new Set([...readTombstones().nodes, ...(bundle.deletedNodeIds ?? [])]);
	const existingNodeMap = new Map<string, GraphNode>();
	for (const n of stores.graphStore.readNodes()) existingNodeMap.set(n.id, n);
	let nodesMerged = 0;
	for (const node of bundle.nodes) {
		if (node.deleted || deletedNodeSet.has(node.id)) continue;
		const existing = existingNodeMap.get(node.id);
		const incomingTs = Date.parse(node.updatedAt || node.createdAt) || 0;
		const localTs = existing ? Date.parse(existing.createdAt) || 0 : 0;
		const changed =
			!existing ||
			(incomingTs > localTs && (existing.name !== node.name || existing.statement !== node.statement));
		if (!changed) continue;
		const updatedRecord: GraphNode = {
			id: node.id,
			name: node.name,
			statement: node.statement,
			aliases: existing?.aliases ?? [],
			provenance: existing?.provenance ?? [{ chatId: node.sessionId ?? "mobile", messageId: "mobile-sync" }],
			createdAt: node.updatedAt || node.createdAt,
		};
		stores.graphStore.appendNode(updatedRecord);
		existingNodeMap.set(node.id, updatedRecord);
		nodesMerged += 1;
	}

	const existingChains = new Set(
		stores.graphStore.readChains().map((c) => `${c.conclusion}::${c.premises.join("|")}`),
	);
	let chainsMerged = 0;
	for (const chain of bundle.chains) {
		const key = `${chain.conclusion}::${chain.premises.join("|")}`;
		if (existingChains.has(key)) continue;
		stores.graphStore.appendChain({
			id: chain.id || `arg_m_${Date.now().toString(36)}_${chainsMerged}`,
			premises: chain.premises,
			conclusion: chain.conclusion,
			provenance: [{ chatId: chain.sessionId ?? "mobile", messageId: "mobile-sync" }],
			createdAt: chain.createdAt,
		});
		existingChains.add(key);
		chainsMerged += 1;
	}

	const cardMap = new Map(readSyncedFlashcards().map((c) => [c.id, c]));
	let flashcardsMerged = 0;
	for (const incoming of bundle.flashcards) {
		const { card, changed } = mergeSyncFlashcard(cardMap.get(incoming.id), incoming);
		if (changed) {
			cardMap.set(card.id, card);
			flashcardsMerged += 1;
		}
	}
	if (flashcardsMerged > 0) {
		const all = [...cardMap.values()];
		writeSyncedFlashcards(all);
		upsertIntoPluginFlashcards(all);
	}

	if ((bundle.studyEvents?.length ?? 0) > 0 || bundle.restDays !== undefined) {
		const curStudy = readSyncedStudyState();
		const evMap = new Map(curStudy.studyEvents.map((e) => [e.id, e]));
		for (const ev of bundle.studyEvents ?? []) {
			if (!evMap.has(ev.id)) evMap.set(ev.id, ev);
		}
		let nextRest = curStudy.restDays;
		let nextRestAt = curStudy.restDaysUpdatedAt;
		if (bundle.restDays !== undefined) {
			const incomingAt = bundle.restDaysUpdatedAt ? Date.parse(bundle.restDaysUpdatedAt) || 0 : 0;
			const localAt = curStudy.restDaysUpdatedAt ? Date.parse(curStudy.restDaysUpdatedAt) || 0 : 0;
			if (incomingAt > localAt) {
				nextRest = [...new Set(bundle.restDays)];
				nextRestAt = bundle.restDaysUpdatedAt;
			} else if (incomingAt === 0 && localAt === 0) {
				nextRest = [...new Set([...curStudy.restDays, ...bundle.restDays])];
			}
		}
		writeSyncedStudyState({
			studyEvents: [...evMap.values()].slice(-1000),
			restDays: nextRest,
			restDaysUpdatedAt: nextRestAt,
		});
	}

	mergeDesktopKnowledgeFromSync({
		topics: bundle.topics,
		notes: bundle.notes,
		deletedTopicIds: bundle.deletedTopicIds,
		deletedNoteIds: bundle.deletedNoteIds,
		onboardingState: bundle.onboardingState,
	});

	return {
		ok: true,
		syncedAt: new Date().toISOString(),
		chatsMerged,
		messagesAdded,
		nodesMerged,
		chainsMerged,
		flashcardsMerged,
	};
}
