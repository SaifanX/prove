import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	FlatList,
	Image,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { ArrowDown, ArrowUp, ImagePlus, Layers, RotateCcw, Settings2, Square, X } from "lucide-react-native";
import { addMessage, createChat, getChatWithMessages, makeId, renameChat, saveFlashcard, upsertGraphNode } from "../db/store";
import { callAiProvider, getActiveModelLabel } from "../ai/providers";
import { loadProviderConfig } from "../lib/secure-config";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { MarkdownText } from "../components/MarkdownText";
import type { StructuredQuestion, SyncChat, SyncMessage } from "../types";

const CONFIDENCE_STOPS = [0, 25, 50, 75, 100] as const;

const QuestionCard = React.memo(function QuestionCard({
	q,
	alreadyAnswered,
	onSubmitAnswer,
	disabled,
}: {
	q: StructuredQuestion;
	alreadyAnswered: boolean;
	onSubmitAnswer: (summary: string, thinking?: string, confidence?: number) => void;
	disabled: boolean;
}) {
	const { theme } = useTheme();
	const [picked, setPicked] = useState<number | null>(null);
	const [dontKnow, setDontKnow] = useState(false);
	const [confidence, setConfidence] = useState<number>(50);
	const [thinking, setThinking] = useState("");
	const [localSubmitted, setLocalSubmitted] = useState(false);
	const submitted = alreadyAnswered || localSubmitted;

	const canSubmit = !disabled && !submitted && (dontKnow || picked !== null || (!q.options?.length && thinking.trim().length > 0));

	const handleSubmit = () => {
		if (!canSubmit) return;
		setLocalSubmitted(true);
		const chosen = dontKnow
			? "I don't know"
			: picked !== null && q.options?.[picked]
				? q.options[picked]!
				: thinking.trim();
		const text = dontKnow ? "I don't know." : `Answer: ${chosen}`;
		onSubmitAnswer(text, thinking.trim() || undefined, dontKnow ? undefined : confidence);
	};

	return (
		<View style={[styles.qCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
			<Text style={[styles.qLabel, { color: theme.textMuted }]}>
				{q.type.toUpperCase()}{submitted ? " · ANSWERED" : ""}
			</Text>
			<Text style={[styles.qText, { color: theme.text }]}>{q.question}</Text>

			{q.options?.map((opt, idx) => {
				const selected = !dontKnow && picked === idx;
				const isCorrect = q.correctIndex === idx;
				const showVerdict = submitted && q.correctIndex !== undefined;
				const borderColor = showVerdict && isCorrect
					? theme.success
					: showVerdict && selected && !isCorrect
						? theme.error
						: selected
							? theme.text
							: theme.hairline;
				return (
					<Pressable
						key={idx}
						disabled={submitted}
						onPress={() => {
							setDontKnow(false);
							setPicked(idx);
						}}
						style={[styles.qOption, { borderColor, backgroundColor: selected ? theme.surfaceAlt : theme.background }]}
					>
						<Text style={[styles.qOptionText, { color: theme.text }]}>{opt}</Text>
					</Pressable>
				);
			})}

			{!submitted && q.options && q.options.length > 0 && (
				<Pressable
					onPress={() => {
						setDontKnow((v) => !v);
						setPicked(null);
					}}
					style={[
						styles.qOption,
						{
							borderStyle: "dashed",
							borderColor: dontKnow ? theme.text : theme.hairline,
							backgroundColor: dontKnow ? theme.surfaceAlt : "transparent",
						},
					]}
				>
					<Text style={[styles.qOptionText, { color: dontKnow ? theme.text : theme.textMuted }]}>
						I don&apos;t know
					</Text>
				</Pressable>
			)}

			{!submitted && !dontKnow && q.options && q.options.length > 0 && (
				<View style={styles.confWrap}>
					<Text style={[styles.confLabel, { color: theme.textMuted }]}>CONFIDENCE · {confidence}%</Text>
					<View style={styles.confRow}>
						{CONFIDENCE_STOPS.map((stop) => {
							const active = confidence === stop;
							return (
								<Pressable
									key={stop}
									onPress={() => setConfidence(stop)}
									style={[
										styles.confStop,
										{
											borderColor: active ? theme.text : theme.hairline,
											backgroundColor: active ? theme.primaryBg : theme.background,
										},
									]}
								>
									<Text style={{ fontSize: 11, fontWeight: "600", color: active ? theme.primaryFg : theme.textMuted }}>
										{stop}%
									</Text>
								</Pressable>
							);
						})}
					</View>
				</View>
			)}

			{!submitted && (
				<>
					<TextInput
						value={thinking}
						onChangeText={setThinking}
						placeholder={q.options?.length ? "Your thinking (why this answer?)…" : "Type your answer & reasoning…"}
						placeholderTextColor={theme.textMuted}
						multiline
						style={[styles.thinkingInput, { backgroundColor: theme.background, borderColor: theme.hairline, color: theme.text }]}
					/>
					<Pressable
						disabled={!canSubmit}
						onPress={handleSubmit}
						style={[styles.submitBtn, { backgroundColor: canSubmit ? theme.primaryBg : theme.hairline }]}
					>
						<Text style={{ color: canSubmit ? theme.primaryFg : theme.textMuted, fontSize: 13, fontWeight: "600" }}>
							Submit answer
						</Text>
					</Pressable>
				</>
			)}

			{submitted && q.explanation ? (
				<View style={[styles.qExplainBox, { borderTopColor: theme.hairline }]}>
					<Text style={[styles.qExplainLabel, { color: theme.textMuted }]}>WHY</Text>
					<MarkdownText content={q.explanation} />
				</View>
			) : null}
		</View>
	);
});

const MessageRow = React.memo(function MessageRow({
	item,
	alreadyAnswered,
	sending,
	onSubmitAnswer,
	onMakeFlashcard,
}: {
	item: SyncMessage;
	alreadyAnswered: boolean;
	sending: boolean;
	onSubmitAnswer: (summary: string, thinking?: string, confidence?: number) => void;
	onMakeFlashcard: (item: SyncMessage) => void;
}) {
	const { theme } = useTheme();
	const parsedQ = useMemo<StructuredQuestion | null>(() => {
		if (!item.questionJson) return null;
		try {
			return JSON.parse(item.questionJson) as StructuredQuestion;
		} catch {
			return null;
		}
	}, [item.questionJson]);

	if (item.role === "user") {
		return (
			<View style={[styles.userBubble, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Text style={[styles.userText, { color: theme.text }]}>{item.text}</Text>
				{item.thinking ? (
					<Text style={[styles.userThinking, { color: theme.textMuted }]}>
						Thinking: {item.thinking}
						{typeof item.confidence === "number" ? ` · ${item.confidence}%` : ""}
					</Text>
				) : null}
			</View>
		);
	}

	return (
		<View style={styles.assistantBlock}>
			<MarkdownText content={item.text} />
			{parsedQ && (
				<QuestionCard
					q={parsedQ}
					alreadyAnswered={alreadyAnswered}
					disabled={sending}
					onSubmitAnswer={onSubmitAnswer}
				/>
			)}
			<View style={styles.actionBar}>
				<Pressable onPress={() => onMakeFlashcard(item)} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
					<Layers color={theme.textMuted} size={12} />
					<Text style={[styles.actionText, { color: theme.textMuted }]}>Make Flashcard</Text>
				</Pressable>
			</View>
		</View>
	);
});

export function ChatScreen({
	chatId,
	draftKind = "teach",
	onCreated,
	onTitleChange,
	onOpenSettings,
}: {
	chatId: string | null;
	draftKind?: "teach" | "practice";
	onCreated?: (newChatId: string) => void;
	onTitleChange?: () => void;
	onOpenSettings?: () => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const keyboardHeight = useKeyboardHeight();
	const [chat, setChat] = useState<SyncChat | null>(null);
	const [input, setInput] = useState("");
	const [sending, setSending] = useState(false);
	const [streamingText, setStreamingText] = useState("");
	const [image, setImage] = useState<{ uri: string; base64: string; mime: string } | null>(null);
	const [modelLabel, setModelLabel] = useState("");
	const [lastError, setLastError] = useState<{ message: string; retryText: string } | null>(null);
	const [showScrollDown, setShowScrollDown] = useState(false);

	const listRef = useRef<FlatList<SyncMessage> | null>(null);
	const isNearBottomRef = useRef(true);
	const abortSignalRef = useRef<{ aborted: boolean; onAbort?: () => void } | null>(null);

	useEffect(() => {
		void loadProviderConfig().then((cfg) => setModelLabel(getActiveModelLabel(cfg)));
	}, [chatId]);

	useEffect(() => {
		if (!chatId) {
			setChat({
				id: "__draft__",
				title: draftKind === "practice" ? "Practice Session" : "New Lesson",
				kind: draftKind,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
				messages: [],
			});
			return;
		}
		void getChatWithMessages(chatId).then(setChat);
	}, [chatId, draftKind]);

	const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
		const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
		const near = layoutMeasurement.height + contentOffset.y >= contentSize.height - 80;
		isNearBottomRef.current = near;
		setShowScrollDown(!near && contentSize.height > layoutMeasurement.height + 120);
	}, []);

	// Scroll composer into view when Android keyboard opens
	useEffect(() => {
		if (keyboardHeight > 0 && isNearBottomRef.current) {
			setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
		}
	}, [keyboardHeight]);

	// Only auto-scroll when the user hasn't manually scrolled up
	useEffect(() => {
		if (streamingText && isNearBottomRef.current) {
			listRef.current?.scrollToEnd({ animated: false });
		}
	}, [streamingText]);

	const openAttachMenu = useCallback(() => {
		dialog.actionSheet({
			title: "Attach photo",
			actions: [
				{
					label: "Take photo (Camera)",
					onPress: async () => {
						const perm = await ImagePicker.requestCameraPermissionsAsync();
						if (!perm.granted) {
							dialog.toast("Allow camera access in Android settings", "error");
							return;
						}
						const res = await ImagePicker.launchCameraAsync({ quality: 0.8, base64: true });
						const asset = res.assets?.[0];
						if (!res.canceled && asset?.base64) {
							setImage({ uri: asset.uri, base64: asset.base64, mime: asset.mimeType || "image/jpeg" });
						}
					},
				},
				{
					label: "Choose from photo library",
					onPress: async () => {
						const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
						if (!perm.granted) {
							dialog.toast("Allow photo library access in Android settings", "error");
							return;
						}
						const res = await ImagePicker.launchImageLibraryAsync({
							mediaTypes: ["images"],
							quality: 0.8,
							base64: true,
						});
						const asset = res.assets?.[0];
						if (!res.canceled && asset?.base64) {
							setImage({ uri: asset.uri, base64: asset.base64, mime: asset.mimeType || "image/jpeg" });
						}
					},
				},
			],
		});
	}, [dialog]);

	const handleStop = () => {
		if (abortSignalRef.current) {
			abortSignalRef.current.aborted = true;
			abortSignalRef.current.onAbort?.();
			abortSignalRef.current = null;
		}
		setSending(false);
		setStreamingText("");
	};

	const sendTurn = useCallback(async (textToSend: string, thinking?: string, confidence?: number) => {
		if (!chat || sending) return;
		setSending(true);
		setStreamingText("");
		setLastError(null);
		isNearBottomRef.current = true;
		const attached = image;
		setImage(null);

		const signal: { aborted: boolean; onAbort?: () => void } = { aborted: false };
		abortSignalRef.current = signal;

		try {
			let active = chat;
			if (active.id === "__draft__") {
				const initialTitle = textToSend ? textToSend.slice(0, 42).trim() : (active.kind === "practice" ? "Practice Session" : "New Lesson");
				active = await createChat(initialTitle, active.kind);
				onCreated?.(active.id);
				onTitleChange?.();
			}

			const userMsg = await addMessage(active.id, {
				role: "user",
				text: textToSend || "[Attached image]",
				thinking,
				confidence,
			});
			const nextMessages = [...active.messages, userMsg];
			let nextTitle = active.title;
			if (active.messages.length === 0 && (active.title === "New Lesson" || active.title === "Practice Session") && textToSend) {
				nextTitle = textToSend.slice(0, 42).trim();
				await renameChat(active.id, nextTitle);
				onTitleChange?.();
			}
			setChat({ ...active, title: nextTitle, messages: nextMessages });

			const cfg = await loadProviderConfig();
			const promptWithReasoning = thinking
				? `${textToSend}\nThinking: ${thinking}${typeof confidence === "number" ? ` (Confidence: ${confidence}%)` : ""}`
				: textToSend || "Help me understand this image.";

			const reply = await callAiProvider(cfg, {
				kind: active.kind,
				history: active.messages,
				userText: promptWithReasoning,
				imageBase64: attached?.base64,
				imageMime: attached?.mime,
				onToken: (partial) => setStreamingText(partial),
				signal,
			});

			const aiMsg = await addMessage(active.id, {
				role: "assistant",
				text: reply.text,
				questionJson: reply.question ? JSON.stringify(reply.question) : undefined,
			});
			setChat((prev) => (prev ? { ...prev, messages: [...prev.messages, aiMsg] } : prev));

			if (reply.extractedNodes.length > 0) {
				for (const cand of reply.extractedNodes) {
					await upsertGraphNode({ name: cand.name, statement: cand.statement, sessionId: active.id });
				}
				onTitleChange?.();
				dialog.toast(`+${reply.extractedNodes.length} added to Knowledge Graph`, "success");
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : "Could not reach AI provider.";
			if (message !== "Stopped.") {
				setLastError({ message, retryText: textToSend });
				dialog.toast(message, "error");
			} else {
				dialog.toast("Generation stopped");
			}
		} finally {
			abortSignalRef.current = null;
			setStreamingText("");
			setSending(false);
		}
	}, [chat, sending, image, onCreated, onTitleChange, dialog]);

	const handleMakeFlashcard = useCallback(async (item: SyncMessage) => {
		const front = await dialog.prompt({
			title: "Flashcard question (front)",
			initialValue: chat?.title ? `About ${chat.title}:` : "",
			placeholder: "Question prompt…",
			confirmLabel: "Save Card",
		});
		if (!front?.trim()) return;
		const now = new Date().toISOString();
		await saveFlashcard({
			id: makeId("fc"),
			deck: chat?.title || "General",
			front: front.trim(),
			back: item.text.slice(0, 600),
			dueAt: now,
			intervalDays: 0,
			ease: 2.5,
			reps: 0,
			lapses: 0,
			updatedAt: now,
		});
		onTitleChange?.();
		dialog.toast("Saved to Flashcards", "success");
	}, [chat?.title, dialog, onTitleChange]);

	// Derive answered state from transcript so recycling/tab switches NEVER wipe QuestionCard state!
	const answeredIds = useMemo(() => {
		const set = new Set<string>();
		const list = chat?.messages ?? [];
		for (let i = 0; i < list.length; i++) {
			const m = list[i]!;
			if (m.questionJson && i < list.length - 1) {
				if (list.slice(i + 1).some((later) => later.role === "user")) {
					set.add(m.id);
				}
			}
		}
		return set;
	}, [chat?.messages]);

	const renderItem = useCallback(
		({ item }: { item: SyncMessage }) => (
			<MessageRow
				item={item}
				alreadyAnswered={answeredIds.has(item.id)}
				sending={sending}
				onSubmitAnswer={(summary, thinking, conf) => void sendTurn(summary, thinking, conf)}
				onMakeFlashcard={(m) => void handleMakeFlashcard(m)}
			/>
		),
		[answeredIds, sending, sendTurn, handleMakeFlashcard],
	);

	return (
		<KeyboardAvoidingView
			style={[
				styles.root,
				{
					backgroundColor: theme.background,
					paddingBottom: Platform.OS === "android" ? keyboardHeight : 0,
				},
			]}
			behavior={Platform.OS === "ios" ? "padding" : undefined}
		>
			<FlatList
				ref={listRef}
				data={chat?.messages ?? []}
				keyExtractor={(m) => m.id}
				renderItem={renderItem}
				contentContainerStyle={styles.list}
				onScroll={handleScroll}
				scrollEventThrottle={64}
				keyboardShouldPersistTaps="handled"
				ListFooterComponent={
					sending ? (
						<View style={styles.assistantBlock}>
							{streamingText ? (
								<MarkdownText content={streamingText} />
							) : (
								<Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: "italic" }}>Thinking…</Text>
							)}
						</View>
					) : lastError ? (
						<View style={[styles.errorCard, { backgroundColor: theme.surface, borderColor: theme.error }]}>
							<Text style={{ color: theme.error, fontSize: 12, lineHeight: 17 }}>{lastError.message}</Text>
							<View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
								<Pressable
									onPress={() => {
										const t = lastError.retryText;
										setLastError(null);
										void sendTurn(t);
									}}
									style={[styles.errorBtn, { backgroundColor: theme.primaryBg }]}
								>
									<RotateCcw color={theme.primaryFg} size={12} />
									<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "600" }}>Retry</Text>
								</Pressable>
								{onOpenSettings && (
									<Pressable
										onPress={onOpenSettings}
										style={[styles.errorBtn, { borderWidth: 1, borderColor: theme.border, backgroundColor: theme.background }]}
									>
										<Settings2 color={theme.text} size={12} />
										<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>Fix Model / Key</Text>
									</Pressable>
								)}
							</View>
						</View>
					) : undefined
				}
				ListEmptyComponent={
					<Text style={[styles.empty, { color: theme.textMuted }]}>
						Ask what you want to understand. Everything is saved locally on your phone.
					</Text>
				}
			/>

			{showScrollDown && (
				<Pressable
					onPress={() => {
						isNearBottomRef.current = true;
						setShowScrollDown(false);
						listRef.current?.scrollToEnd({ animated: true });
					}}
					style={[
						styles.scrollDownBtn,
						{
							bottom: 108 + (Platform.OS === "android" ? keyboardHeight : 0),
							backgroundColor: theme.surface,
							borderColor: theme.border,
						},
					]}
					accessibilityLabel="Scroll to latest message"
				>
					<ArrowDown color={theme.text} size={16} />
				</Pressable>
			)}

			<View style={styles.composerOuter}>
				<View style={[styles.composerCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
					{image && (
						<View style={styles.thumbRow}>
							<Image source={{ uri: image.uri }} style={styles.thumb} />
							<Pressable onPress={() => setImage(null)} style={[styles.thumbRemove, { backgroundColor: theme.background }]}>
								<X color={theme.text} size={12} />
							</Pressable>
						</View>
					)}
					<TextInput
						value={input}
						onChangeText={setInput}
						placeholder={image ? "Ask about this photo…" : "Message…"}
						placeholderTextColor={theme.textMuted}
						multiline
						style={[styles.input, { color: theme.text }]}
					/>
					<View style={styles.composerBar}>
						<View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
							<Pressable onPress={openAttachMenu} style={styles.attachBtn} hitSlop={8}>
								<ImagePlus color={theme.textMuted} size={18} />
							</Pressable>
							{onOpenSettings && modelLabel ? (
								<Pressable
									onPress={onOpenSettings}
									style={[styles.modelChip, { borderColor: theme.hairline, backgroundColor: theme.background }]}
									hitSlop={4}
								>
									<Text style={{ color: theme.textMuted, fontSize: 10, fontWeight: "600" }} numberOfLines={1}>
										{modelLabel}
									</Text>
								</Pressable>
							) : null}
						</View>
						{sending ? (
							<Pressable onPress={handleStop} style={[styles.sendBtn, { backgroundColor: theme.error }]}>
								<Square color="#ffffff" size={12} fill="#ffffff" />
							</Pressable>
						) : (
							<Pressable
								onPress={() => {
									const text = input.trim();
									if (!text && !image) return;
									setInput("");
									void sendTurn(text);
								}}
								disabled={!input.trim() && !image}
								style={[
									styles.sendBtn,
									{ backgroundColor: input.trim() || image ? theme.primaryBg : theme.hairline },
								]}
							>
								<ArrowUp color={input.trim() || image ? theme.primaryFg : theme.textMuted} size={16} />
							</Pressable>
						)}
					</View>
				</View>
			</View>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	list: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, gap: 18 },
	empty: { textAlign: "center", marginTop: 64, paddingHorizontal: 28, fontSize: 14, lineHeight: 21 },
	userBubble: { alignSelf: "flex-end", maxWidth: "85%", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
	userText: { fontSize: 15, lineHeight: 21 },
	userThinking: { fontSize: 12, fontStyle: "italic" },
	assistantBlock: { alignSelf: "stretch", paddingVertical: 2 },
	actionBar: { flexDirection: "row", marginTop: 8, gap: 8 },
	actionBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
	actionText: { fontSize: 11, fontWeight: "500" },
	qCard: { marginTop: 14, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
	qLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.2 },
	qText: { fontSize: 15, fontWeight: "600", lineHeight: 22 },
	qOption: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 10 },
	qOptionText: { fontSize: 14 },
	confWrap: { gap: 6, marginTop: 4 },
	confLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	confRow: { flexDirection: "row", gap: 6 },
	confStop: { flex: 1, borderWidth: 1, borderRadius: 7, paddingVertical: 6, alignItems: "center" },
	thinkingInput: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, minHeight: 54, fontSize: 13 },
	submitBtn: { borderRadius: 9, paddingVertical: 10, alignItems: "center", marginTop: 2 },
	qExplainBox: { borderTopWidth: 1, paddingTop: 10, marginTop: 4, gap: 4 },
	qExplainLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.2 },
	composerOuter: { paddingHorizontal: 12, paddingBottom: 12, paddingTop: 4 },
	composerCard: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
	thumbRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
	thumb: { width: 52, height: 52, borderRadius: 8 },
	thumbRemove: { position: "absolute", left: 38, top: -4, width: 20, height: 20, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	input: { minHeight: 38, maxHeight: 110, fontSize: 15, lineHeight: 21, paddingVertical: 2 },
	composerBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
	modelChip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 180 },
	errorCard: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 4 },
	errorBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 6 },
	scrollDownBtn: { position: "absolute", right: 16, bottom: 104, width: 34, height: 34, borderRadius: 99, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	attachBtn: { padding: 6 },
	sendBtn: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});
