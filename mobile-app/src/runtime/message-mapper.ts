import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { ChatRunState } from "../ai/generationManager";
import type { AgentStepItem, SyncMessage } from "../types";

type ThreadPart = Exclude<ThreadMessageLike["content"], string>[number];

function safeParseAgentSteps(raw?: string): AgentStepItem[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(item): item is AgentStepItem =>
				Boolean(item && typeof item === "object" && typeof (item as AgentStepItem).label === "string"),
		);
	} catch {
		return [];
	}
}

function stripRawXmlTags(text: string): string {
	return text
		.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
		.replace(/<(?:problem|lh_plan|lh_question|lh_nodes)>[\s\S]*?<\/(?:problem|lh_plan|lh_question|lh_nodes)>/gi, "")
		.trim();
}

function mapStepToToolPart(step: AgentStepItem, messageId: string, index: number): ThreadPart {
	const status = step.status ?? "done";
	return {
		type: "tool-call",
		toolCallId: `${messageId}:step:${index}`,
		toolName: step.label,
		args: {
			...(step.detail ? { detail: step.detail } : {}),
			status,
		},
		argsText: step.detail ?? step.label,
		result: status === "active" ? undefined : { ok: status !== "error", detail: step.detail ?? step.label },
		isError: status === "error",
	};
}

/**
 * Pure mapper converting a persisted `SyncMessage` into `@assistant-ui/react-native` `ThreadMessageLike`.
 * Kept free of Expo/RN native imports so Node unit tests can import and verify it directly.
 */
export function mapSyncMessageToThreadMessage(msg: SyncMessage): ThreadMessageLike {
	const createdAt = msg.createdAt ? new Date(msg.createdAt) : new Date();
	if (msg.role === "user") {
		return {
			id: msg.id,
			role: "user",
			createdAt,
			content: msg.text || "",
			status: { type: "complete", reason: "stop" },
		};
	}

	const parts: ThreadPart[] = [];
	if (msg.thinking?.trim()) {
		parts.push({
			type: "reasoning",
			id: `${msg.id}:reasoning`,
			text: msg.thinking.trim(),
		});
	}

	const steps = safeParseAgentSteps(msg.agentStepsJson);
	steps.forEach((step, idx) => {
		parts.push(mapStepToToolPart(step, msg.id, idx));
	});

	const cleanText = stripRawXmlTags(msg.text || "");
	if (cleanText || parts.length === 0) {
		parts.push({
			type: "text",
			id: `${msg.id}:text`,
			text: cleanText,
		});
	}

	return {
		id: msg.id,
		role: "assistant",
		createdAt,
		content: parts,
		status: { type: "complete", reason: "stop" },
		metadata: {
			custom: {
				hasQuestion: Boolean(msg.questionJson),
				hasPlan: Boolean(msg.planJson),
				answerJson: msg.answerJson ?? null,
			},
		},
	};
}

/**
 * Projects persisted SQLite messages plus active stream / stopped / error state into an Assistant-UI thread list.
 */
export function buildMobileThreadMessages(
	messages: readonly SyncMessage[],
	runState: Pick<
		ChatRunState,
		"chatId" | "sending" | "streamingText" | "streamingThinking" | "liveSteps" | "stoppedRun" | "lastError"
	>,
): ThreadMessageLike[] {
	const mapped = messages.map(mapSyncMessageToThreadMessage);

	if (runState.sending) {
		const liveId = `live-${runState.chatId}`;
		const liveParts: ThreadPart[] = [];
		if (runState.streamingThinking.trim()) {
			liveParts.push({
				type: "reasoning",
				id: `${liveId}:reasoning`,
				text: runState.streamingThinking.trim(),
			});
		}
		runState.liveSteps.forEach((step, idx) => {
			liveParts.push(mapStepToToolPart(step, liveId, idx));
		});
		liveParts.push({
			type: "text",
			id: `${liveId}:text`,
			text: stripRawXmlTags(runState.streamingText),
		});
		mapped.push({
			id: liveId,
			role: "assistant",
			createdAt: new Date(),
			content: liveParts,
			status: { type: "running" },
		});
		return mapped;
	}

	if (runState.stoppedRun) {
		const stoppedId = `stopped-${runState.chatId}`;
		const stoppedParts: ThreadPart[] = [];
		if (runState.stoppedRun.partialThinking.trim()) {
			stoppedParts.push({
				type: "reasoning",
				id: `${stoppedId}:reasoning`,
				text: runState.stoppedRun.partialThinking.trim(),
			});
		}
		runState.stoppedRun.steps.forEach((step, idx) => {
			stoppedParts.push(mapStepToToolPart(step, stoppedId, idx));
		});
		if (runState.stoppedRun.partialText.trim()) {
			stoppedParts.push({
				type: "text",
				id: `${stoppedId}:text`,
				text: stripRawXmlTags(runState.stoppedRun.partialText),
			});
		}
		mapped.push({
			id: stoppedId,
			role: "assistant",
			createdAt: new Date(runState.stoppedRun.stoppedAt),
			content: stoppedParts.length > 0 ? stoppedParts : [{ type: "text", text: "" }],
			status: { type: "incomplete", reason: "cancelled" },
		});
		return mapped;
	}

	if (runState.lastError) {
		mapped.push({
			id: `error-${runState.chatId}`,
			role: "assistant",
			createdAt: new Date(),
			content: [{ type: "text", text: runState.lastError.message }],
			status: { type: "incomplete", reason: "error", error: runState.lastError.message },
		});
	}

	return mapped;
}
