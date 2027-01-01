export type ProviderId = "gemini" | "openai" | "anthropic" | "custom";

export interface PlanStepNode {
	id: string;
	label: string;
	status?: "done" | "current" | "pending";
	parents?: string[];
}

export interface PlanBlockData {
	title?: string;
	steps: PlanStepNode[];
}

export interface AgentStepItem {
	label: string;
	detail?: string;
	status?: "active" | "done" | "error";
}

export interface ChatAttachment {
	kind: "image" | "pdf";
	name: string;
	mimeType: string;
	localUri?: string;
	sizeBytes?: number;
	storageId?: string;
	remoteUrl?: string;
	uploadStatus?: "local" | "uploading" | "uploaded" | "failed";
}

export interface FocusActionBlock {
	action: "suggest_lock" | "suggest_break" | "suggest_drill";
	minutes?: number;
	reason: string;
	ctaLabel?: string;
	topicHint?: string;
}

export interface FocusShieldConfig {
	enabled: boolean;
	lockDuringTimer: boolean;
	blockShortsReels: boolean;
	blockUnmappedBrowsers: boolean;
	strictMode: boolean;
	frictionMode: "hard" | "typing";
	unlockSentence: string;
	blockedPackages: string[];
	blockedUrls: string[];
	activeUntilMs: number | null;
}

export interface FocusPermissionStatus {
	nativeAvailable: boolean;
	accessibility: boolean;
	overlay: boolean;
	usageStats: boolean;
	batteryUnrestricted: boolean;
}

export interface InstalledAppInfo {
	packageName: string;
	label: string;
}

export interface AppUsageStat {
	packageName: string;
	label: string;
	minutesToday: number;
}

export interface InterceptEventRecord {
	id: string;
	packageName: string;
	label: string;
	reason: "app" | "shorts_reels" | "url" | "settings";
	occurredAt: number;
}

export interface SyncMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	createdAt: string;
	questionJson?: string;
	answerJson?: string;
	planJson?: string;
	focusJson?: string;
	thinking?: string;
	agentStepsJson?: string;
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
	deleted?: boolean;
	version?: number;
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
	deleted?: boolean;
	version?: number;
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
	deleted?: boolean;
	version?: number;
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
	deleted?: boolean;
	version?: number;
}

export interface SyncStudyEvent {
	id: string;
	dateKey: string;
	kind: "focus" | "review" | "chat" | "session_study" | "intercept" | "app_leave";
	minutes: number;
	createdAt: string;
	metaJson?: string;
}

export interface SyncBundle {
	version: 1;
	exportedAt: string;
	chats: SyncChat[];
	nodes: SyncGraphNode[];
	chains: SyncGraphChain[];
	flashcards: SyncFlashcard[];
	deletedChatIds?: string[];
	deletedNodeIds?: string[];
	studyEvents?: SyncStudyEvent[];
	restDays?: string[];
	restDaysUpdatedAt?: string;
	topics?: SyncTopic[];
	notes?: SyncNote[];
	onboardingState?: SyncOnboardingState;
	deletedTopicIds?: string[];
	deletedNoteIds?: string[];
}

export type SyncEntityKind =
	| "chat"
	| "message"
	| "node"
	| "chain"
	| "flashcard"
	| "study_event"
	| "study_prefs"
	| "topic"
	| "note"
	| "onboarding";

export interface SyncOutboxOp {
	opId: string;
	entityKind: SyncEntityKind;
	entityId: string;
	action: "upsert" | "delete" | "merge";
	baseVersion: number;
	payloadJson: string;
	createdAt: string;
	attempts: number;
	lastError: string | null;
	nextRetryAt: string | null;
}

export interface SyncConflictRecord {
	id: string;
	entityKind: "chat" | "node" | "flashcard";
	entityId: string;
	title: string;
	conflictFields: string[];
	localJson: string;
	remoteJson: string;
	baseJson: string;
	createdAt: string;
}

export type SyncHealthState =
	| "saved_local"
	| "syncing"
	| "synced"
	| "offline"
	| "failed"
	| "conflict";

export interface SyncStatusSnapshot {
	state: SyncHealthState;
	pendingCount: number;
	conflictCount: number;
	lastError: string | null;
	lastSyncedAt: string | null;
	label: string;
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

export interface SideThreadMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	createdAt: string;
}

export interface SideThread {
	id: string;
	chatId: string;
	anchorMessageId: string;
	anchorExcerpt: string;
	messages: SideThreadMessage[];
	updatedAt: string;
}
export interface QuestionOptionItem {
	label: string;
	value: string;
	description?: string;
}

export interface StructuredQuestion {
	type: "quiz" | "predict" | "check" | "explain" | "ask" | "no_answer";
	question: string;
	details?: string;
	options?: (string | { label: string; value?: string; description?: string })[];
	multiSelect?: boolean;
	correctIndex?: number;
	correctIndices?: number[];
	correctAnswer?: string | string[];
	allowCustom?: boolean;
	explanation?: string;
}

export type TutorStyle = "balanced" | "socratic" | "concise" | "deep";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high";

export interface AgentConfig {
	style: TutorStyle;
	customPrompt: string;
	maxContextTurns: number;
	autoExtractNodes: boolean;
	strongModel?: string;
	strongThinking?: ThinkingLevel;
	cheapModel?: string;
	cheapThinking?: ThinkingLevel;
	visionModel?: string;
	visionThinking?: ThinkingLevel;
	concurrentWorkers?: number;
	graphTools?: boolean;
	sessionTools?: boolean;
	toolResearch?: boolean;
	toolDemo?: boolean;
	toolVisual?: boolean;
	toolPdf?: boolean;
	graphShowLabels?: boolean;
}

export type SttProvider = "groq" | "openai" | "deepgram";

export interface ProviderConfig {
	activeProvider: ProviderId;
	geminiKey: string;
	geminiModel: string;
	openaiKey: string;
	openaiModel: string;
	anthropicKey: string;
	anthropicModel: string;
	customBaseUrl: string;
	customKey: string;
	customModel: string;
	tavilyKey?: string;
	sttProvider?: SttProvider;
	groqKey?: string;
	deepgramKey?: string;
	cachedModels?: Partial<Record<ProviderId, string[]>>;
	agent?: AgentConfig;
	updatedAt?: string;
}

export interface DesktopSyncConfig {
	serverUrl: string;
	deviceToken: string | null;
	deviceName: string | null;
	lastSyncedAt: string | null;
}

export const THEME = {
	bg: "#0f0f12",
	card: "#17171c",
	cardAlt: "#1f1f26",
	border: "#2a2a33",
	text: "#f4f4f6",
	muted: "#9ca3af",
	accent: "#60a5fa",
	accentBg: "#1e293b",
	green: "#4ade80",
	amber: "#fbbf24",
	red: "#f87171",
};
