import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import {
	useExternalStoreRuntime,
	type AppendMessage,
	type AssistantRuntime,
	type ExternalStoreThreadData,
	type ThreadMessageLike,
} from "@assistant-ui/react-native";
import type { ChatRunState } from "../ai/generationManager";
import type { SyncChat, SyncMessage } from "../types";
import { buildMobileThreadMessages } from "./message-mapper";

export interface MobileActiveThreadSnapshot {
	chatId: string | null;
	messages: SyncMessage[];
	runState: ChatRunState;
}

export interface MobileChatTurnHandlers {
	onNewText: (text: string) => Promise<void> | void;
	onCancel: () => Promise<void> | void;
	onReloadLast: () => Promise<void> | void;
}

interface ProveMobileBridgeContextValue {
	publishThreadSnapshot: (snapshot: MobileActiveThreadSnapshot) => void;
	registerHandlers: (handlers: MobileChatTurnHandlers | null) => void;
}

const ProveMobileBridgeContext = createContext<ProveMobileBridgeContextValue>({
	publishThreadSnapshot: () => {},
	registerHandlers: () => {},
});

export function useProveMobileBridge(): ProveMobileBridgeContextValue {
	return useContext(ProveMobileBridgeContext);
}

const EMPTY_RUN_STATE: ChatRunState = {
	chatId: "__draft__",
	sending: false,
	startedAt: null,
	completedAt: null,
	streamingText: "",
	streamingThinking: "",
	liveSteps: [],
	lastToolNote: null,
	stoppedRun: null,
	lastError: null,
};

function extractAppendText(message: AppendMessage): string {
	return message.content
		.filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("\n")
		.trim();
}

export function useProveMobileRuntime({
	chats,
	activeChatId,
	onSwitchToThread,
	onSwitchToNewThread,
	onRenameThread,
	onDeleteThread,
}: {
	chats: readonly (SyncChat & { pinned?: boolean })[];
	activeChatId: string | null;
	onSwitchToThread: (chatId: string) => void;
	onSwitchToNewThread: () => void;
	onRenameThread: (chatId: string, newTitle: string) => Promise<void> | void;
	onDeleteThread: (chatId: string) => Promise<void> | void;
}): {
	runtime: AssistantRuntime;
	bridgeValue: ProveMobileBridgeContextValue;
} {
	const [snapshot, setSnapshot] = useState<MobileActiveThreadSnapshot>({
		chatId: activeChatId,
		messages: [],
		runState: EMPTY_RUN_STATE,
	});

	const handlersRef = useRef<MobileChatTurnHandlers | null>(null);

	const publishThreadSnapshot = useCallback((next: MobileActiveThreadSnapshot) => {
		setSnapshot((prev) => {
			if (
				prev.chatId === next.chatId &&
				prev.messages === next.messages &&
				prev.runState === next.runState
			) {
				return prev;
			}
			return next;
		});
	}, []);

	const registerHandlers = useCallback((handlers: MobileChatTurnHandlers | null) => {
		handlersRef.current = handlers;
	}, []);

	const bridgeValue = useMemo<ProveMobileBridgeContextValue>(
		() => ({ publishThreadSnapshot, registerHandlers }),
		[publishThreadSnapshot, registerHandlers],
	);

	const threadMessages = useMemo<ThreadMessageLike[]>(() => {
		if (snapshot.chatId && activeChatId && snapshot.chatId !== activeChatId) {
			return [];
		}
		return buildMobileThreadMessages(snapshot.messages, snapshot.runState);
	}, [snapshot, activeChatId]);

	const threadData = useMemo<readonly ExternalStoreThreadData<"regular">[]>(
		() =>
			chats.map((c) => ({
				id: c.id,
				status: "regular",
				title: c.title || "Untitled lesson",
			})),
		[chats],
	);

	const convertMessage = useCallback((msg: ThreadMessageLike) => msg, []);

	const onNew = useCallback(async (message: AppendMessage) => {
		const text = extractAppendText(message);
		if (!text) return;
		await handlersRef.current?.onNewText(text);
	}, []);

	const onReload = useCallback(async (_parentId: string | null) => {
		await handlersRef.current?.onReloadLast();
	}, []);

	const onCancel = useCallback(async () => {
		await handlersRef.current?.onCancel();
	}, []);

	const runtime = useExternalStoreRuntime<ThreadMessageLike>({
		messages: threadMessages,
		isRunning: snapshot.runState.sending,
		convertMessage,
		onNew,
		onReload,
		onCancel,
		adapters: {
			threadList: {
				threadId: activeChatId ?? undefined,
				threads: threadData,
				onSwitchToThread: (id) => {
					onSwitchToThread(id);
				},
				onSwitchToNewThread: () => {
					onSwitchToNewThread();
				},
				onRename: async (id, newTitle) => {
					await onRenameThread(id, newTitle);
				},
				onDelete: async (id) => {
					await onDeleteThread(id);
				},
			},
		},
	});

	return { runtime, bridgeValue };
}

export function ProveMobileBridgeProvider({
	value,
	children,
}: {
	value: ProveMobileBridgeContextValue;
	children: React.ReactNode;
}) {
	return React.createElement(ProveMobileBridgeContext.Provider, { value }, children);
}
