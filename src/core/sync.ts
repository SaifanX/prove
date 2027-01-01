/**
 * Shared local-first LAN Sync contract between Desktop LearnHarness and the
 * standalone mobile app (`mobile-app/`). Pure, browser-safe, zero IO.
 */

export interface SyncStudyEvent {
	id: string;
	kind: "focus" | "review" | "chat" | "session_study" | "intercept" | "app_leave";
	createdAt: string;
	dateKey?: string;
	minutes?: number;
	metaJson?: string;
}

export interface SyncMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	createdAt: string;
	/** Optional structured question payload authored by mobile/desktop Teaching/Practice. */
	questionJson?: string;
	/** Optional persisted answer state JSON for structured question cards. */
	answerJson?: string;
	/** Optional learning plan DAG payload synced between desktop and mobile. */
	planJson?: string;
	/** Optional learner thinking or confidence captured on question answers. */
	thinking?: string;
	/** Optional durable attachment metadata. */
	attachmentJson?: string;
	confidence?: number;
}

export interface SyncTopic {
	id: string;
	name: string;
	description?: string;
	color?: string;
	createdAt: string;
	updatedAt: string;
	version?: number;
	deleted?: boolean;
}

export interface SyncNote {
	id: string;
	topicId?: string;
	title: string;
	content: string;
	linkedNodeIds?: string[];
	linkedChatIds?: string[];
	createdAt: string;
	updatedAt: string;
	version?: number;
	deleted?: boolean;
}

export interface SyncOnboardingState {
	completed: boolean;
	currentStep: number;
	goals: string[];
	firstTopicId?: string;
	updatedAt: string;
}

export interface SyncChat {
	id: string;
	title: string;
	kind: "teach" | "practice";
	mode?: "teach" | "practice" | "explore";
	topicId?: string;
	archived?: boolean;
	createdAt: string;
	updatedAt: string;
	version?: number;
	messages: SyncMessage[];
}

export interface SyncGraphNode {
	id: string;
	name: string;
	statement: string;
	topicId?: string;
	sessionId?: string;
	createdAt: string;
	updatedAt?: string;
	version?: number;
	deleted?: boolean;
}

export interface SyncGraphChain {
	id: string;
	premises: string[];
	conclusion: string;
	sessionId?: string;
	createdAt: string;
}

export interface SyncFlashcard {
	id: string;
	deck: string;
	topicId?: string;
	sourceNoteId?: string;
	sourceNodeId?: string;
	front: string;
	back: string;
	dueAt: string;
	intervalDays: number;
	ease: number;
	reps: number;
	lapses: number;
	updatedAt: string;
	version?: number;
	deleted?: boolean;
}

export interface SyncBundle {
	version: 1;
	exportedAt: string;
	chats: SyncChat[];
	nodes: SyncGraphNode[];
	chains: SyncGraphChain[];
	flashcards: SyncFlashcard[];
	topics?: SyncTopic[];
	notes?: SyncNote[];
	onboardingState?: SyncOnboardingState;
	deletedTopicIds?: string[];
	deletedNoteIds?: string[];
	studyEvents?: SyncStudyEvent[];
	restDays?: string[];
	restDaysUpdatedAt?: string;
	deletedChatIds?: string[];
	deletedNodeIds?: string[];
}

export interface SyncMergeResult {
	ok: true;
	syncedAt: string;
	chatsMerged: number;
	messagesAdded: number;
	nodesMerged: number;
	chainsMerged: number;
	flashcardsMerged: number;
}

/** Merge two message arrays by id, preserving chronological order. */
export function mergeSyncMessages(local: readonly SyncMessage[], incoming: readonly SyncMessage[]): { messages: SyncMessage[]; added: number } {
	const map = new Map<string, SyncMessage>();
	for (const m of local) map.set(m.id, m);
	let added = 0;
	for (const m of incoming) {
		if (!map.has(m.id)) {
			map.set(m.id, m);
			added += 1;
		}
	}
	const messages = [...map.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
	return { messages, added };
}

/** Merge two chats: newer `updatedAt` wins title/updatedAt; messages union by id. */
export function mergeSyncChat(local: SyncChat | undefined, incoming: SyncChat): { chat: SyncChat; added: number } {
	if (!local) return { chat: incoming, added: incoming.messages.length };
	const { messages, added } = mergeSyncMessages(local.messages, incoming.messages);
	const incomingNewer = Date.parse(incoming.updatedAt) >= Date.parse(local.updatedAt);
	return {
		chat: {
			id: local.id,
			title: incomingNewer ? incoming.title : local.title,
			kind: local.kind,
			createdAt: Date.parse(local.createdAt) <= Date.parse(incoming.createdAt) ? local.createdAt : incoming.createdAt,
			updatedAt: incomingNewer ? incoming.updatedAt : local.updatedAt,
			messages,
		},
		added,
	};
}

/** Last-write-wins merge for flashcards by `updatedAt`. */
export function mergeSyncFlashcard(local: SyncFlashcard | undefined, incoming: SyncFlashcard): { card: SyncFlashcard; changed: boolean } {
	if (!local) return { card: incoming, changed: true };
	if (Date.parse(incoming.updatedAt) > Date.parse(local.updatedAt)) {
		return { card: incoming, changed: true };
	}
	return { card: local, changed: false };
}

export function isValidSyncBundle(raw: unknown): raw is SyncBundle {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
	const b = raw as Partial<SyncBundle>;
	return (
		b.version === 1 &&
		typeof b.exportedAt === "string" &&
		Array.isArray(b.chats) &&
		Array.isArray(b.nodes) &&
		Array.isArray(b.chains) &&
		Array.isArray(b.flashcards)
	);
}
