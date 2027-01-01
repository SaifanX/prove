import {
	addMessage,
	deleteMessage,
	getChatWithMessages,
	renameChat,
	upsertGraphNode,
} from "../db/store";
import { parseAttachmentJson, readAttachmentBase64 } from "../lib/attachments";
import { scheduleCloudSync } from "../lib/convex-auth";
import { loadProviderConfig } from "../lib/secure-config";
import type { AgentStepItem, ChatAttachment, SyncChat, SyncGraphNode, SyncMessage } from "../types";
import {
	callAiProvider,
	deriveFallbackChatTitle,
	generateChatTitle,
	getActiveModelLabel,
} from "./providers";
import { buildToolContext } from "./tools";

export interface StoppedRunSnapshot {
	partialText: string;
	partialThinking: string;
	steps: AgentStepItem[];
	retryText: string;
	thinking?: string;
	confidence?: number;
	replaceAssistantId?: string;
	stoppedAt: number;
}

export interface ChatRunState {
	chatId: string;
	sending: boolean;
	startedAt?: number | null;
	completedAt?: number | null;
	streamingText: string;
	streamingThinking: string;
	liveSteps: AgentStepItem[];
	lastToolNote: string | null;
	stoppedRun?: StoppedRunSnapshot | null;
	lastError: {
		message: string;
		retryText: string;
		thinking?: string;
		confidence?: number;
		replaceAssistantId?: string;
	} | null;
}

export interface RunTurnParams {
	chatId: string;
	kind: "teach" | "practice";
	userText: string;
	thinking?: string;
	confidence?: number;
	imageBase64?: string;
	imageMime?: string;
	pdfBase64?: string;
	pdfName?: string;
	attachment?: ChatAttachment | null;
	/** True for new user prompt; false for Regenerate and Retry so prompt never duplicates. */
	persistUserMessage: boolean;
	/** When regenerating an existing assistant turn, remove old assistant message before saving replacement. */
	replaceAssistantId?: string;
	onUserSaved?: (chat: SyncChat, userMsg: SyncMessage) => void;
	onToast?: (msg: string, tone?: "info" | "success" | "error") => void;
	onDataChanged?: (addedNodes: SyncGraphNode[]) => void;
}

type Listener = (state: ChatRunState) => void;

const runs = new Map<string, ChatRunState>();
const listeners = new Map<string, Set<Listener>>();
const abortSignals = new Map<string, { aborted: boolean; onAbort?: () => void }>();

const activeTurnParams = new Map<
	string,
	Pick<RunTurnParams, "userText" | "thinking" | "confidence" | "replaceAssistantId">
>();

function emit(chatId: string): void {
	const state = getChatRunState(chatId);
	const set = listeners.get(chatId);
	if (!set) return;
	for (const fn of set) fn(state);
}

export function getChatRunState(chatId: string): ChatRunState {
	return (
		runs.get(chatId) ?? {
			chatId,
			sending: false,
			startedAt: null,
			completedAt: null,
			streamingText: "",
			streamingThinking: "",
			liveSteps: [],
			lastToolNote: null,
			stoppedRun: null,
			lastError: null,
		}
	);
}

export function subscribeChatRun(chatId: string, listener: Listener): () => void {
	let set = listeners.get(chatId);
	if (!set) {
		set = new Set();
		listeners.set(chatId, set);
	}
	set.add(listener);
	listener(getChatRunState(chatId));
	return () => {
		set?.delete(listener);
		if (set && set.size === 0) listeners.delete(chatId);
	};
}

export function clearChatRunError(chatId: string): void {
	const cur = runs.get(chatId);
	if (!cur || !cur.lastError) return;
	runs.set(chatId, { ...cur, lastError: null });
	emit(chatId);
}

export function dismissStoppedRun(chatId: string): void {
	const cur = runs.get(chatId);
	if (!cur || !cur.stoppedRun) return;
	runs.set(chatId, { ...cur, stoppedRun: null });
	emit(chatId);
}

export function abortChatRun(chatId: string): void {
	const sig = abortSignals.get(chatId);
	if (sig) {
		sig.aborted = true;
		sig.onAbort?.();
		abortSignals.delete(chatId);
	}
	const cur = runs.get(chatId);
	const params = activeTurnParams.get(chatId);
	if (cur) {
		runs.set(chatId, {
			...cur,
			sending: false,
			completedAt: Date.now(),
			streamingText: "",
			streamingThinking: "",
			liveSteps: [],
			stoppedRun: params
				? {
						partialText: cur.streamingText,
						partialThinking: cur.streamingThinking,
						steps: cur.liveSteps.map((s) =>
							s.status === "active" ? { ...s, status: "done" as const } : s,
						),
						retryText: params.userText,
						thinking: params.thinking,
						confidence: params.confidence,
						replaceAssistantId: params.replaceAssistantId,
						stoppedAt: Date.now(),
					}
				: null,
		});
		emit(chatId);
	}
}

export async function startChatRun(params: RunTurnParams): Promise<{
	ok: boolean;
	assistantMsg?: SyncMessage;
	addedNodes: SyncGraphNode[];
}> {
	const { chatId, kind, userText, thinking, confidence } = params;
	const existing = runs.get(chatId);
	if (existing?.sending) {
		return { ok: false, addedNodes: [] };
	}

	const signal: { aborted: boolean; onAbort?: () => void } = { aborted: false };
	abortSignals.set(chatId, signal);
	activeTurnParams.set(chatId, {
		userText,
		thinking,
		confidence,
		replaceAssistantId: params.replaceAssistantId,
	});

	const update = (patch: Partial<ChatRunState>) => {
		const prev = getChatRunState(chatId);
		runs.set(chatId, { ...prev, ...patch, chatId });
		emit(chatId);
	};

	update({
		sending: true,
		startedAt: Date.now(),
		completedAt: null,
		streamingText: "",
		streamingThinking: "",
		liveSteps: [{ label: "Preparing turn", detail: "Reading lesson history", status: "active" }],
		stoppedRun: null,
		lastError: null,
	});

	try {
		if (params.replaceAssistantId) {
			await deleteMessage(params.replaceAssistantId);
		}

		if (params.persistUserMessage) {
			const cleanText =
				userText || (params.attachment?.name ? `[${params.attachment.kind === "pdf" ? "PDF" : "Image"}: ${params.attachment.name}]` : params.pdfName ? `[PDF: ${params.pdfName}]` : "[Attached image]");
			const userMsg = await addMessage(chatId, {
				role: "user",
				text: cleanText,
				thinking,
				confidence,
				attachmentJson: params.attachment ? JSON.stringify(params.attachment) : undefined,
			});
			const loaded = await getChatWithMessages(chatId);
			if (loaded) {
				if (
					loaded.messages.length === 1 &&
					(loaded.title === "New Lesson" || loaded.title === "Practice Session") &&
					userText
				) {
					const fallbackTitle = deriveFallbackChatTitle(userText);
					await renameChat(chatId, fallbackTitle);
					loaded.title = fallbackTitle;
					void loadProviderConfig()
						.then((titleCfg) => generateChatTitle(titleCfg, userText))
						.then(async (aiTitle) => {
							if (!aiTitle || aiTitle === fallbackTitle) return;
							const latest = await getChatWithMessages(chatId);
							if (latest && latest.title === fallbackTitle) {
								await renameChat(chatId, aiTitle);
								scheduleCloudSync();
							}
						})
						.catch(() => {});
				}
				params.onUserSaved?.(loaded, userMsg);
			}
		}

		const latestChat = await getChatWithMessages(chatId);
		const historyForModel = latestChat
			? latestChat.messages.slice(0, -1)
			: [];

		// Recover persisted attachment bytes automatically for Retry / Regenerate flows
		let resolvedImageBase64 = params.imageBase64;
		let resolvedImageMime = params.imageMime;
		let resolvedPdfBase64 = params.pdfBase64;
		let resolvedPdfName = params.pdfName;
		if (!resolvedImageBase64 && !resolvedPdfBase64) {
			const lastUser = latestChat?.messages
				.slice()
				.reverse()
				.find((m) => m.role === "user");
			const persistedAtt = params.attachment ?? parseAttachmentJson(lastUser?.attachmentJson);
			if (persistedAtt) {
				const b64 = await readAttachmentBase64(persistedAtt);
				if (b64) {
					if (persistedAtt.kind === "pdf") {
						resolvedPdfBase64 = b64;
						resolvedPdfName = persistedAtt.name;
					} else {
						resolvedImageBase64 = b64;
						resolvedImageMime = persistedAtt.mimeType;
					}
				} else if (persistedAtt.kind === "pdf") {
					resolvedPdfName = persistedAtt.name;
				}
			}
		}

		update({
			liveSteps: [{ label: "Gathering study context", detail: "Clock, telemetry & memory", status: "active" }],
		});
		const cfg = await loadProviderConfig();
		const activeModel = getActiveModelLabel(cfg);
		const promptWithReasoning = thinking
			? `${userText}\nThinking: ${thinking}${typeof confidence === "number" ? ` (Confidence: ${confidence}%)` : ""}`
			: userText || (params.pdfName ? `Summarize and help me understand ${params.pdfName}.` : "Help me understand this image.");

		const { context: toolContext, trace } = await buildToolContext(cfg, promptWithReasoning, chatId);
		const steps: AgentStepItem[] = [];
		if (trace.activeSkill) steps.push({ label: "Teaching skill", detail: trace.activeSkill, status: "done" });
		steps.push({ label: "Internal telemetry", detail: "Clock, streak & flashcards", status: "done" });
		if (trace.usedSideChats > 0) steps.push({ label: "Side-chat context", detail: `${trace.usedSideChats} thread${trace.usedSideChats === 1 ? "" : "s"}`, status: "done" });
		if (trace.usedGraph > 0) steps.push({ label: "Knowledge graph", detail: `${trace.usedGraph} matched node${trace.usedGraph === 1 ? "" : "s"}`, status: "done" });
		if (trace.usedSessions > 0) steps.push({ label: "Past sessions", detail: `${trace.usedSessions} snippet${trace.usedSessions === 1 ? "" : "s"}`, status: "done" });
		if (trace.usedWeb > 0) {
			steps.push({ label: "Live web search", detail: `${trace.usedWeb} result${trace.usedWeb === 1 ? "" : "s"}`, status: "done" });
			params.onToast?.(`Used ${trace.usedWeb} web search results`, "info");
		}
		if (resolvedPdfName) steps.push({ label: "PDF attachment", detail: resolvedPdfName, status: "done" });
		if (resolvedImageBase64) steps.push({ label: "Image attachment", detail: "Vision input", status: "done" });

		const usedParts: string[] = [];
		if (trace.activeSkill) usedParts.push(`Skill: ${trace.activeSkill}`);
		if (trace.usedGraph > 0) usedParts.push(`Graph (${trace.usedGraph})`);
		if (trace.usedSessions > 0) usedParts.push(`Sessions (${trace.usedSessions})`);
		if (trace.usedWeb > 0) usedParts.push(`Web (${trace.usedWeb})`);

		update({
			lastToolNote: usedParts.length > 0 ? usedParts.join(" · ") : null,
			liveSteps: [...steps, { label: "Generating response", detail: activeModel || cfg.activeProvider, status: "active" }],
		});

		const reply = await callAiProvider(cfg, {
			kind,
			history: historyForModel,
			userText: promptWithReasoning,
			imageBase64: resolvedImageBase64,
			imageMime: resolvedImageMime,
			pdfBase64: resolvedPdfBase64,
			pdfName: resolvedPdfName,
			toolContext,
			onToken: (partial) => update({ streamingText: partial }),
			onThinking: (thought) => update({ streamingThinking: thought }),
			signal,
		});

		steps.push({
			label: "Reasoning & structure",
			detail: reply.thinking ? "Complete with thought trace" : "Complete",
			status: "done",
		});

		const addedNodes: SyncGraphNode[] = [];
		if (reply.extractedNodes.length > 0) {
			for (const cand of reply.extractedNodes) {
				addedNodes.push(
					await upsertGraphNode({
						name: cand.name,
						statement: cand.statement,
						sessionId: chatId,
					}),
				);
			}
			steps.push({
				label: "Knowledge graph update",
				detail: `+${addedNodes.length} concept${addedNodes.length === 1 ? "" : "s"} saved`,
				status: "done",
			});
		}

		const assistantMsg = await addMessage(chatId, {
			role: "assistant",
			text: reply.text,
			thinking: reply.thinking,
			agentStepsJson: JSON.stringify(steps),
			questionJson: reply.question ? JSON.stringify(reply.question) : undefined,
			planJson: reply.plan ? JSON.stringify(reply.plan) : undefined,
		});

		scheduleCloudSync();
		update({
			sending: false,
			completedAt: Date.now(),
			streamingText: "",
			streamingThinking: "",
			liveSteps: [],
			stoppedRun: null,
			lastError: null,
		});
		params.onDataChanged?.(addedNodes);
		return { ok: true, assistantMsg, addedNodes };
	} catch (err) {
		const message = err instanceof Error ? err.message : "Could not reach AI provider.";
		if (message === "Stopped.") {
			update({
				sending: false,
				completedAt: Date.now(),
				streamingText: "",
				streamingThinking: "",
				liveSteps: [],
			});
			params.onToast?.("Generation stopped");
		} else {
			update({
				sending: false,
				completedAt: Date.now(),
				streamingText: "",
				streamingThinking: "",
				liveSteps: [],
				stoppedRun: null,
				lastError: {
					message,
					retryText: userText,
					thinking,
					confidence,
					replaceAssistantId: params.replaceAssistantId,
				},
			});
			params.onToast?.(message, "error");
		}
		return { ok: false, addedNodes: [] };
	} finally {
		abortSignals.delete(chatId);
		activeTurnParams.delete(chatId);
	}
}
