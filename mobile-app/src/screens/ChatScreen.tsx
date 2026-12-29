import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ActivityIndicator,
	FlatList,
	Image,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	ScrollView,
	Share,
	StyleSheet,
	Text,
	TextInput,
	View,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import {
	ArrowDown,
	ArrowUp,
	BookmarkPlus,
	ChevronDown,
	ChevronRight,
	Copy,
	FileText,
	ImagePlus,
	Layers,
	Mic,
	MoreVertical,
	PanelLeftOpen,
	Plus,
	RefreshCw,
	RotateCcw,
	Settings2,
	Square,
	SquarePen,
	X,
} from "lucide-react-native";
import {
	addMessage,
	createChat,
	deleteChat,
	getChatWithMessages,
	logCalibration,
	makeId,
	renameChat,
	saveFlashcard,
	togglePinChat,
	upsertGraphNode,
} from "../db/store";
import { callAiProvider, estimateChatCost, getActiveModelLabel, getModelSpecs } from "../ai/providers";
import { buildToolContext } from "../ai/tools";
import { transcribeAudioFile } from "../lib/voice";
import { scheduleCloudSync } from "../lib/convex-auth";
import { DEFAULT_AGENT_CONFIG, DEFAULT_PROVIDER_CONFIG, loadProviderConfig, saveProviderConfig } from "../lib/secure-config";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { MarkdownText } from "../components/MarkdownText";
import { ChatModelDrawer } from "../components/ChatModelDrawer";
import { PlanGraphBlock } from "../components/PlanGraphBlock";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PlanBlockData, ProviderConfig, StructuredQuestion, SyncChat, SyncMessage, ThinkingLevel } from "../types";

const CONFIDENCE_STOPS = [0, 25, 50, 75, 100] as const;

const QuestionCard = React.memo(function QuestionCard({
	q,
	alreadyAnswered,
	onSubmitAnswer,
	onQuickSaveCard,
	onAttachInQuestion,
	attachedImageUri,
	onClearAttachedImage,
	disabled,
}: {
	q: StructuredQuestion;
	alreadyAnswered: boolean;
	onSubmitAnswer: (summary: string, thinking?: string, confidence?: number) => void;
	onQuickSaveCard: (front: string, back: string) => void;
	onAttachInQuestion?: () => void;
	attachedImageUri?: string | null;
	onClearAttachedImage?: () => void;
	disabled: boolean;
}) {
	const { theme } = useTheme();
	const [picked, setPicked] = useState<number | null>(null);
	const [dontKnow, setDontKnow] = useState(false);
	const [confidence, setConfidence] = useState<number>(50);
	const [thinking, setThinking] = useState("");
	const [localSubmitted, setLocalSubmitted] = useState(false);
	const [savedCard, setSavedCard] = useState(false);
	const submitted = alreadyAnswered || localSubmitted;

	const canSubmit = !disabled && !submitted && (dontKnow || picked !== null || Boolean(attachedImageUri) || (!q.options?.length && thinking.trim().length > 0));

	const handleSubmit = () => {
		if (!canSubmit) return;
		setLocalSubmitted(true);
		const chosen = dontKnow
			? "I don't know"
			: picked !== null && q.options?.[picked]
				? q.options[picked]!
				: thinking.trim();
		if (q.correctIndex !== undefined) {
			const isCorrect = !dontKnow && picked === q.correctIndex;
			void logCalibration(dontKnow ? 0 : confidence, isCorrect);
		}
		const text = dontKnow ? "I don't know." : `Answer: ${chosen}`;
		onSubmitAnswer(text, thinking.trim() || undefined, dontKnow ? undefined : confidence);
	};

	return (
		<View style={[styles.qCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
			<Text style={[styles.qLabel, { color: theme.textMuted }]}>
				{q.type.toUpperCase()}{submitted ? " · ANSWERED" : ""}
			</Text>
			<MarkdownText content={q.question} inlineOnly textStyle={styles.qText} />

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
						<MarkdownText content={opt} inlineOnly textStyle={styles.qOptionText} />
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
					{attachedImageUri && (
						<View style={styles.thumbRow}>
							<Image source={{ uri: attachedImageUri }} style={styles.thumb} />
							{onClearAttachedImage && (
								<Pressable onPress={onClearAttachedImage} style={[styles.thumbRemove, { backgroundColor: theme.background }]}>
									<X color={theme.text} size={12} />
								</Pressable>
							)}
						</View>
					)}
					<TextInput
						value={thinking}
						onChangeText={setThinking}
						placeholder={q.options?.length ? "Your thinking (why this answer?)…" : "Type your answer & reasoning…"}
						placeholderTextColor={theme.textMuted}
						multiline
						style={[styles.thinkingInput, { backgroundColor: theme.background, borderColor: theme.hairline, color: theme.text }]}
					/>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
						{onAttachInQuestion && (
							<Pressable
								onPress={onAttachInQuestion}
								style={[styles.qAttachBtn, { borderColor: theme.hairline, backgroundColor: theme.background }]}
								hitSlop={6}
							>
								<ImagePlus color={theme.textMuted} size={16} />
							</Pressable>
						)}
						<Pressable
							disabled={!canSubmit}
							onPress={handleSubmit}
							style={[styles.submitBtn, { flex: 1, backgroundColor: canSubmit ? theme.primaryBg : theme.hairline }]}
						>
							<Text style={{ color: canSubmit ? theme.primaryFg : theme.textMuted, fontSize: 13, fontWeight: "600" }}>
								Submit answer
							</Text>
						</Pressable>
					</View>
				</>
			)}

			{submitted && q.explanation ? (
				<View style={[styles.qExplainBox, { borderTopColor: theme.hairline }]}>
					<Text style={[styles.qExplainLabel, { color: theme.textMuted }]}>WHY</Text>
					<MarkdownText content={q.explanation} />
					<Pressable
						disabled={savedCard}
						onPress={() => {
							setSavedCard(true);
							onQuickSaveCard(q.question, q.explanation || "");
						}}
						style={[styles.quickCardBtn, { borderColor: savedCard ? theme.success : theme.hairline }]}
					>
						<BookmarkPlus color={savedCard ? theme.success : theme.textMuted} size={13} />
						<Text style={{ fontSize: 11, fontWeight: "600", color: savedCard ? theme.success : theme.textMuted }}>
							{savedCard ? "Saved to Flashcards" : "Save as card"}
						</Text>
					</Pressable>
				</View>
			) : null}
		</View>
	);
});

const MessageRow = React.memo(function MessageRow({
	item,
	isLastAssistant,
	alreadyAnswered,
	sending,
	onSubmitAnswer,
	onMakeFlashcard,
	onQuickSaveCard,
	onCopyText,
	onRegenerate,
}: {
	item: SyncMessage;
	isLastAssistant: boolean;
	alreadyAnswered: boolean;
	sending: boolean;
	onSubmitAnswer: (summary: string, thinking?: string, confidence?: number) => void;
	onMakeFlashcard: (item: SyncMessage) => void;
	onQuickSaveCard: (front: string, back: string) => void;
	onCopyText: (text: string) => void;
	onRegenerate: () => void;
}) {
	const { theme } = useTheme();
	const [showThinking, setShowThinking] = useState(false);
	const parsedQ = useMemo<StructuredQuestion | null>(() => {
		if (!item.questionJson) return null;
		try {
			return JSON.parse(item.questionJson) as StructuredQuestion;
		} catch {
			return null;
		}
	}, [item.questionJson]);

	const parsedPlan = useMemo<PlanBlockData | null>(() => {
		if (!item.planJson) return null;
		try {
			return JSON.parse(item.planJson) as PlanBlockData;
		} catch {
			return null;
		}
	}, [item.planJson]);

	if (item.role === "user") {
		return (
			<View style={[styles.userBubble, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<MarkdownText content={item.text} />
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
			{item.thinking ? (
				<Pressable
					onPress={() => {
						haptic.select();
						setShowThinking((v) => !v);
					}}
					style={[styles.thinkingBox, { borderColor: theme.hairline, backgroundColor: theme.surface }]}
				>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
						{showThinking ? <ChevronDown color={theme.textMuted} size={13} /> : <ChevronRight color={theme.textMuted} size={13} />}
						<Text style={{ fontSize: 11, fontWeight: "600", color: theme.textMuted }}>
							{showThinking ? "Hide thinking" : "Show thinking"}
						</Text>
					</View>
					{showThinking ? (
						<Text selectable style={{ fontSize: 12, lineHeight: 18, color: theme.textMuted, marginTop: 6, fontStyle: "italic" }}>
							{item.thinking}
						</Text>
					) : null}
				</Pressable>
			) : null}
			{parsedPlan && <PlanGraphBlock plan={parsedPlan} />}
			<MarkdownText content={item.text} />
			{/* Active unanswered question sits in the Question Dock above composer; once answered, it moves cleanly in transcript */}
			{parsedQ && alreadyAnswered && (
				<QuestionCard
					q={parsedQ}
					alreadyAnswered={alreadyAnswered}
					disabled={sending}
					onSubmitAnswer={onSubmitAnswer}
					onQuickSaveCard={onQuickSaveCard}
				/>
			)}
			<View style={styles.actionBar}>
				<Pressable onPress={() => onCopyText(item.text)} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
					<Copy color={theme.textMuted} size={12} />
					<Text style={[styles.actionText, { color: theme.textMuted }]}>Copy</Text>
				</Pressable>
				<Pressable onPress={() => onMakeFlashcard(item)} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
					<Layers color={theme.textMuted} size={12} />
					<Text style={[styles.actionText, { color: theme.textMuted }]}>Make Flashcard</Text>
				</Pressable>
				{isLastAssistant && !sending && (
					<Pressable onPress={onRegenerate} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
						<RefreshCw color={theme.textMuted} size={12} />
						<Text style={[styles.actionText, { color: theme.textMuted }]}>Regenerate</Text>
					</Pressable>
				)}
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
	onOpenDrawer,
	onOpenGraph,
	onNewChat,
	onDeleted,
}: {
	chatId: string | null;
	draftKind?: "teach" | "practice";
	onCreated?: (newChatId: string) => void;
	onTitleChange?: () => void;
	onOpenSettings?: () => void;
	onOpenDrawer?: () => void;
	onOpenGraph?: () => void;
	onNewChat?: () => void;
	onDeleted?: () => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [chat, setChat] = useState<(SyncChat & { pinned?: boolean }) | null>(null);
	const [input, setInput] = useState("");
	const [sending, setSending] = useState(false);
	const [streamingText, setStreamingText] = useState("");
	const [image, setImage] = useState<{ uri: string; base64: string; mime: string } | null>(null);
	const [pdf, setPdf] = useState<{ name: string; base64: string } | null>(null);
	const [isRecording, setIsRecording] = useState(false);
	const [transcribing, setTranscribing] = useState(false);
	const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
	const [providerCfg, setProviderCfg] = useState<ProviderConfig>(DEFAULT_PROVIDER_CONFIG);
	const [modelLabel, setModelLabel] = useState("");
	const [modelDrawerOpen, setModelDrawerOpen] = useState(false);
	const [usageOpen, setUsageOpen] = useState(false);
	const [planMapOpen, setPlanMapOpen] = useState(false);
	const [lastError, setLastError] = useState<{ message: string; retryText: string } | null>(null);
	const [showScrollDown, setShowScrollDown] = useState(false);

	const listRef = useRef<FlatList<SyncMessage> | null>(null);
	const isNearBottomRef = useRef(true);
	const abortSignalRef = useRef<{ aborted: boolean; onAbort?: () => void } | null>(null);

	useEffect(() => {
		void loadProviderConfig().then((cfg) => {
			setProviderCfg(cfg);
			setModelLabel(getActiveModelLabel(cfg));
		});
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
		const distFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
		const near = distFromBottom <= 60;
		isNearBottomRef.current = near;
		setShowScrollDown(!near);
	}, []);

	// Scroll down softly when streaming finishes or chat opens
	useEffect(() => {
		if (streamingText && isNearBottomRef.current) {
			listRef.current?.scrollToEnd({ animated: false });
		}
	}, [streamingText]);

	// Only auto-scroll when the user hasn't manually scrolled up
	useEffect(() => {
		if (streamingText && isNearBottomRef.current) {
			listRef.current?.scrollToEnd({ animated: false });
		}
	}, [streamingText]);

	const toggleDictation = useCallback(async () => {
		if (transcribing) return;
		if (isRecording) {
			haptic.tap();
			setIsRecording(false);
			setTranscribing(true);
			try {
				await audioRecorder.stop();
				const uri = audioRecorder.uri;
				if (!uri) {
					dialog.toast("No recording captured", "error");
					return;
				}
				const cfg = await loadProviderConfig();
				const res = await transcribeAudioFile(uri, cfg);
				if (res.ok && res.text) {
					setInput((prev) => (prev.trim() ? `${prev.trim()} ${res.text}` : res.text!));
					haptic.success();
					dialog.toast(`Transcribed (${res.provider})`, "success");
				} else {
					dialog.toast(res.error || "Could not transcribe audio", "error");
				}
			} catch (err) {
				dialog.toast(err instanceof Error ? err.message : "Dictation failed", "error");
			} finally {
				setTranscribing(false);
			}
			return;
		}
		try {
			const perm = await AudioModule.requestRecordingPermissionsAsync();
			if (!perm.granted) {
				dialog.toast("Allow microphone access in Android settings", "error");
				return;
			}
			haptic.medium();
			await audioRecorder.prepareToRecordAsync();
			audioRecorder.record();
			setIsRecording(true);
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not start recording", "error");
		}
	}, [isRecording, transcribing, audioRecorder, dialog]);

	const openAttachMenu = useCallback(() => {
		dialog.actionSheet({
			title: "Attach file or photo",
			actions: [
				{
					label: "Upload PDF (Gemini / Claude)",
					onPress: async () => {
						try {
							const res = await DocumentPicker.getDocumentAsync({
								type: "application/pdf",
								copyToCacheDirectory: true,
							});
							const asset = res.assets?.[0];
							if (res.canceled || !asset) return;
							let b64 = "";
							try {
								b64 = await FileSystemLegacy.readAsStringAsync(asset.uri, {
									encoding: FileSystemLegacy.EncodingType.Base64,
								});
							} catch {
								const blob = await (await fetch(asset.uri)).blob();
								b64 = await new Promise<string>((resolve, reject) => {
									const reader = new FileReader();
									reader.onloadend = () => {
										const dataUrl = typeof reader.result === "string" ? reader.result : "";
										const comma = dataUrl.indexOf(",");
										resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
									};
									reader.onerror = () => reject(new Error("Could not read PDF bytes"));
									reader.readAsDataURL(blob);
								});
							}
							if (!b64) throw new Error("Empty PDF file");
							setPdf({ name: asset.name || "document.pdf", base64: b64 });
							dialog.toast(`Attached ${asset.name || "PDF"}`, "success");
						} catch (err) {
							dialog.toast(err instanceof Error ? err.message : "Could not read PDF", "error");
						}
					},
				},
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
					label: "Upload Screenshot / Photo",
					onPress: async () => {
						const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
						if (!perm.granted) {
							dialog.toast("Allow photo library access in Android settings", "error");
							return;
						}
						const res = await ImagePicker.launchImageLibraryAsync({
							mediaTypes: ["images"],
							quality: 0.85,
							base64: true,
						});
						const asset = res.assets?.[0];
						if (!res.canceled && asset?.base64) {
							setImage({ uri: asset.uri, base64: asset.base64, mime: asset.mimeType || "image/png" });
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
		const attachedPdf = pdf;
		setImage(null);
		setPdf(null);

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
				text: textToSend || (attachedPdf ? `[PDF: ${attachedPdf.name}]` : "[Attached image]"),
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
				: textToSend || (attachedPdf ? `Summarize and help me understand ${attachedPdf.name}.` : "Help me understand this image.");

			const { context: toolContext, trace } = await buildToolContext(cfg, promptWithReasoning, active.id);
			if (trace.usedWeb > 0) {
				dialog.toast(`Used ${trace.usedWeb} web search results`, "info");
			}

			const reply = await callAiProvider(cfg, {
				kind: active.kind,
				history: active.messages,
				userText: promptWithReasoning,
				imageBase64: attached?.base64,
				imageMime: attached?.mime,
				pdfBase64: attachedPdf?.base64,
				pdfName: attachedPdf?.name,
				toolContext,
				onToken: (partial) => setStreamingText(partial),
				signal,
			});

			const aiMsg = await addMessage(active.id, {
				role: "assistant",
				text: reply.text,
				thinking: reply.thinking,
				questionJson: reply.question ? JSON.stringify(reply.question) : undefined,
				planJson: reply.plan ? JSON.stringify(reply.plan) : undefined,
			});
			haptic.success();
			setChat((prev) => (prev ? { ...prev, messages: [...prev.messages, aiMsg] } : prev));

			if (reply.extractedNodes.length > 0) {
				for (const cand of reply.extractedNodes) {
					await upsertGraphNode({ name: cand.name, statement: cand.statement, sessionId: active.id });
				}
				onTitleChange?.();
				dialog.toast(`+${reply.extractedNodes.length} added to Knowledge Graph`, "success");
			}
			scheduleCloudSync();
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
	}, [chat, sending, image, pdf, onCreated, onTitleChange, dialog]);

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

	const handleQuickSaveCard = useCallback(async (front: string, back: string) => {
		const now = new Date().toISOString();
		await saveFlashcard({
			id: makeId("fc"),
			deck: chat?.title || "General",
			front: front.trim(),
			back: back.trim().slice(0, 600),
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

	const handleSelectModel = async (model: string) => {
		const next: ProviderConfig = {
			...providerCfg,
			agent: { ...(providerCfg.agent ?? DEFAULT_AGENT_CONFIG), strongModel: model },
		};
		setProviderCfg(next);
		setModelLabel(model);
		await saveProviderConfig(next);
		dialog.toast(`Model: ${model}`, "success");
	};

	const handleSelectThinking = async (level: ThinkingLevel) => {
		const next: ProviderConfig = {
			...providerCfg,
			agent: { ...(providerCfg.agent ?? DEFAULT_AGENT_CONFIG), strongThinking: level },
		};
		setProviderCfg(next);
		await saveProviderConfig(next);
		dialog.toast(`Thinking: ${level}`, "success");
	};

	const handleExportMarkdown = async () => {
		if (!chat || chat.messages.length === 0) {
			dialog.toast("Nothing to export yet");
			return;
		}
		const lines: string[] = [
			`# ${chat.title}`,
			`> Exported from LearnHarness (${chat.kind}) · ${new Date().toISOString()}`,
			"",
		];
		for (const m of chat.messages) {
			lines.push(`## ${m.role === "user" ? "You" : "Tutor"}`);
			if (m.thinking) {
				lines.push("", `<details><summary>Thinking${typeof m.confidence === "number" ? ` (${m.confidence}%)` : ""}</summary>`, "", m.thinking, "", "</details>", "");
			}
			lines.push(m.text);
			if (m.questionJson) {
				try {
					const q = JSON.parse(m.questionJson) as StructuredQuestion;
					lines.push("", `**Question (${q.type}):** ${q.question}`);
					if (q.options?.length) lines.push(...q.options.map((o, i) => `- ${q.correctIndex === i ? "**[Correct]** " : ""}${o}`));
					if (q.explanation) lines.push("", `**Why:** ${q.explanation}`);
				} catch { /* ignore */ }
			}
			lines.push("", "---", "");
		}
		await Share.share({ message: lines.join("\n"), title: `${chat.title}.md` }).catch(() => {});
	};

	const openMoreMenu = () => {
		dialog.actionSheet({
			title: chat?.title ?? "Chat options",
			actions: [
				{ label: "View Learning Plan", onPress: () => setPlanMapOpen(true) },
				{ label: "Usage & stats", onPress: () => setUsageOpen(true) },
				{ label: "Extract chat as Markdown", onPress: () => void handleExportMarkdown() },
				...(chat && chat.id !== "__draft__"
					? [
							{
								label: chat.pinned ? "Unpin chat" : "Pin chat",
								onPress: async () => {
									const next = !chat.pinned;
									await togglePinChat(chat.id, next);
									setChat({ ...chat, pinned: next });
									onTitleChange?.();
									dialog.toast(next ? "Chat pinned" : "Chat unpinned");
								},
							},
						]
					: []),
				...(onOpenGraph ? [{ label: "Open Knowledge Graph", onPress: onOpenGraph }] : []),
				...(chat && chat.id !== "__draft__"
					? [
							{
								label: "Delete chat",
								destructive: true,
								onPress: async () => {
									const ok = await dialog.confirm({
										title: "Delete chat?",
										message: `“${chat.title}” will be removed.`,
										confirmLabel: "Delete",
										destructive: true,
									});
									if (ok) {
										await deleteChat(chat.id);
										onTitleChange?.();
										onDeleted?.();
									}
								},
							},
						]
					: []),
			],
		});
	};

	const handleCopyText = useCallback(async (text: string) => {
		haptic.tap();
		await Share.share({ message: text }).catch(() => {});
	}, []);

	const handleRegenerate = useCallback(() => {
		if (!chat || sending) return;
		const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
		if (!lastUser) return;
		haptic.tap();
		void sendTurn(lastUser.text, lastUser.thinking, lastUser.confidence);
	}, [chat, sending, sendTurn]);

	const lastAssistantId = useMemo(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			if (list[i]!.role === "assistant") return list[i]!.id;
		}
		return null;
	}, [chat?.messages]);

	// Desktop QuestionDock behavior: latest unanswered question sits docked above the composer;
	// as soon as answered, it moves cleanly into the main chat transcript.
	const dockedQuestion = useMemo<{ msg: SyncMessage; q: StructuredQuestion } | null>(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			const m = list[i]!;
			if (m.questionJson && !answeredIds.has(m.id)) {
				try {
					const q = JSON.parse(m.questionJson) as StructuredQuestion;
					if (q && typeof q.question === "string") return { msg: m, q };
				} catch { /* ignore */ }
			}
		}
		return null;
	}, [chat?.messages, answeredIds]);

	const latestPlan = useMemo<PlanBlockData | null>(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			const pj = list[i]!.planJson;
			if (pj) {
				try {
					const parsed = JSON.parse(pj) as PlanBlockData;
					if (parsed?.steps?.length) return parsed;
				} catch { /* ignore */ }
			}
		}
		return null;
	}, [chat?.messages]);

	const renderItem = useCallback(
		({ item }: { item: SyncMessage }) => (
			<MessageRow
				item={item}
				isLastAssistant={item.id === lastAssistantId}
				alreadyAnswered={answeredIds.has(item.id)}
				sending={sending}
				onSubmitAnswer={(summary, thinking, conf) => void sendTurn(summary, thinking, conf)}
				onMakeFlashcard={(m) => void handleMakeFlashcard(m)}
				onQuickSaveCard={(f, b) => void handleQuickSaveCard(f, b)}
				onCopyText={(t) => void handleCopyText(t)}
				onRegenerate={handleRegenerate}
			/>
		),
		[lastAssistantId, answeredIds, sending, sendTurn, handleMakeFlashcard, handleQuickSaveCard, handleCopyText, handleRegenerate],
	);

	const chatChars = useMemo(
		() => (chat?.messages ?? []).reduce((sum, m) => sum + (m.text?.length ?? 0) + (m.thinking?.length ?? 0), 0),
		[chat?.messages],
	);
	const activeThinking = providerCfg.agent?.strongThinking ?? "medium";
	const thinkingShort = activeThinking.charAt(0).toUpperCase() + activeThinking.slice(1);

	return (
		<KeyboardAvoidingView
			style={[styles.root, { backgroundColor: theme.background }]}
			behavior="padding"
			keyboardVerticalOffset={Platform.OS === "ios" ? 44 : 24}
		>
			{/* Gemini-style clean top header: [=] [Model Thinking ⌄]   [New] [⋮] */}
			<View style={[styles.chatHeader, { backgroundColor: theme.background }]}>
				<Pressable onPress={onOpenDrawer} style={styles.hdrIcon} hitSlop={8} accessibilityLabel="Sessions">
					<PanelLeftOpen color={theme.text} size={20} />
				</Pressable>
				<Pressable
					onPress={() => setModelDrawerOpen(true)}
					style={styles.modelDropdown}
					hitSlop={6}
				>
					<Text style={[styles.modelDropdownMain, { color: theme.text }]} numberOfLines={1}>
						{modelLabel || "Model"}
					</Text>
					<Text style={[styles.modelDropdownThink, { color: theme.textMuted }]}>
						{thinkingShort}
					</Text>
					<ChevronDown color={theme.textMuted} size={15} />
				</Pressable>
				<View style={styles.hdrRight}>
					<Pressable onPress={onNewChat} style={styles.hdrIcon} hitSlop={8} accessibilityLabel="New chat">
						<SquarePen color={theme.text} size={19} />
					</Pressable>
					<Pressable onPress={openMoreMenu} style={styles.hdrIcon} hitSlop={8} accessibilityLabel="More options">
						<MoreVertical color={theme.text} size={19} />
					</Pressable>
				</View>
			</View>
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
						haptic.tap();
						isNearBottomRef.current = true;
						setShowScrollDown(false);
						listRef.current?.scrollToOffset({ offset: 999999, animated: true });
						setTimeout(() => {
							listRef.current?.scrollToEnd({ animated: true });
						}, 120);
					}}
					style={[
						styles.scrollDownBtn,
						{
							bottom: 104,
							backgroundColor: theme.surface,
							borderColor: theme.border,
						},
					]}
					accessibilityLabel="Scroll to latest message"
				>
					<ArrowDown color={theme.text} size={16} />
				</Pressable>
			)}

			{/* Docked Active Question (moves into main chat transcript as soon as submitted!) */}
			{dockedQuestion && !sending && (
				<ScrollView style={styles.questionDock} contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 4 }} keyboardShouldPersistTaps="handled">
					<QuestionCard
						key={dockedQuestion.msg.id}
						q={dockedQuestion.q}
						alreadyAnswered={false}
						disabled={sending}
						attachedImageUri={image?.uri}
						onClearAttachedImage={() => setImage(null)}
						onAttachInQuestion={openAttachMenu}
						onSubmitAnswer={(summary, thinking, conf) => void sendTurn(summary, thinking, conf)}
						onQuickSaveCard={(f, b) => void handleQuickSaveCard(f, b)}
					/>
				</ScrollView>
			)}

			{/* Gemini-style clean pill composer */}
			<View style={styles.composerOuter}>
				{image && (
					<View style={styles.thumbRow}>
						<Image source={{ uri: image.uri }} style={styles.thumb} />
						<Pressable onPress={() => setImage(null)} style={[styles.thumbRemove, { backgroundColor: theme.background }]}>
							<X color={theme.text} size={12} />
						</Pressable>
					</View>
				)}
				{pdf && (
					<View style={[styles.pdfChip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<FileText color={theme.textMuted} size={14} />
						<Text style={{ color: theme.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
							{pdf.name}
						</Text>
						<Pressable onPress={() => setPdf(null)} hitSlop={8}>
							<X color={theme.textMuted} size={14} />
						</Pressable>
					</View>
				)}
				<View style={[styles.composerPill, { backgroundColor: theme.surface, borderColor: isRecording ? theme.error : theme.hairline }]}>
					<Pressable onPress={openAttachMenu} style={styles.pillPlusBtn} hitSlop={8} accessibilityLabel="Attach">
						<Plus color={theme.textMuted} size={22} />
					</Pressable>
					<TextInput
						value={input}
						onChangeText={setInput}
						placeholder={isRecording ? "Listening… tap mic to stop" : transcribing ? "Transcribing…" : pdf ? "Ask about this PDF…" : image ? "Ask about this photo…" : "Ask LearnHarness…"}
						placeholderTextColor={isRecording ? theme.error : theme.textMuted}
						multiline
						style={[styles.pillInput, { color: theme.text }]}
					/>
					<Pressable
						onPress={() => void toggleDictation()}
						style={[styles.pillMicBtn, isRecording && { backgroundColor: theme.error }]}
						hitSlop={6}
						accessibilityLabel={isRecording ? "Stop recording" : "Voice dictation"}
					>
						{transcribing ? (
							<ActivityIndicator color={theme.textMuted} size="small" />
						) : (
							<Mic color={isRecording ? "#ffffff" : theme.textMuted} size={19} />
						)}
					</Pressable>
					{sending ? (
						<Pressable onPress={handleStop} style={[styles.pillSendBtn, { backgroundColor: theme.error }]}>
							<Square color="#ffffff" size={12} fill="#ffffff" />
						</Pressable>
					) : (
						<Pressable
							onPress={() => {
								const text = input.trim();
								if (!text && !image && !pdf) return;
								setInput("");
								void sendTurn(text);
							}}
							disabled={!input.trim() && !image && !pdf}
							style={[
								styles.pillSendBtn,
								{ backgroundColor: input.trim() || image || pdf ? theme.primaryBg : theme.surfaceAlt },
							]}
						>
							<ArrowUp color={input.trim() || image || pdf ? theme.primaryFg : theme.textMuted} size={18} />
						</Pressable>
					)}
				</View>
			</View>

			<ChatModelDrawer
				visible={modelDrawerOpen}
				config={providerCfg}
				onClose={() => setModelDrawerOpen(false)}
				onSelectModel={(m) => void handleSelectModel(m)}
				onSelectThinking={(lvl) => void handleSelectThinking(lvl)}
				onOpenProviders={() => onOpenSettings?.()}
			/>

			{/* Main Learning Plan Map Modal (opened from ⋮ menu) */}
			<Modal visible={planMapOpen} animationType="fade" onRequestClose={() => setPlanMapOpen(false)}>
				<SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top", "bottom"]}>
					<View style={[styles.chatHeader, { borderBottomWidth: 1, borderBottomColor: theme.hairline, paddingHorizontal: 14 }]}>
						<Text style={{ flex: 1, color: theme.text, fontSize: 17, fontWeight: "600" }} numberOfLines={1}>
							{latestPlan?.title || "Learning Plan"}
						</Text>
						<Pressable onPress={() => setPlanMapOpen(false)} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>
					<ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
						{latestPlan ? (
							<>
								<PlanGraphBlock plan={latestPlan} />
								<View style={{ marginTop: 14, gap: 8 }}>
									{latestPlan.steps.map((s, idx) => (
										<View
											key={s.id}
											style={{
												flexDirection: "row",
												alignItems: "center",
												gap: 10,
												borderWidth: 1,
												borderColor: theme.hairline,
												backgroundColor: theme.surface,
												borderRadius: 10,
												paddingHorizontal: 12,
												paddingVertical: 10,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: "700", color: s.status === "done" ? theme.success : s.status === "current" ? theme.accent : theme.textMuted }}>
												{`${idx + 1}. ${(s.status ?? "pending").toUpperCase()}`}
											</Text>
											<Text style={{ flex: 1, color: theme.text, fontSize: 14 }}>{s.label}</Text>
										</View>
									))}
								</View>
							</>
						) : (
							<Text style={{ color: theme.textMuted, fontSize: 14, textAlign: "center", marginTop: 48, lineHeight: 21 }}>
								No study plan map in this session yet. Ask the tutor to build a roadmap or study plan for your topic!
							</Text>
						)}
					</ScrollView>
				</SafeAreaView>
			</Modal>

			<Modal visible={usageOpen} transparent animationType="fade" onRequestClose={() => setUsageOpen(false)}>
				<Pressable style={styles.usageBackdrop} onPress={() => setUsageOpen(false)}>
					<Pressable style={[styles.usageCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
						{(() => {
							const msgs = chat?.messages ?? [];
							const inChars = msgs.filter((m) => m.role === "user").reduce((s, m) => s + (m.text?.length ?? 0), 0);
							const outChars = msgs.filter((m) => m.role === "assistant").reduce((s, m) => s + (m.text?.length ?? 0) + (m.thinking?.length ?? 0), 0);
							const inTok = Math.round(inChars / 4);
							const outTok = Math.round(outChars / 4);
							const totalTok = inTok + outTok;
							const specs = getModelSpecs(modelLabel || "gemini-2.5-flash");
							const pct = Math.min(100, (totalTok / specs.contextWindow) * 100);
							const cost = estimateChatCost(modelLabel || "gemini-2.5-flash", inTok, outTok);
							return (
								<>
									<View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
										<Text style={{ color: theme.text, fontSize: 16, fontWeight: "600" }}>Usage & Context</Text>
										<Pressable onPress={() => setUsageOpen(false)} hitSlop={8}><X color={theme.textMuted} size={18} /></Pressable>
									</View>
									<View style={{ gap: 6 }}>
										<View style={styles.usageRow}>
											<Text style={{ color: theme.textMuted, fontSize: 12 }}>Context window</Text>
											<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>
												{`${totalTok.toLocaleString()} / ${Math.round(specs.contextWindow / 1000)}k (${pct.toFixed(1)}%)`}
											</Text>
										</View>
										<View style={[styles.barTrack, { backgroundColor: theme.background }]}>
											<View style={[styles.barFill, { width: `${Math.max(2, pct)}%`, backgroundColor: pct > 80 ? theme.warning : theme.primaryBg }]} />
										</View>
									</View>
									<View style={styles.usageRow}>
										<Text style={{ color: theme.textMuted, fontSize: 13 }}>Input / Output tokens</Text>
										<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>
											{`${inTok.toLocaleString()} / ${outTok.toLocaleString()}`}
										</Text>
									</View>
									<View style={styles.usageRow}>
										<Text style={{ color: theme.textMuted, fontSize: 13 }}>Estimated cost</Text>
										<Text style={{ color: theme.success, fontSize: 14, fontWeight: "700" }}>
											{cost < 0.0001 ? "<$0.0001" : `$${cost.toFixed(4)}`}
										</Text>
									</View>
									<View style={styles.usageRow}>
										<Text style={{ color: theme.textMuted, fontSize: 13 }}>Messages</Text>
										<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{msgs.length}</Text>
									</View>
									<View style={styles.usageRow}>
										<Text style={{ color: theme.textMuted, fontSize: 13 }}>Model · Thinking</Text>
										<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{`${modelLabel} · ${thinkingShort}`}</Text>
									</View>
								</>
							);
						})()}
					</Pressable>
				</Pressable>
			</Modal>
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
	qAttachBtn: { width: 38, height: 38, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	questionDock: { maxHeight: "46%" },
	composerOuter: { paddingHorizontal: 14, paddingBottom: 12, paddingTop: 6, gap: 6 },
	pdfChip: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
	composerPill: { flexDirection: "row", alignItems: "center", borderRadius: 28, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 6, gap: 6 },
	pillPlusBtn: { width: 36, height: 36, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	pillInput: { flex: 1, minHeight: 36, maxHeight: 110, fontSize: 15, lineHeight: 20, paddingVertical: 6 },
	pillSendBtn: { width: 36, height: 36, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	chatHeader: { height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 6 },
	hdrIcon: { width: 36, height: 36, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	hdrRight: { flexDirection: "row", alignItems: "center" },
	modelDropdown: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: 4 },
	modelDropdownMain: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
	modelDropdownThink: { fontSize: 14, fontWeight: "400" },
	quickCardBtn: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 5, marginTop: 6 },
	usageBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 24 },
	usageCard: { borderRadius: 16, borderWidth: 1, padding: 18, gap: 12 },
	usageRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
	thumbRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
	thumb: { width: 52, height: 52, borderRadius: 8 },
	thumbRemove: { position: "absolute", left: 38, top: -4, width: 20, height: 20, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	input: { minHeight: 38, maxHeight: 110, fontSize: 15, lineHeight: 21, paddingVertical: 2 },
	composerBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
	modelChip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 180 },
	errorCard: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 4 },
	errorBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 6 },
	scrollDownBtn: { position: "absolute", alignSelf: "center", bottom: 86, width: 38, height: 38, borderRadius: 99, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	thinkingBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8 },
	pillMicBtn: { width: 34, height: 34, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	barTrack: { height: 6, borderRadius: 99, overflow: "hidden" },
	barFill: { height: "100%", borderRadius: 99 },
	attachBtn: { padding: 6 },
	sendBtn: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});
