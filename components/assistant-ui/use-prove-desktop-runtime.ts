"use client";

import { useCallback, useMemo } from "react";
import {
	useExternalStoreRuntime,
	type AppendMessage,
	type AssistantRuntime,
	type ThreadMessageLike,
} from "@assistant-ui/react";
import type { LhViewMessage } from "@/src/core";

type DesktopPart = Exclude<ThreadMessageLike["content"], string>[number];

function mapToolStateToResult(part: {
	state?: string;
	output?: unknown;
	errorText?: string;
	result?: unknown;
}) {
	if (part.state === "output-error") {
		return { result: part.errorText ?? "Tool failed", isError: true };
	}
	if (part.state === "output-available") {
		return { result: part.output ?? part.result ?? { ok: true }, isError: false };
	}
	return { result: undefined, isError: false };
}

/**
 * Maps a Prove `LhViewMessage` (native grouped transcript view model) into
 * `@assistant-ui/react`'s `ThreadMessageLike` representation.
 */
export function mapDesktopViewMessageToThreadMessage(
	msg: LhViewMessage,
	options?: { isStreaming?: boolean },
): ThreadMessageLike {
	if (msg.role === "user") {
		const userText = msg.parts
			.filter((p) => p.type === "text" && typeof p.text === "string")
			.map((p) => p.text ?? "")
			.join("\n");
		return {
			id: msg.id,
			role: "user",
			content: userText,
			status: { type: "complete", reason: "stop" },
		};
	}

	const parts: DesktopPart[] = [];
	for (let i = 0; i < msg.parts.length; i++) {
		const p = msg.parts[i]!;
		if (p.type === "reasoning") {
			if (p.text?.trim()) {
				parts.push({
					type: "reasoning",
					id: p.id ?? `${msg.id}:reasoning:${i}`,
					text: p.text,
				});
			}
			continue;
		}
		if (p.type === "text") {
			if (p.text !== undefined) {
				parts.push({
					type: "text",
					id: p.id ?? `${msg.id}:text:${i}`,
					text: p.text,
				});
			}
			continue;
		}
		if (p.type.startsWith("tool-")) {
			const toolName = p.type.slice("tool-".length);
			const argsObj =
				p.input && typeof p.input === "object" && !Array.isArray(p.input)
					? (p.input as Record<string, unknown>)
					: {};
			const outcome = mapToolStateToResult(p);
			parts.push({
				type: "tool-call",
				toolCallId: p.toolCallId ?? `${msg.id}:tool:${i}`,
				toolName,
				args: argsObj as never,
				argsText: typeof p.input === "string" ? p.input : JSON.stringify(argsObj),
				result: outcome.result,
				isError: outcome.isError,
			});
		}
	}

	if (parts.length === 0) {
		parts.push({ type: "text", text: "" });
	}

	return {
		id: msg.id,
		role: "assistant",
		content: parts,
		status: options?.isStreaming
			? { type: "running" }
			: { type: "complete", reason: "stop" },
	};
}

export interface ProveDesktopRuntimeOptions {
	messages: readonly LhViewMessage[];
	busy: boolean;
	error: { message: string } | null;
	stopped: boolean;
	onSendText: (text: string) => Promise<void> | void;
	onReloadFailed: () => Promise<void> | void;
	onAbortTurn: () => Promise<void> | void;
}

export function useProveDesktopRuntime({
	messages,
	busy,
	error,
	stopped,
	onSendText,
	onReloadFailed,
	onAbortTurn,
}: ProveDesktopRuntimeOptions): AssistantRuntime {
	const threadMessages = useMemo<ThreadMessageLike[]>(() => {
		const lastIdx = messages.length - 1;
		const mapped = messages.map((m, idx) =>
			mapDesktopViewMessageToThreadMessage(m, {
				isStreaming: busy && idx === lastIdx && m.role === "assistant",
			}),
		);
		if (!busy && error) {
			mapped.push({
				id: "desktop-error-tail",
				role: "assistant",
				content: [{ type: "text", text: error.message }],
				status: { type: "incomplete", reason: "error", error: error.message },
			});
		} else if (!busy && stopped) {
			mapped.push({
				id: "desktop-stopped-tail",
				role: "assistant",
				content: [{ type: "text", text: "Generation stopped." }],
				status: { type: "incomplete", reason: "cancelled" },
			});
		}
		return mapped;
	}, [messages, busy, error, stopped]);

	const convertMessage = useCallback((m: ThreadMessageLike) => m, []);

	const onNew = useCallback(
		async (message: AppendMessage) => {
			const text = message.content
				.filter((p): p is { type: "text"; text: string } => p.type === "text")
				.map((p) => p.text)
				.join("\n")
				.trim();
			if (text) await onSendText(text);
		},
		[onSendText],
	);

	const onReload = useCallback(
		async (_parentId: string | null) => {
			await onReloadFailed();
		},
		[onReloadFailed],
	);

	const onCancel = useCallback(async () => {
		await onAbortTurn();
	}, [onAbortTurn]);

	return useExternalStoreRuntime<ThreadMessageLike>({
		messages: threadMessages,
		isRunning: busy,
		convertMessage,
		onNew,
		onReload,
		onCancel,
	});
}
