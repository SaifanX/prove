import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ActivityIndicator,
	AppState,
	FlatList,
	Image,
	Keyboard,
	KeyboardAvoidingView,
	LayoutAnimation,
	Modal,
	PanResponder,
	Platform,
	Pressable,
	ScrollView,
	Share,
	StyleSheet,
	Text,
	TextInput,
	UIManager,
	View,
	type LayoutChangeEvent,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
} from "react-native";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
	UIManager.setLayoutAnimationEnabledExperimental(true);
}
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import {
	ArrowDown,
	ArrowUp,
	BookmarkPlus,
	Check,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	Copy,
	CornerDownRight,
	FileText,
	ImagePlus,
	Layers,
	MessageSquareQuote,
	Mic,
	MoreVertical,
	PanelLeftOpen,
	Plus,
	RefreshCw,
	RotateCcw,
	Search,
	Settings2,
	Shield,
	Sparkles,
	Square,
	SquarePen,
	Waypoints,
	Wrench,
	X,
} from "lucide-react-native";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import {
	createChat,
	deleteChat,
	getChatDraft,
	getChatWithMessages,
	getQuestionDraft,
	listGraphNodes,
	listSideThreads,
	logCalibration,
	makeId,
	renameChat,
	saveFlashcard,
	saveMessageAnswer,
	setChatDraft,
	setMeta,
	setQuestionDraft,
	togglePinChat,
	upsertNote,
} from "../db/store";
import {
	beginTrackedSession,
	endTrackedSession,
	subscribeLiveSession,
	type LiveSessionSnapshot,
} from "../lib/session-tracker";
import {
	engageFocusLock,
	isShieldCurrentlyLocked,
	loadFocusShieldConfig,
	releaseFocusLock,
	syncNativeInterceptsToSqlite,
} from "../native/focusShield";
import {
	estimateChatCost,
	getActiveModelLabel,
	getModelSpecs,
	sanitizeMessageForDisplay,
} from "../ai/providers";
import {
	ComposerPrimitive,
	ThreadPrimitive,
	useAui,
	useAuiState,
} from "@assistant-ui/react-native";
import {
	abortChatRun,
	clearChatRunError,
	dismissStoppedRun,
	getChatRunState,
	startChatRun,
	subscribeChatRun,
	type ChatRunState,
} from "../ai/generationManager";
import {
	MobileAgentStatus,
	MobileErrorState,
	MobileStoppedRun,
	MobileToolTimeline,
} from "../components/AssistantElements";
import { useProveMobileBridge } from "../runtime/useProveMobileRuntime";
import {
	matchMobileSlashCommands,
	type MobileSlashCommand,
} from "../ai/skills";
import { transcribeAudioFile } from "../lib/voice";
import { scheduleCloudSync } from "../lib/convex-auth";
import { DEFAULT_AGENT_CONFIG, DEFAULT_PROVIDER_CONFIG, loadProviderConfig, saveProviderConfig } from "../lib/secure-config";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { MarkdownText } from "../components/MarkdownText";
import { ChatModelDrawer } from "../components/ChatModelDrawer";
import { PlanGraphBlock } from "../components/PlanGraphBlock";
import { SideChatModal } from "../components/SideChatModal";
import { FocusActionCard } from "../chat/FocusActionCard";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AgentStepItem, FocusActionBlock, PlanBlockData, ProviderConfig, QuestionOptionItem, SideThread, StructuredQuestion, SyncChat, SyncGraphNode, SyncMessage, ThinkingLevel } from "../types";

const CONFIDENCE_STOPS = [0, 30, 50, 70, 90, 100] as const;
const CONFIDENCE_COLORS = ["#ef4444", "#f97316", "#eab308", "#84cc16", "#22c55e", "#10b981"] as const;
const OPTION_LETTERS = "ABCDEFGHIJ";

function nearestConfidenceStop(pct: number): number {
	const clamped = Math.max(0, Math.min(100, pct));
	let best: number = CONFIDENCE_STOPS[0];
	let bestDist = Math.abs(best - clamped);
	for (let i = 1; i < CONFIDENCE_STOPS.length; i++) {
		const stop = CONFIDENCE_STOPS[i]!;
		const d = Math.abs(stop - clamped);
		if (d < bestDist) {
			best = stop;
			bestDist = d;
		}
	}
	return best;
}

function confidenceColorFor(value: number): string {
	const nearest = nearestConfidenceStop(value);
	const idx = CONFIDENCE_STOPS.indexOf(nearest as (typeof CONFIDENCE_STOPS)[number]);
	return CONFIDENCE_COLORS[idx >= 0 ? idx : 2]!;
}

function ConfidenceSlider({
	value,
	disabled,
	onChange,
}: {
	value: number;
	disabled?: boolean;
	onChange: (next: number) => void;
}) {
	const { theme } = useTheme();
	const trackWidthRef = useRef(0);
	const trackXRef = useRef(0);
	const trackViewRef = useRef<React.ComponentRef<typeof View> | null>(null);
	const lastStopRef = useRef(value);
	lastStopRef.current = value;
	const disabledRef = useRef(Boolean(disabled));
	disabledRef.current = Boolean(disabled);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;

	const updateFromPageX = useCallback((pageX: number) => {
		if (disabledRef.current) return;
		const w = trackWidthRef.current;
		if (w <= 0) return;
		const ratio = Math.max(0, Math.min(1, (pageX - trackXRef.current) / w));
		const next = nearestConfidenceStop(ratio * 100);
		if (next !== lastStopRef.current) {
			lastStopRef.current = next;
			haptic.select();
			onChangeRef.current(next);
		}
	}, []);

	const measureTrack = useCallback((cb?: () => void) => {
		trackViewRef.current?.measureInWindow((x: number, _y: number, w: number) => {
			if (w > 0) {
				trackXRef.current = x;
				trackWidthRef.current = w;
			}
			cb?.();
		});
	}, []);

	const panResponder = useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => !disabledRef.current,
			onMoveShouldSetPanResponder: () => !disabledRef.current,
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: (evt) => {
				const px = evt.nativeEvent.pageX;
				measureTrack(() => updateFromPageX(px));
				updateFromPageX(px);
			},
			onPanResponderMove: (evt) => {
				updateFromPageX(evt.nativeEvent.pageX);
			},
		}),
	).current;

	const color = confidenceColorFor(value);
	const fillPct = disabled ? 0 : value;

	return (
		<View style={[styles.confWrap, disabled && { opacity: 0.45 }]}>
			<View style={styles.confTopRow}>
				<Text style={[styles.confLabel, { color: theme.textMuted }]}>CONFIDENCE</Text>
				<Text style={[styles.confValue, { color: disabled ? theme.textMuted : color }]}>
					{disabled ? "—" : `${value}%`}
				</Text>
			</View>
			<View
				ref={trackViewRef}
				onLayout={(e) => {
					trackWidthRef.current = e.nativeEvent.layout.width;
					measureTrack();
				}}
				style={styles.sliderTouchArea}
				{...panResponder.panHandlers}
			>
				<View style={[styles.sliderTrack, { backgroundColor: theme.background, borderColor: theme.border }]}>
					<View style={[styles.sliderFill, { width: `${fillPct}%`, backgroundColor: color }]} />
					{[30, 50, 70, 90].map((tick) => (
						<View
							key={tick}
							pointerEvents="none"
							style={[styles.sliderTick, { left: `${tick}%`, backgroundColor: `${theme.textMuted}55` }]}
						/>
					))}
				</View>
				{!disabled && (
					<View
						pointerEvents="none"
						style={[
							styles.sliderThumb,
							{
								left: `${value}%`,
								backgroundColor: color,
								borderColor: theme.surface,
							},
						]}
					/>
				)}
			</View>
			<View style={styles.sliderStopsRow}>
				{CONFIDENCE_STOPS.map((stop) => {
					const active = !disabled && value === stop;
					return (
						<Pressable
							key={stop}
							disabled={disabled}
							onPress={() => {
								haptic.select();
								onChange(stop);
							}}
							hitSlop={6}
							style={styles.sliderStopHit}
						>
							<Text
								style={{
									fontSize: 10,
									fontWeight: active ? "700" : "500",
									color: active ? color : theme.textMuted,
								}}
							>
								{`${stop}%`}
							</Text>
						</Pressable>
					);
				})}
			</View>
		</View>
	);
}

function ConfidenceReadout({ value }: { value: number }) {
	const { theme } = useTheme();
	const color = confidenceColorFor(value);
	return (
		<View style={styles.confReadoutRow}>
			<Text style={[styles.confLabel, { color: theme.textMuted }]}>CONFIDENCE</Text>
			<View style={[styles.sliderTrack, { flex: 1, backgroundColor: theme.background, borderColor: theme.hairline }]}>
				<View style={[styles.sliderFill, { width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: color }]} />
			</View>
			<Text style={[styles.confValue, { color }]}>{`${value}%`}</Text>
		</View>
	);
}

interface PersistedAnswerState {
	pickedIndices?: number[];
	dontKnow?: boolean;
	customText?: string;
	thinking?: string;
	confidence?: number;
	dismissed?: boolean;
}

function parseSavedAnswer(raw?: string): PersistedAnswerState | null {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as PersistedAnswerState;
	} catch {
		return null;
	}
}

function normalizeQuestionOptions(opts?: StructuredQuestion["options"]): QuestionOptionItem[] {
	if (!Array.isArray(opts)) return [];
	const out: QuestionOptionItem[] = [];
	for (const o of opts) {
		if (typeof o === "string") {
			const clean = o.trim();
			if (clean) out.push({ label: clean, value: clean });
		} else if (o && typeof o === "object") {
			const label = typeof o.label === "string" ? o.label.trim() : "";
			if (label) {
				out.push({
					label,
					value: typeof o.value === "string" && o.value.trim() ? o.value.trim() : label,
					description: typeof o.description === "string" ? o.description.trim() : undefined,
				});
			}
		}
	}
	return out;
}

function resolveCorrectIndices(q: StructuredQuestion, options: QuestionOptionItem[]): number[] {
	const out = new Set<number>();
	if (Array.isArray(q.correctIndices)) {
		for (const i of q.correctIndices) {
			if (Number.isInteger(i) && i >= 0 && i < options.length) out.add(i);
		}
	}
	if (typeof q.correctIndex === "number" && Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < options.length) {
		out.add(q.correctIndex);
	}
	if (out.size === 0 && q.correctAnswer !== undefined && options.length > 0) {
		const targets = Array.isArray(q.correctAnswer)
			? q.correctAnswer.map((x) => String(x).trim())
			: [String(q.correctAnswer).trim()];
		for (const t of targets) {
			const idx = options.findIndex((o) => o.value === t || o.label.toLowerCase() === t.toLowerCase());
			if (idx >= 0) out.add(idx);
		}
	}
	return [...out].sort((a, b) => a - b);
}

const QuestionCard = React.memo(function QuestionCard({
	messageId,
	q,
	alreadyAnswered,
	savedAnswerRaw,
	onSubmitAnswer,
	onDismissQuestion,
	onQuickSaveCard,
	onAttachInQuestion,
	attachedImageUri,
	onClearAttachedImage,
	disabled,
}: {
	messageId: string;
	q: StructuredQuestion;
	alreadyAnswered: boolean;
	savedAnswerRaw?: string;
	onSubmitAnswer: (messageId: string, summary: string, answerStateJson: string, thinking?: string, confidence?: number) => void;
	onDismissQuestion?: (messageId: string) => void;
	onQuickSaveCard: (front: string, back: string) => void;
	onAttachInQuestion?: () => void;
	attachedImageUri?: string | null;
	onClearAttachedImage?: () => void;
	disabled: boolean;
}) {
	const { theme } = useTheme();
	const saved = useMemo(() => parseSavedAnswer(savedAnswerRaw), [savedAnswerRaw]);
	const options = useMemo(() => normalizeQuestionOptions(q.options), [q.options]);
	const correctIndices = useMemo(() => resolveCorrectIndices(q, options), [q, options]);
	const correctSet = useMemo(() => new Set(correctIndices), [correctIndices]);

	const isUngraded = q.type === "ask" || q.type === "no_answer";
	const isMulti = !isUngraded ? Boolean(q.multiSelect || correctIndices.length > 1) : Boolean(q.multiSelect);
	const isExplainOnly = q.type === "explain" || (options.length === 0 && !q.allowCustom);
	const showCustomRow = !isExplainOnly && (isUngraded || Boolean(q.allowCustom));

	const [pickedIndices, setPickedIndices] = useState<number[]>(() => saved?.pickedIndices ?? []);
	const [dontKnow, setDontKnow] = useState<boolean>(() => Boolean(saved?.dontKnow));
	const [customPicked, setCustomPicked] = useState<boolean>(() => Boolean(saved?.customText));
	const [customText, setCustomText] = useState<string>(() => saved?.customText ?? "");
	const [confidence, setConfidence] = useState<number>(() => saved?.confidence ?? 50);
	const [thinking, setThinking] = useState<string>(() => saved?.thinking ?? "");
	const [localSubmitted, setLocalSubmitted] = useState(false);
	const [savedCard, setSavedCard] = useState(false);

	const dismissed = Boolean(saved?.dismissed);
	const submitted = alreadyAnswered || localSubmitted || dismissed;
	const qDraftHydratedRef = useRef(false);
	const qDraftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const qDraftLatestRef = useRef<string | null>(null);

	useEffect(() => {
		if (!saved || localSubmitted) return;
		if (Array.isArray(saved.pickedIndices)) setPickedIndices(saved.pickedIndices);
		if (typeof saved.dontKnow === "boolean") setDontKnow(saved.dontKnow);
		if (saved.customText) {
			setCustomPicked(true);
			setCustomText(saved.customText);
		}
		if (typeof saved.confidence === "number") setConfidence(saved.confidence);
		if (saved.thinking) setThinking(saved.thinking);
	}, [saved, localSubmitted]);

	// Restore any debounced mid-answer draft if this question is still open
	useEffect(() => {
		qDraftHydratedRef.current = false;
		if (submitted || saved) {
			qDraftHydratedRef.current = true;
			return;
		}
		let cancelled = false;
		void getQuestionDraft(messageId).then((raw) => {
			if (cancelled) return;
			qDraftHydratedRef.current = true;
			if (!raw) return;
			try {
				const d = JSON.parse(raw) as PersistedAnswerState & { customPicked?: boolean };
				if (Array.isArray(d.pickedIndices)) setPickedIndices(d.pickedIndices);
				if (typeof d.dontKnow === "boolean") setDontKnow(d.dontKnow);
				if (typeof d.customPicked === "boolean") setCustomPicked(d.customPicked);
				if (typeof d.customText === "string") setCustomText(d.customText);
				if (typeof d.confidence === "number") setConfidence(d.confidence);
				if (typeof d.thinking === "string") setThinking(d.thinking);
			} catch { /* ignore malformed draft */ }
		});
		return () => {
			cancelled = true;
		};
	}, [messageId, submitted, saved]);

	// Debounced save of in-progress QuestionCard choices, confidence & thinking
	useEffect(() => {
		if (!qDraftHydratedRef.current || submitted) return;
		const hasDraft =
			pickedIndices.length > 0 ||
			dontKnow ||
			customPicked ||
			customText.length > 0 ||
			thinking.length > 0 ||
			confidence !== 50;
		const nextJson = hasDraft
			? JSON.stringify({
					pickedIndices,
					dontKnow,
					customPicked,
					customText,
					thinking,
					confidence,
				})
			: null;
		qDraftLatestRef.current = nextJson;
		if (qDraftTimerRef.current) clearTimeout(qDraftTimerRef.current);
		qDraftTimerRef.current = setTimeout(() => {
			qDraftTimerRef.current = null;
			void setQuestionDraft(messageId, nextJson);
		}, 300);
	}, [messageId, submitted, pickedIndices, dontKnow, customPicked, customText, thinking, confidence]);

	useEffect(() => {
		return () => {
			if (qDraftTimerRef.current) {
				clearTimeout(qDraftTimerRef.current);
				qDraftTimerRef.current = null;
				if (!submitted) {
					void setQuestionDraft(messageId, qDraftLatestRef.current);
				}
			}
		};
	}, [messageId, submitted]);

	const toggleOption = (idx: number) => {
		haptic.select();
		setDontKnow(false);
		if (isMulti) {
			setPickedIndices((prev) =>
				prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx].sort((a, b) => a - b),
			);
		} else {
			setCustomPicked(false);
			setPickedIndices([idx]);
		}
	};

	const canSubmit =
		!disabled &&
		!submitted &&
		(dontKnow ||
			pickedIndices.length > 0 ||
			(customPicked && customText.trim().length > 0) ||
			Boolean(attachedImageUri) ||
			(options.length === 0 && thinking.trim().length > 0));

	const handleSubmit = () => {
		if (!canSubmit) return;
		haptic.tap();
		if (qDraftTimerRef.current) {
			clearTimeout(qDraftTimerRef.current);
			qDraftTimerRef.current = null;
		}
		qDraftLatestRef.current = null;
		void setQuestionDraft(messageId, null);
		setLocalSubmitted(true);

		const selectedLabels = pickedIndices
			.map((idx) => options[idx]?.label)
			.filter((x): x is string => Boolean(x));
		if (customPicked && customText.trim()) {
			selectedLabels.push(customText.trim());
		}

		const chosenSummary = dontKnow
			? "I don't know"
			: selectedLabels.length > 0
				? selectedLabels.join(", ")
				: thinking.trim();

		if (!isUngraded && correctIndices.length > 0) {
			const isCorrect =
				!dontKnow &&
				pickedIndices.length === correctSet.size &&
				pickedIndices.every((idx) => correctSet.has(idx));
			void logCalibration(dontKnow ? 0 : confidence, isCorrect);
		}

		const statePayload: PersistedAnswerState = {
			pickedIndices,
			dontKnow,
			...(customPicked && customText.trim() ? { customText: customText.trim() } : {}),
			...(thinking.trim() ? { thinking: thinking.trim() } : {}),
			...(!isUngraded && !dontKnow ? { confidence } : {}),
		};
		const messageText = dontKnow ? "I don't know." : `Answer: ${chosenSummary}`;
		onSubmitAnswer(
			messageId,
			messageText,
			JSON.stringify(statePayload),
			thinking.trim() || undefined,
			!isUngraded && !dontKnow ? confidence : undefined,
		);
	};

	const badgeText = (() => {
		const head =
			q.type === "predict"
				? "PREDICTION"
				: q.type === "check"
					? "CHECK"
					: q.type === "explain"
						? "EXPLAIN"
						: isUngraded
							? "QUESTION"
							: "QUIZ";
		const tags = [head];
		if (isMulti && options.length > 0) tags.push("SELECT ALL THAT APPLY");
		else if (isUngraded) tags.push("OPEN");
		if (dismissed) tags.push("DISMISSED");
		else if (submitted) tags.push("ANSWERED");
		return tags.join(" · ");
	})();

	return (
		<View style={[styles.qCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
			<View style={styles.qHeaderRow}>
				<Text style={[styles.qLabel, { color: theme.textMuted, flex: 1 }]}>{badgeText}</Text>
				{!submitted && onDismissQuestion && (
					<Pressable
						onPress={() => {
							haptic.tap();
							onDismissQuestion(messageId);
						}}
						hitSlop={8}
						style={[styles.qDismissBtn, { borderColor: theme.hairline, backgroundColor: theme.background }]}
					>
						<X color={theme.textMuted} size={12} />
						<Text style={{ fontSize: 11, fontWeight: "600", color: theme.textMuted }}>Dismiss</Text>
					</Pressable>
				)}
			</View>

			<MarkdownText content={q.question} inlineOnly textStyle={styles.qText} />
			{q.details ? (
				<Text style={{ fontSize: 12, lineHeight: 17, color: theme.textMuted }}>{q.details}</Text>
			) : null}

			{options.map((opt, idx) => {
				const selected = !dontKnow && pickedIndices.includes(idx);
				const isCorrect = correctSet.has(idx);
				const showVerdict = submitted && !dismissed && !isUngraded && correctIndices.length > 0;
				const activeHighlight = theme.id === "default" ? theme.text : theme.accent;
				const borderColor = showVerdict && isCorrect
					? theme.success
					: showVerdict && selected && !isCorrect
						? theme.error
						: selected
							? activeHighlight
							: theme.hairline;
				const bgColor = showVerdict && isCorrect && selected
					? `${theme.success}20`
					: showVerdict && selected && !isCorrect
						? `${theme.error}1a`
						: selected
							? `${theme.primaryBg}24`
							: theme.background;
				const letter = !isMulti ? (OPTION_LETTERS[idx] ?? String(idx + 1)) : undefined;
				return (
					<Pressable
						key={idx}
						disabled={submitted}
						onPress={() => toggleOption(idx)}
						style={({ pressed }) => [
							styles.qOption,
							{
								borderColor,
								borderWidth: selected || (showVerdict && isCorrect) ? 1.5 : 1,
								backgroundColor: bgColor,
								opacity: pressed && !submitted ? 0.84 : 1,
								transform: [{ scale: pressed && !submitted ? 0.99 : 1 }],
							},
						]}
					>
						<View style={styles.qOptionRow}>
							<View
								style={[
									styles.qMark,
									isMulti ? styles.qMarkSquare : styles.qMarkRound,
									{
										borderColor: selected ? theme.primaryBg : theme.border,
										backgroundColor: selected ? theme.primaryBg : "transparent",
									},
								]}
							>
								{isMulti ? (
									selected ? <Check color={theme.primaryFg} size={12} /> : null
								) : (
									<Text style={{ fontSize: 10, fontWeight: "700", color: selected ? theme.primaryFg : theme.textMuted }}>
										{letter}
									</Text>
								)}
							</View>
							<View style={{ flex: 1 }}>
								<MarkdownText
									content={opt.label}
									inlineOnly
									textStyle={selected ? { fontSize: 14, fontWeight: "600", color: theme.text } : styles.qOptionText}
								/>
								{opt.description ? (
									<Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>{opt.description}</Text>
								) : null}
							</View>
							{selected && !showVerdict && (
								<View style={[styles.selectedBadge, { backgroundColor: theme.primaryBg }]}>
									<Check color={theme.primaryFg} size={11} />
								</View>
							)}
							{showVerdict && (isCorrect || selected) && (
								<View
									style={[
										styles.selectedBadge,
										{ backgroundColor: isCorrect ? theme.success : theme.error },
									]}
								>
									{isCorrect ? <Check color="#ffffff" size={11} /> : <X color="#ffffff" size={11} />}
								</View>
							)}
						</View>
					</Pressable>
				);
			})}

			{!submitted && showCustomRow && (
				<Pressable
					onPress={() => {
						haptic.select();
						setDontKnow(false);
						setCustomPicked((v) => !v);
						if (!isMulti) setPickedIndices([]);
					}}
					style={[
						styles.qOption,
						{
							borderStyle: customPicked ? "solid" : "dashed",
							borderWidth: customPicked ? 1.5 : 1,
							borderColor: customPicked ? (theme.id === "default" ? theme.text : theme.accent) : theme.hairline,
							backgroundColor: customPicked ? `${theme.primaryBg}24` : "transparent",
						},
					]}
				>
					<View style={styles.qOptionRow}>
						<View
							style={[
								styles.qMark,
								isMulti ? styles.qMarkSquare : styles.qMarkRound,
								{
									borderColor: customPicked ? theme.primaryBg : theme.border,
									backgroundColor: customPicked ? theme.primaryBg : "transparent",
								},
							]}
						>
							{customPicked ? <Check color={theme.primaryFg} size={11} /> : null}
						</View>
						<TextInput
							value={customText}
							onChangeText={(t) => {
								setCustomText(t);
								if (t.trim()) {
									setDontKnow(false);
									setCustomPicked(true);
									if (!isMulti) setPickedIndices([]);
								}
							}}
							placeholder="Type your own answer…"
							placeholderTextColor={theme.textMuted}
							style={{ flex: 1, fontSize: 14, color: theme.text, paddingVertical: 0 }}
						/>
						{customPicked && (
							<View style={[styles.selectedBadge, { backgroundColor: theme.primaryBg }]}>
								<Check color={theme.primaryFg} size={11} />
							</View>
						)}
					</View>
				</Pressable>
			)}

			{!submitted && !isUngraded && (
				<Pressable
					onPress={() => {
						haptic.select();
						setDontKnow((v) => !v);
						setPickedIndices([]);
						setCustomPicked(false);
					}}
					style={[
						styles.qOption,
						{
							borderStyle: dontKnow ? "solid" : "dashed",
							borderWidth: dontKnow ? 1.5 : 1,
							borderColor: dontKnow ? (theme.id === "default" ? theme.text : theme.accent) : theme.hairline,
							backgroundColor: dontKnow ? `${theme.primaryBg}24` : "transparent",
						},
					]}
				>
					<View style={styles.qOptionRow}>
						<View
							style={[
								styles.qMark,
								styles.qMarkRound,
								{
									borderColor: dontKnow ? theme.primaryBg : theme.border,
									backgroundColor: dontKnow ? theme.primaryBg : "transparent",
								},
							]}
						>
							{dontKnow ? <Check color={theme.primaryFg} size={11} /> : null}
						</View>
						<Text style={[styles.qOptionText, { flex: 1, color: dontKnow ? theme.text : theme.textMuted, fontWeight: dontKnow ? "600" : "400" }]}>
							I don&apos;t know
						</Text>
					</View>
				</Pressable>
			)}

			{!submitted && !isUngraded && (
				<ConfidenceSlider
					value={confidence}
					disabled={dontKnow}
					onChange={setConfidence}
				/>
			)}

			{submitted && !dismissed && !isUngraded && !dontKnow && typeof (saved?.confidence ?? confidence) === "number" && (
				<ConfidenceReadout value={saved?.confidence ?? confidence} />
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
						placeholder={
							options.length > 0
								? "Your thinking (why this answer?)…"
								: isUngraded
									? "Share your response…"
									: "Write your answer & reasoning…"
						}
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
	isFindHighlighted,
	sideThreadCount,
	sending,
	onSubmitAnswer,
	onMakeFlashcard,
	onSaveNote,
	onQuickSaveCard,
	onOpenSideChat,
	onCopyText,
	onRegenerate,
	onFocusPlanStep,
	onTriggerFocusAction,
}: {
	item: SyncMessage;
	isLastAssistant: boolean;
	alreadyAnswered: boolean;
	isFindHighlighted: boolean;
	sideThreadCount: number;
	sending: boolean;
	onSubmitAnswer: (messageId: string, summary: string, answerStateJson: string, thinking?: string, confidence?: number) => void;
	onMakeFlashcard: (item: SyncMessage) => void;
	onSaveNote?: (item: SyncMessage) => void;
	onQuickSaveCard: (front: string, back: string) => void;
	onOpenSideChat: (item: SyncMessage) => void;
	onCopyText: (text: string) => void;
	onRegenerate: () => void;
	onFocusPlanStep?: (label: string, index: number) => void;
	onTriggerFocusAction?: (action: FocusActionBlock) => void;
}) {
	const { theme } = useTheme();
	const [showThinking, setShowThinking] = useState(false);
	const [copied, setCopied] = useState(false);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => () => {
		if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
	}, []);

	const sanitized = useMemo(() => sanitizeMessageForDisplay(item), [item]);

	const parsedQ = useMemo<StructuredQuestion | null>(() => {
		if (item.questionJson) {
			try {
				return JSON.parse(item.questionJson) as StructuredQuestion;
			} catch { /* fall back */ }
		}
		return sanitized.question ?? null;
	}, [item.questionJson, sanitized.question]);

	const parsedPlan = useMemo<PlanBlockData | null>(() => {
		if (item.planJson) {
			try {
				return JSON.parse(item.planJson) as PlanBlockData;
			} catch { /* fall back */ }
		}
		return sanitized.plan ?? null;
	}, [item.planJson, sanitized.plan]);

	const parsedFocus = useMemo<FocusActionBlock | null>(() => {
		if (item.focusJson) {
			try {
				return JSON.parse(item.focusJson) as FocusActionBlock;
			} catch { /* fall back */ }
		}
		return sanitized.focusAction ?? null;
	}, [item.focusJson, sanitized.focusAction]);

	const displayText = useMemo(() => {
		const raw = (sanitized.text || "").trim();
		if (parsedQ && /^(?:\[?Question\]?)$/i.test(raw)) return "";
		if (parsedPlan && /^(?:\[?(?:Learning\s+)?Plan\]?)$/i.test(raw)) return "";
		return sanitized.text;
	}, [sanitized.text, parsedQ, parsedPlan]);

	const agentSteps = useMemo<AgentStepItem[]>(() => {
		if (!item.agentStepsJson) return [];
		try {
			const arr = JSON.parse(item.agentStepsJson) as unknown;
			return Array.isArray(arr) ? (arr as AgentStepItem[]) : [];
		} catch {
			return [];
		}
	}, [item.agentStepsJson]);

	if (item.role === "user") {
		return (
			<View
				style={[
					styles.userBubble,
					{
						backgroundColor: theme.surface,
						borderColor: isFindHighlighted ? theme.accent : theme.hairline,
					},
				]}
			>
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

	const savedAnswer = parseSavedAnswer(item.answerJson);
	const isAnsweredOrDismissed = alreadyAnswered || Boolean(savedAnswer);
	const hasReasoningOrSteps = Boolean(item.thinking) || agentSteps.length > 0;
	const dropdownLabel = item.thinking && agentSteps.length > 0
		? `Thinking · ${agentSteps.length} step${agentSteps.length === 1 ? "" : "s"}`
		: item.thinking
			? "Agent thinking"
			: `Agent steps (${agentSteps.length})`;

	return (
		<View
			style={[
				styles.assistantBlock,
				isFindHighlighted && { borderLeftWidth: 2, borderLeftColor: theme.accent, paddingLeft: 10 },
			]}
		>
			{hasReasoningOrSteps ? (
				<Pressable
					onPress={() => {
						haptic.select();
						LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
						setShowThinking((v) => !v);
					}}
					style={[styles.thinkingBox, { borderColor: theme.hairline, backgroundColor: theme.surface }]}
				>
					<View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
						<View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
							{showThinking ? <ChevronDown color={theme.textMuted} size={13} /> : <ChevronRight color={theme.textMuted} size={13} />}
							<Text style={{ fontSize: 11, fontWeight: "600", color: theme.textMuted }} numberOfLines={1}>
								{dropdownLabel}
							</Text>
						</View>
						<Text style={{ fontSize: 10, color: theme.textMuted }}>
							{showThinking ? "Hide" : "Expand"}
						</Text>
					</View>
					{showThinking ? (
						<View style={{ marginTop: 8, gap: 6 }}>
							{agentSteps.length > 0 && (
								<View style={{ gap: 4 }}>
									{agentSteps.map((st, sIdx) => (
										<View key={`${st.label}-${sIdx}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
											<View
												style={{
													width: 6,
													height: 6,
													borderRadius: 99,
													backgroundColor:
														st.status === "error"
															? theme.error
															: st.status === "active"
																? theme.accent
																: theme.success,
												}}
											/>
											<Text style={{ fontSize: 11, fontWeight: "600", color: theme.text }}>{st.label}</Text>
											{st.detail ? (
												<Text style={{ fontSize: 11, color: theme.textMuted, flex: 1 }} numberOfLines={1}>
													· {st.detail}
												</Text>
											) : null}
										</View>
									))}
								</View>
							)}
							{item.thinking ? (
								<Text
									selectable
									style={{
										fontSize: 12,
										lineHeight: 18,
										color: theme.textMuted,
										fontStyle: "italic",
										...(agentSteps.length > 0 ? { borderTopWidth: 1, borderTopColor: theme.hairline, paddingTop: 6 } : {}),
									}}
								>
									{item.thinking}
								</Text>
							) : null}
						</View>
					) : null}
				</Pressable>
			) : null}
			{parsedPlan && (
				<PlanGraphBlock
					plan={parsedPlan}
					onFocusStep={
						onFocusPlanStep
							? (step, idx) => onFocusPlanStep(step.label, idx)
							: undefined
					}
				/>
			)}
			{displayText ? <MarkdownText content={displayText} /> : null}
			{parsedFocus && onTriggerFocusAction ? (
				<FocusActionCard
					action={parsedFocus}
					disabled={sending}
					onTrigger={onTriggerFocusAction}
				/>
			) : null}
			{/* Active unanswered question sits in the Question Dock replacing composer; once answered or dismissed, it moves cleanly in transcript */}
			{parsedQ && isAnsweredOrDismissed && (
				<QuestionCard
					messageId={item.id}
					q={parsedQ}
					alreadyAnswered={isAnsweredOrDismissed}
					savedAnswerRaw={item.answerJson}
					disabled={sending}
					onSubmitAnswer={onSubmitAnswer}
					onQuickSaveCard={onQuickSaveCard}
				/>
			)}
			<View style={styles.actionBar}>
				<Pressable
					onPress={() => {
						onCopyText(sanitized.text || item.text);
						setCopied(true);
						if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
						copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
					}}
					style={[styles.actionBtn, { borderColor: copied ? theme.success : theme.hairline }]}
					hitSlop={6}
				>
					{copied ? <Check color={theme.success} size={12} /> : <Copy color={theme.textMuted} size={12} />}
					<Text style={[styles.actionText, { color: copied ? theme.success : theme.textMuted }]}>
						{copied ? "Copied" : "Copy"}
					</Text>
				</Pressable>
				<Pressable
					onPress={() => onOpenSideChat(item)}
					style={[styles.actionBtn, { borderColor: sideThreadCount > 0 ? theme.accent : theme.hairline }]}
					hitSlop={6}
				>
					<MessageSquareQuote color={sideThreadCount > 0 ? theme.accent : theme.textMuted} size={12} />
					<Text style={[styles.actionText, { color: sideThreadCount > 0 ? theme.accent : theme.textMuted }]}>
						{sideThreadCount > 0 ? `Side (${sideThreadCount})` : "Side chat"}
					</Text>
				</Pressable>
				<Pressable onPress={() => onMakeFlashcard(item)} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
					<Layers color={theme.textMuted} size={12} />
					<Text style={[styles.actionText, { color: theme.textMuted }]}>Flashcard</Text>
				</Pressable>
				{onSaveNote ? (
					<Pressable onPress={() => onSaveNote(item)} style={[styles.actionBtn, { borderColor: theme.hairline }]} hitSlop={6}>
						<BookmarkPlus color={theme.textMuted} size={12} />
						<Text style={[styles.actionText, { color: theme.textMuted }]}>Note</Text>
					</Pressable>
				) : null}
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
	const keyboardHeight = useKeyboardHeight();
	const [chat, setChat] = useState<(SyncChat & { pinned?: boolean }) | null>(null);
	const aui = useAui();
	const input = useAuiState((s) => s.composer.text);
	const setInput = useCallback(
		(next: string | ((prev: string) => string)) => {
			const cur = aui.composer.getState().text;
			const resolved = typeof next === "function" ? next(cur) : next;
			aui.composer.setText(resolved);
		},
		[aui],
	);
	const { publishThreadSnapshot, registerHandlers } = useProveMobileBridge();
	const [runState, setRunState] = useState<ChatRunState>(() => getChatRunState(chatId ?? "__draft__"));
	const sending = runState.sending;
	const streamingText = runState.streamingText;
	const streamingThinking = runState.streamingThinking;
	const liveSteps = runState.liveSteps;
	const stoppedRun = runState.stoppedRun ?? null;
	const lastError = runState.lastError;
	const lastToolNote = runState.lastToolNote;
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
	const [checkExpanded, setCheckExpanded] = useState(false);
	const [sideThreads, setSideThreads] = useState<SideThread[]>([]);
	const [sideAnchorMsg, setSideAnchorMsg] = useState<SyncMessage | null>(null);
	const [sessionNodes, setSessionNodes] = useState<SyncGraphNode[]>([]);
	const [findOpen, setFindOpen] = useState(false);
	const [findQuery, setFindQuery] = useState("");
	const [findCursor, setFindCursor] = useState(0);
	const [showScrollDown, setShowScrollDown] = useState(false);
	const [draftResumed, setDraftResumed] = useState(false);
	const [slashDismissedFor, setSlashDismissedFor] = useState<string | null>(null);
	const [liveSession, setLiveSession] = useState<LiveSessionSnapshot | null>(null);
	const [shieldLocked, setShieldLocked] = useState(false);

	useEffect(() => {
		beginTrackedSession(chatId ?? "__draft__");
		const unsub = subscribeLiveSession(setLiveSession);
		void syncNativeInterceptsToSqlite();
		void loadFocusShieldConfig().then((sc) => setShieldLocked(isShieldCurrentlyLocked(sc)));
		return () => {
			unsub();
		};
	}, [chatId]);

	useEffect(() => () => endTrackedSession(), []);

	const listRef = useRef<FlatList<SyncMessage> | null>(null);
	const draftKey = chatId ?? "__draft__";
	const draftKeyRef = useRef(draftKey);
	draftKeyRef.current = draftKey;
	const inputLatestRef = useRef(input);
	inputLatestRef.current = input;
	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const isNearBottomRef = useRef(true);
	const scrollOffsetRef = useRef(0);
	const viewportHeightRef = useRef(0);
	const contentHeightRef = useRef(0);
	const scrollSnapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// Subscribe to app-level generation state so runs started on Home or surviving tab switches stay synced
	const wasSendingRef = useRef(false);
	useEffect(() => {
		const targetId = chatId ?? "__draft__";
		return subscribeChatRun(targetId, (next) => {
			const finished = wasSendingRef.current && !next.sending;
			wasSendingRef.current = next.sending;
			setRunState(next);
			if (finished && chatId) {
				void Promise.all([getChatWithMessages(chatId), listGraphNodes()]).then(([loadedChat, allNodes]) => {
					if (loadedChat) setChat(loadedChat);
					setSessionNodes(allNodes.filter((n) => n.sessionId === chatId));
					onTitleChange?.();
				});
			}
		});
	}, [chatId, onTitleChange]);

	const scrollToBottom = useCallback((animated = true) => {
		isNearBottomRef.current = true;
		setShowScrollDown(false);
		listRef.current?.scrollToEnd({ animated });
		if (scrollSnapTimeoutRef.current) clearTimeout(scrollSnapTimeoutRef.current);
		scrollSnapTimeoutRef.current = setTimeout(() => {
			listRef.current?.scrollToEnd({ animated: false });
		}, 150);
	}, []);

	useEffect(() => {
		return () => {
			if (scrollSnapTimeoutRef.current) clearTimeout(scrollSnapTimeoutRef.current);
		};
	}, []);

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
			setSideThreads([]);
			setSessionNodes([]);
			return;
		}
		isNearBottomRef.current = true;
		setShowScrollDown(false);
		void Promise.all([getChatWithMessages(chatId), listSideThreads(chatId), listGraphNodes()]).then(
			([loadedChat, threads, allNodes]) => {
				setChat(loadedChat);
				setSideThreads(threads);
				setSessionNodes(allNodes.filter((n) => n.sessionId === chatId));
			},
		);
	}, [chatId, draftKind]);

	// Restore any debounced mid-prompt draft when switching into a chat (flush previous first)
	useEffect(() => {
		let cancelled = false;
		const key = draftKey;
		if (draftTimerRef.current) {
			clearTimeout(draftTimerRef.current);
			draftTimerRef.current = null;
		}
		setDraftResumed(false);
		void getChatDraft(key).then((saved) => {
			if (cancelled) return;
			if (saved) {
				setInput(saved);
				setDraftResumed(true);
			} else if (!sending) {
				setInput("");
			}
		});
		return () => {
			cancelled = true;
			if (draftTimerRef.current) {
				clearTimeout(draftTimerRef.current);
				draftTimerRef.current = null;
				void setChatDraft(key, inputLatestRef.current);
			}
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [draftKey]);

	// Flush pending composer draft whenever the app moves to background or component unmounts
	useEffect(() => {
		const sub = AppState.addEventListener("change", (state) => {
			if (state !== "active" && draftTimerRef.current) {
				clearTimeout(draftTimerRef.current);
				draftTimerRef.current = null;
				void setChatDraft(draftKeyRef.current, inputLatestRef.current);
			}
		});
		return () => {
			sub.remove();
			if (draftTimerRef.current) {
				clearTimeout(draftTimerRef.current);
				draftTimerRef.current = null;
				void setChatDraft(draftKeyRef.current, inputLatestRef.current);
			}
		};
	}, []);

	const updateComposerInput = useCallback((next: string) => {
		aui.composer.setText(next);
	}, [aui]);

	useEffect(() => {
		if (!input) setDraftResumed(false);
		const key = draftKeyRef.current;
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
		draftTimerRef.current = setTimeout(() => {
			draftTimerRef.current = null;
			void setChatDraft(key, input);
		}, 300);
	}, [input]);

	const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
		const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
		scrollOffsetRef.current = contentOffset.y;
		viewportHeightRef.current = layoutMeasurement.height;
		contentHeightRef.current = contentSize.height;
		const distFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
		const near = distFromBottom <= 80;
		isNearBottomRef.current = near;
		setShowScrollDown(!near && contentSize.height > layoutMeasurement.height + 40);
	}, []);

	// Keep the chat lifted upward alongside the composer/keyboard when viewport shrinks
	const handleListLayout = useCallback((e: LayoutChangeEvent) => {
		const nextH = e.nativeEvent.layout.height;
		const prevH = viewportHeightRef.current;
		viewportHeightRef.current = nextH;
		if (prevH > 0 && nextH < prevH - 25) {
			const delta = prevH - nextH;
			if (isNearBottomRef.current) {
				requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
			} else {
				const targetOffset = Math.max(0, scrollOffsetRef.current + delta);
				requestAnimationFrame(() =>
					listRef.current?.scrollToOffset({ offset: targetOffset, animated: false }),
				);
			}
		}
	}, []);

	useEffect(() => {
		const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
		const sub = Keyboard.addListener(showEvent, () => {
			if (isNearBottomRef.current) {
				setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
			}
		});
		return () => sub.remove();
	}, []);

	// Auto-scroll smoothly as tokens stream in when near bottom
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
		if (!chat) return;
		abortChatRun(chat.id);
	};

	const sendTurn = useCallback(async (
		textToSend: string,
		thinking?: string,
		confidence?: number,
		opts?: { persistUserMessage?: boolean; replaceAssistantId?: string },
	) => {
		if (!chat || sending) return;
		isNearBottomRef.current = true;
		const attached = image;
		const attachedPdf = pdf;
		setImage(null);
		setPdf(null);

		let active = chat;
		if (active.id === "__draft__") {
			const initialTitle = textToSend
				? textToSend.slice(0, 42).trim()
				: (active.kind === "practice" ? "Practice Session" : "New Lesson");
			active = await createChat(initialTitle, active.kind);
			void setChatDraft("__draft__", "");
			setChat(active);
			onCreated?.(active.id);
			onTitleChange?.();
		}
		void setChatDraft(active.id, "");

		const targetChatId = active.id;
		const result = await startChatRun({
			chatId: targetChatId,
			kind: active.kind,
			userText: textToSend,
			thinking,
			confidence,
			imageBase64: attached?.base64,
			imageMime: attached?.mime,
			pdfBase64: attachedPdf?.base64,
			pdfName: attachedPdf?.name,
			persistUserMessage: opts?.persistUserMessage !== false,
			replaceAssistantId: opts?.replaceAssistantId,
			onUserSaved: (updatedChat) => {
				setChat(updatedChat);
				onTitleChange?.();
			},
			onDataChanged: (added) => {
				if (added.length > 0) {
					setSessionNodes((prev) => [...added, ...prev]);
					dialog.toast(`+${added.length} added to Knowledge Graph`, "success");
				}
				onTitleChange?.();
			},
			onToast: (msg, tone) => dialog.toast(msg, tone),
		});

		if (result.ok) {
			haptic.success();
			const reloaded = await getChatWithMessages(targetChatId);
			if (reloaded) setChat(reloaded);
		}
	}, [chat, sending, image, pdf, onCreated, onTitleChange, dialog]);

	const handleSaveAsNote = useCallback(async (item: SyncMessage) => {
		const cleanText = sanitizeMessageForDisplay(item).text || item.text;
		if (!cleanText.trim()) return;
		const title = await dialog.prompt({
			title: "Save explanation as note",
			initialValue: chat?.title ? `${chat.title} — Note` : "Session Note",
			placeholder: "Note title…",
			confirmLabel: "Save Note",
		});
		if (!title?.trim()) return;
		await upsertNote({
			title: title.trim(),
			content: cleanText,
			linkedChatIds: chat?.id ? [chat.id] : undefined,
		});
		scheduleCloudSync();
		haptic.success();
		dialog.toast("Saved to Knowledge Notes", "success");
	}, [chat?.id, chat?.title, dialog]);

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
			back: (sanitizeMessageForDisplay(item).text || item.text).slice(0, 600),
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
			const hasQuestion = Boolean(m.questionJson || sanitizeMessageForDisplay(m).question);
			if (hasQuestion && i < list.length - 1) {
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
			`> Exported from Prove (${chat.kind}) · ${new Date().toISOString()}`,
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
				{ label: "Search in chat", onPress: () => { setFindOpen(true); setFindCursor(0); } },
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
		try {
			await Clipboard.setStringAsync(text);
			haptic.tap();
			dialog.toast("Copied to clipboard", "success");
		} catch {
			dialog.toast("Could not copy", "error");
		}
	}, [dialog]);

	const handleRegenerate = useCallback(() => {
		if (!chat || sending) return;
		const msgs = chat.messages;
		let lastAssistantIdx = -1;
		for (let i = msgs.length - 1; i >= 0; i--) {
			if (msgs[i]!.role === "assistant") {
				lastAssistantIdx = i;
				break;
			}
		}
		if (lastAssistantIdx === -1) return;
		const lastAssistant = msgs[lastAssistantIdx]!;
		const lastUser = [...msgs.slice(0, lastAssistantIdx)].reverse().find((m) => m.role === "user");
		if (!lastUser) return;
		haptic.tap();
		setChat((prev) =>
			prev
				? { ...prev, messages: prev.messages.filter((m) => m.id !== lastAssistant.id) }
				: prev,
		);
		void sendTurn(lastUser.text, lastUser.thinking, lastUser.confidence, {
			persistUserMessage: false,
			replaceAssistantId: lastAssistant.id,
		});
	}, [chat, sending, sendTurn]);

	const lastAssistantId = useMemo(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			if (list[i]!.role === "assistant") return list[i]!.id;
		}
		return null;
	}, [chat?.messages]);

	const handleSubmitQuestionAnswer = useCallback(
		async (messageId: string, summary: string, answerStateJson: string, thinking?: string, confidence?: number) => {
			if (messageId) {
				await saveMessageAnswer(messageId, answerStateJson).catch(() => {});
				setChat((prev) =>
					prev
						? {
								...prev,
								messages: prev.messages.map((m) => (m.id === messageId ? { ...m, answerJson: answerStateJson } : m)),
							}
						: prev,
				);
			}
			await sendTurn(summary, thinking, confidence);
		},
		[sendTurn],
	);

	const handleDismissQuestion = useCallback(async (messageId: string) => {
		const dismissedJson = JSON.stringify({ dismissed: true });
		void setQuestionDraft(messageId, null);
		await saveMessageAnswer(messageId, dismissedJson).catch(() => {});
		setChat((prev) =>
			prev
				? {
						...prev,
						messages: prev.messages.map((m) => (m.id === messageId ? { ...m, answerJson: dismissedJson } : m)),
					}
				: prev,
		);
		dialog.toast("Question dismissed");
	}, [dialog]);

	// Desktop QuestionDock behavior: latest unanswered/undismissed question replaces the composer;
	// as soon as answered or dismissed, it moves cleanly into the main chat transcript.
	const dockedQuestion = useMemo<{ msg: SyncMessage; q: StructuredQuestion } | null>(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			const m = list[i]!;
			const saved = parseSavedAnswer(m.answerJson);
			if (saved || answeredIds.has(m.id)) continue;
			if (m.questionJson) {
				try {
					const q = JSON.parse(m.questionJson) as StructuredQuestion;
					if (q && typeof q.question === "string") return { msg: m, q };
				} catch { /* fall back */ }
			}
			const fallback = sanitizeMessageForDisplay(m).question;
			if (fallback) return { msg: m, q: fallback };
		}
		return null;
	}, [chat?.messages, answeredIds]);

	useEffect(() => {
		setCheckExpanded(false);
	}, [dockedQuestion?.msg.id]);

	const sideCountByMsg = useMemo(() => {
		const map = new Map<string, number>();
		for (const t of sideThreads) {
			map.set(t.anchorMessageId, (map.get(t.anchorMessageId) ?? 0) + t.messages.length);
		}
		return map;
	}, [sideThreads]);

	const findMatches = useMemo(() => {
		const q = findQuery.trim().toLowerCase();
		if (!q) return [] as number[];
		const list = chat?.messages ?? [];
		const out: number[] = [];
		list.forEach((m, idx) => {
			if ((m.text ?? "").toLowerCase().includes(q) || (m.thinking ?? "").toLowerCase().includes(q)) {
				out.push(idx);
			}
		});
		return out;
	}, [chat?.messages, findQuery]);

	const jumpToMatch = useCallback((nextCursor: number) => {
		if (findMatches.length === 0) return;
		const wrapped = ((nextCursor % findMatches.length) + findMatches.length) % findMatches.length;
		setFindCursor(wrapped);
		const msgIdx = findMatches[wrapped]!;
		isNearBottomRef.current = false;
		setShowScrollDown(true);
		listRef.current?.scrollToIndex({ index: msgIdx, animated: true, viewPosition: 0.25 });
	}, [findMatches]);

	const activeFindMsgId = findOpen && findMatches.length > 0
		? chat?.messages[findMatches[findCursor] ?? -1]?.id ?? null
		: null;

	const latestPlan = useMemo<PlanBlockData | null>(() => {
		const list = chat?.messages ?? [];
		for (let i = list.length - 1; i >= 0; i--) {
			const m = list[i]!;
			const pj = m.planJson;
			if (pj) {
				try {
					const parsed = JSON.parse(pj) as PlanBlockData;
					if (parsed?.steps?.length) return parsed;
				} catch { /* fall back */ }
			}
			const fallback = sanitizeMessageForDisplay(m).plan;
			if (fallback?.steps?.length) return fallback;
		}
		return null;
	}, [chat?.messages]);

	const renderItem = useCallback(
		({ item }: { item: SyncMessage }) => (
			<MessageRow
				item={item}
				isLastAssistant={item.id === lastAssistantId}
				alreadyAnswered={answeredIds.has(item.id)}
				isFindHighlighted={item.id === activeFindMsgId}
				sideThreadCount={sideCountByMsg.get(item.id) ?? 0}
				sending={sending}
				onSubmitAnswer={(msgId, summary, answerStateJson, thinking, conf) =>
					void handleSubmitQuestionAnswer(msgId, summary, answerStateJson, thinking, conf)
				}
				onMakeFlashcard={(m) => void handleMakeFlashcard(m)}
				onSaveNote={(m) => void handleSaveAsNote(m)}
				onQuickSaveCard={(f, b) => void handleQuickSaveCard(f, b)}
				onOpenSideChat={(m) => {
					haptic.select();
					setSideAnchorMsg(m);
				}}
				onCopyText={(t) => void handleCopyText(t)}
				onRegenerate={handleRegenerate}
				onFocusPlanStep={(label, stepIdx) => {
					if (!sending) void sendTurn(`Focus on step ${stepIdx}: ${label}`);
				}}
				onTriggerFocusAction={(action: FocusActionBlock) => {
					void (async () => {
						if (action.action === "suggest_lock") {
							const mins = action.minutes ?? 25;
							await engageFocusLock(mins);
							const sec = mins * 60;
							await setMeta(
								"focus_timer_state",
								JSON.stringify({
									preset: "custom",
									durationSec: sec,
									remainingSec: sec,
									endAtMs: Date.now() + sec * 1000,
									lastCompletedEndAtMs: null,
									notifId: null,
								}),
							);
							setShieldLocked(true);
							dialog.toast(`Focus Shield & ${mins}m timer active`, "success");
						} else if (action.action === "suggest_break") {
							const mins = action.minutes ?? 5;
							await releaseFocusLock();
							const sec = mins * 60;
							await setMeta(
								"focus_timer_state",
								JSON.stringify({
									preset: "break5",
									durationSec: sec,
									remainingSec: sec,
									endAtMs: Date.now() + sec * 1000,
									lastCompletedEndAtMs: null,
									notifId: null,
								}),
							);
							setShieldLocked(false);
							dialog.toast(`${mins}m break timer started`, "info");
						} else if (action.action === "suggest_drill" && !sending) {
							void sendTurn(
								action.topicHint
									? `Practice drill on ${action.topicHint}`
									: "Give me a quick 3-question recall drill on what we just covered.",
							);
						}
					})();
				}}
			/>
		),
		[lastAssistantId, answeredIds, activeFindMsgId, sideCountByMsg, sending, handleSubmitQuestionAnswer, handleMakeFlashcard, handleSaveAsNote, handleQuickSaveCard, handleCopyText, handleRegenerate, sendTurn],
	);

	const chatChars = useMemo(
		() => (chat?.messages ?? []).reduce((sum, m) => sum + (m.text?.length ?? 0) + (m.thinking?.length ?? 0), 0),
		[chat?.messages],
	);
	const latestHandlersRef = useRef({
		sendTurn: null as unknown as (t: string) => Promise<void> | void,
		handleStop: null as unknown as () => void,
		handleRegenerate: null as unknown as () => void,
	});
	latestHandlersRef.current = {
		sendTurn: (t: string) => {
			if (draftTimerRef.current) {
				clearTimeout(draftTimerRef.current);
				draftTimerRef.current = null;
			}
			setDraftResumed(false);
			void setChatDraft(draftKeyRef.current, "");
			return sendTurn(t);
		},
		handleStop,
		handleRegenerate,
	};

	useEffect(() => {
		publishThreadSnapshot({
			chatId: chatId ?? "__draft__",
			messages: chat?.messages ?? [],
			runState,
		});
	}, [chatId, chat?.messages, runState, publishThreadSnapshot]);

	useEffect(() => {
		registerHandlers({
			onNewText: (text) => latestHandlersRef.current.sendTurn(text),
			onCancel: () => latestHandlersRef.current.handleStop(),
			onReloadLast: () => latestHandlersRef.current.handleRegenerate(),
		});
		return () => registerHandlers(null);
	}, [registerHandlers]);

	const activeThinking = providerCfg.agent?.strongThinking ?? "medium";
	const thinkingShort = activeThinking.charAt(0).toUpperCase() + activeThinking.slice(1);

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
			keyboardVerticalOffset={Platform.OS === "ios" ? 44 : 0}
		>
		<ThreadPrimitive.Root style={styles.root}>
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
					{liveSession && (liveSession.elapsedSec >= 60 || shieldLocked) ? (
						<Pressable
							onPress={() => setUsageOpen(true)}
							style={{
								flexDirection: "row",
								alignItems: "center",
								gap: 4,
								borderWidth: 1,
								borderColor: shieldLocked ? theme.accent : theme.hairline,
								backgroundColor: theme.surface,
								borderRadius: 99,
								paddingHorizontal: 8,
								paddingVertical: 3,
							}}
							hitSlop={6}
						>
							{shieldLocked ? <Shield color={theme.accent} size={11} /> : null}
							<Text style={{ color: shieldLocked ? theme.accent : theme.textMuted, fontSize: 10.5, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
								{`${Math.floor(liveSession.elapsedSec / 60)}m`}
							</Text>
						</Pressable>
					) : null}
					<Pressable onPress={onNewChat} style={styles.hdrIcon} hitSlop={8} accessibilityLabel="New chat">
						<SquarePen color={theme.text} size={19} />
					</Pressable>
					<Pressable onPress={openMoreMenu} style={styles.hdrIcon} hitSlop={8} accessibilityLabel="More options">
						<MoreVertical color={theme.text} size={19} />
					</Pressable>
				</View>
			</View>

			{findOpen && (
				<View style={[styles.findBar, { backgroundColor: theme.surface, borderBottomColor: theme.hairline }]}>
					<Search color={theme.textMuted} size={14} />
					<TextInput
						value={findQuery}
						onChangeText={(t) => {
							setFindQuery(t);
							setFindCursor(0);
						}}
						placeholder="Search messages…"
						placeholderTextColor={theme.textMuted}
						autoFocus
						returnKeyType="search"
						onSubmitEditing={() => jumpToMatch(0)}
						style={[styles.findInput, { color: theme.text }]}
					/>
					<Text style={{ fontSize: 11, color: theme.textMuted }}>
						{findMatches.length > 0 ? `${findCursor + 1}/${findMatches.length}` : "0/0"}
					</Text>
					<Pressable onPress={() => jumpToMatch(findCursor - 1)} hitSlop={8} disabled={findMatches.length === 0}>
						<ChevronUp color={findMatches.length > 0 ? theme.text : theme.textMuted} size={16} />
					</Pressable>
					<Pressable onPress={() => jumpToMatch(findCursor + 1)} hitSlop={8} disabled={findMatches.length === 0}>
						<ChevronDown color={findMatches.length > 0 ? theme.text : theme.textMuted} size={16} />
					</Pressable>
					<Pressable onPress={() => { setFindOpen(false); setFindQuery(""); }} hitSlop={8}>
						<X color={theme.textMuted} size={16} />
					</Pressable>
				</View>
			)}

			{sessionNodes.length > 0 && !findOpen && (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					style={[styles.conceptStrip, { borderBottomColor: theme.hairline }]}
					contentContainerStyle={{ paddingHorizontal: 12, gap: 6, alignItems: "center" }}
				>
					{sessionNodes.slice(0, 8).map((n) => (
						<Pressable
							key={n.id}
							onPress={() => onOpenGraph?.()}
							style={[styles.conceptChip, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
						>
							<Waypoints color={theme.accent} size={11} />
							<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
								{n.name}
							</Text>
						</Pressable>
					))}
				</ScrollView>
			)}

			<View style={styles.listWrap}>
				<FlatList
					ref={listRef}
					data={chat?.messages ?? []}
					keyExtractor={(m) => m.id}
					renderItem={renderItem}
					contentContainerStyle={styles.list}
					initialNumToRender={10}
					maxToRenderPerBatch={6}
					updateCellsBatchingPeriod={40}
					windowSize={7}
					removeClippedSubviews={Platform.OS === "android"}
					onScrollToIndexFailed={(info) => {
						listRef.current?.scrollToOffset({
							offset: Math.max(0, info.averageItemLength * info.index),
							animated: true,
						});
					}}
					onLayout={handleListLayout}
					onContentSizeChange={(_w, h) => {
						contentHeightRef.current = h;
						if (isNearBottomRef.current) {
							listRef.current?.scrollToEnd({ animated: false });
						}
					}}
					onScroll={handleScroll}
					onMomentumScrollEnd={handleScroll}
					onScrollEndDrag={handleScroll}
					scrollEventThrottle={32}
					keyboardShouldPersistTaps="handled"
					ListFooterComponent={
						sending ? (
							<View style={styles.assistantBlock}>
								<View style={{ marginBottom: 8, alignSelf: "flex-start" }}>
									<MobileAgentStatus
										status="running"
										label={liveSteps.find((s) => s.status === "active")?.label || "Thinking"}
										startedAt={runState.startedAt}
									/>
								</View>
								<MobileToolTimeline
									steps={liveSteps}
									thinking={streamingThinking}
									isStreaming
									startedAt={runState.startedAt}
								/>
								{streamingText ? (
									<MarkdownText content={streamingText} />
								) : !streamingThinking ? (
									<Text style={{ color: theme.textMuted, fontSize: 13, fontStyle: "italic" }}>Thinking…</Text>
								) : null}
							</View>
						) : stoppedRun ? (
							<View style={styles.assistantBlock}>
								<MobileToolTimeline steps={stoppedRun.steps} thinking={stoppedRun.partialThinking} />
								{stoppedRun.partialText.trim() ? <MarkdownText content={stoppedRun.partialText} /> : null}
								<MobileStoppedRun
									hasPartialText={Boolean(stoppedRun.partialText.trim())}
									onContinue={() => {
										if (!chat || !stoppedRun) return;
										const { retryText, thinking, confidence, replaceAssistantId } = stoppedRun;
										dismissStoppedRun(chat.id);
										void sendTurn(retryText, thinking, confidence, {
											persistUserMessage: false,
											replaceAssistantId,
										});
									}}
									onDiscard={() => {
										if (chat) dismissStoppedRun(chat.id);
									}}
								/>
							</View>
						) : lastError ? (
							<MobileErrorState
								message={lastError.message}
								onRetry={() => {
									if (!chat || !lastError) return;
									const { retryText, thinking, confidence, replaceAssistantId } = lastError;
									clearChatRunError(chat.id);
									void sendTurn(retryText, thinking, confidence, {
										persistUserMessage: false,
										replaceAssistantId,
									});
								}}
								onOpenSettings={() => onOpenSettings?.()}
							/>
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
							scrollToBottom(true);
						}}
						hitSlop={10}
						style={[
							styles.scrollDownBtn,
							{
								backgroundColor: theme.surface,
								borderColor: theme.border,
							},
						]}
						accessibilityLabel="Scroll to latest message"
					>
						<ArrowDown color={theme.text} size={16} />
					</Pressable>
				)}
			</View>

			{/* Docked Active Question REPLACES/BLOCKS the main chat composer while active */}
			{dockedQuestion && !sending ? (
				(dockedQuestion.q.type === "check" || dockedQuestion.q.type === "explain") && !checkExpanded ? (
					<View style={[styles.revealWrap, { borderTopColor: theme.hairline, backgroundColor: theme.background }]}>
						<Pressable
							onPress={() => {
								haptic.select();
								setCheckExpanded(true);
							}}
							style={[styles.revealPill, { backgroundColor: theme.primaryBg }]}
						>
							<Text style={{ color: theme.primaryFg, fontSize: 13, fontWeight: "600", flex: 1 }}>
								{dockedQuestion.q.type === "explain" ? "Explain in your own words · Tap to answer" : "Check your understanding · Tap to answer"}
							</Text>
							<ChevronUp color={theme.primaryFg} size={16} />
						</Pressable>
						<Pressable
							onPress={() => void handleDismissQuestion(dockedQuestion.msg.id)}
							hitSlop={8}
							style={[styles.revealDismiss, { borderColor: theme.hairline, backgroundColor: theme.surface }]}
						>
							<X color={theme.textMuted} size={15} />
						</Pressable>
					</View>
				) : (
					<ScrollView
						style={styles.questionDock}
						contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 12 }}
						keyboardShouldPersistTaps="handled"
					>
						<QuestionCard
							key={dockedQuestion.msg.id}
							messageId={dockedQuestion.msg.id}
							q={dockedQuestion.q}
							alreadyAnswered={false}
							savedAnswerRaw={dockedQuestion.msg.answerJson}
							disabled={sending}
							attachedImageUri={image?.uri}
							onClearAttachedImage={() => setImage(null)}
							onAttachInQuestion={openAttachMenu}
							onDismissQuestion={(msgId) => void handleDismissQuestion(msgId)}
							onSubmitAnswer={(msgId, summary, answerStateJson, thinking, conf) =>
								void handleSubmitQuestionAnswer(msgId, summary, answerStateJson, thinking, conf)
							}
							onQuickSaveCard={(f, b) => void handleQuickSaveCard(f, b)}
						/>
					</ScrollView>
				)
			) : (
				/* Assistant-UI backed Gemini-style clean pill composer */
				<ComposerPrimitive.Root>
				<View style={styles.composerOuter}>
					{(() => {
						const slashMatches = matchMobileSlashCommands(input);
						if (slashMatches.length > 0 && slashDismissedFor !== input && !sending) {
							return (
								<View style={[styles.slashMenu, { backgroundColor: theme.surface, borderColor: theme.border }]}>
									<View style={styles.slashMenuHeader}>
										<Text style={[styles.slashHeaderText, { color: theme.textMuted }]}>
											INSTANT TRIGGERS · TAP TO RUN
										</Text>
										<Pressable onPress={() => setSlashDismissedFor(input)} hitSlop={8}>
											<X color={theme.textMuted} size={13} />
										</Pressable>
									</View>
									<ScrollView style={{ maxHeight: 220 }} keyboardShouldPersistTaps="handled">
										{slashMatches.map((cmd: MobileSlashCommand) => (
											<View key={cmd.command} style={[styles.slashRow, { borderTopColor: theme.hairline }]}>
												<Pressable
													onPress={() => {
														haptic.tap();
														if (draftTimerRef.current) {
															clearTimeout(draftTimerRef.current);
															draftTimerRef.current = null;
														}
														setInput("");
														setSlashDismissedFor(null);
														setDraftResumed(false);
														void setChatDraft(draftKeyRef.current, "");
														void sendTurn(cmd.command);
													}}
													style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 }}
												>
													<Sparkles color={theme.accent} size={14} />
													<View style={{ flex: 1 }}>
														<Text style={{ fontSize: 13, fontWeight: "700", color: theme.text }}>
															{cmd.command}{" "}
															<Text style={{ fontWeight: "500", color: theme.textMuted }}>· {cmd.title}</Text>
														</Text>
														<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
															{cmd.description}
														</Text>
													</View>
												</Pressable>
												<Pressable
													onPress={() => {
														haptic.select();
														updateComposerInput(`${cmd.command} `);
													}}
													hitSlop={8}
													style={styles.slashFillBtn}
													accessibilityLabel={`Fill ${cmd.command}`}
												>
													<CornerDownRight color={theme.textMuted} size={14} />
												</Pressable>
											</View>
										))}
									</ScrollView>
								</View>
							);
						}
						if (!sending && !input.trim() && !image && !pdf) {
							return (
								<View style={{ gap: 4 }}>
									{lastToolNote && (
										<View style={[styles.toolTimelinePill, { borderColor: theme.hairline, backgroundColor: theme.surface }]}>
											<Wrench color={theme.textMuted} size={11} />
											<Text style={{ fontSize: 11, color: theme.textMuted }} numberOfLines={1}>
												{lastToolNote}
											</Text>
										</View>
									)}
									<Pressable
										onPress={() => {
											haptic.select();
											setSlashDismissedFor(null);
											setInput("/");
										}}
										hitSlop={6}
										style={{ paddingHorizontal: 4, paddingVertical: 2 }}
									>
										<Text style={{ fontSize: 11, color: theme.textMuted }}>
											Type <Text style={{ fontWeight: "700", color: theme.text }}>/</Text> for lesson commands
										</Text>
									</Pressable>
								</View>
							);
						}
						return null;
					})()}
					{draftResumed && input.trim().length > 0 && (
						<View style={[styles.draftPillRow, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Text style={{ fontSize: 11, fontWeight: "600", color: theme.textMuted, flex: 1 }}>
								Draft restored — pick up where you left off
							</Text>
							<Pressable
								onPress={() => {
									if (draftTimerRef.current) {
										clearTimeout(draftTimerRef.current);
										draftTimerRef.current = null;
									}
									setInput("");
									setDraftResumed(false);
									void setChatDraft(draftKeyRef.current, "");
								}}
								hitSlop={8}
							>
								<Text style={{ fontSize: 11, fontWeight: "600", color: theme.error }}>Clear</Text>
							</Pressable>
						</View>
					)}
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
						<ComposerPrimitive.Input
							placeholder={isRecording ? "Listening… tap mic to stop" : transcribing ? "Transcribing…" : pdf ? "Ask about this PDF…" : image ? "Ask about this photo…" : "Ask Prove…"}
							placeholderTextColor={isRecording ? theme.error : theme.textMuted}
							multiline
							submitMode="none"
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
							<ComposerPrimitive.Cancel style={[styles.pillSendBtn, { backgroundColor: theme.error }]}>
								<Square color="#ffffff" size={12} fill="#ffffff" />
							</ComposerPrimitive.Cancel>
						) : input.trim().length > 0 ? (
							<ComposerPrimitive.Send style={[styles.pillSendBtn, { backgroundColor: theme.primaryBg }]}>
								<ArrowUp color={theme.primaryFg} size={18} />
							</ComposerPrimitive.Send>
						) : (
							<Pressable
								onPress={() => {
									if (!image && !pdf) return;
									if (draftTimerRef.current) {
										clearTimeout(draftTimerRef.current);
										draftTimerRef.current = null;
									}
									setDraftResumed(false);
									void setChatDraft(draftKeyRef.current, "");
									void sendTurn("");
								}}
								disabled={!image && !pdf}
								style={[
									styles.pillSendBtn,
									{ backgroundColor: image || pdf ? theme.primaryBg : theme.surfaceAlt },
								]}
							>
								<ArrowUp color={image || pdf ? theme.primaryFg : theme.textMuted} size={18} />
							</Pressable>
						)}
					</View>
				</View>
				</ComposerPrimitive.Root>
			)}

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
							<PlanGraphBlock
								plan={latestPlan}
								onFocusStep={(step, idx) => {
									setPlanMapOpen(false);
									if (!sending) void sendTurn(`Focus on step ${idx}: ${step.label}`);
								}}
							/>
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
									{liveSession ? (
										<View style={styles.usageRow}>
											<Text style={{ color: theme.textMuted, fontSize: 13 }}>Session focus · Leaves</Text>
											<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>
												{`${Math.floor(liveSession.elapsedSec / 60)}m ${liveSession.elapsedSec % 60}s · ${liveSession.appLeaveCount} leave${liveSession.appLeaveCount === 1 ? "" : "s"}`}
											</Text>
										</View>
									) : null}
								</>
							);
						})()}
					</Pressable>
				</Pressable>
			</Modal>

			<SideChatModal
				visible={Boolean(sideAnchorMsg)}
				chatId={chat?.id ?? "__draft__"}
				anchorMsg={sideAnchorMsg}
				thread={sideAnchorMsg ? (sideThreads.find((t) => t.anchorMessageId === sideAnchorMsg.id) ?? null) : null}
				onClose={() => setSideAnchorMsg(null)}
				onUpdated={(next) => {
					setSideThreads((prev) => {
						const rest = prev.filter((t) => t.id !== next.id);
						return [next, ...rest];
					});
				}}
			/>
		</ThreadPrimitive.Root>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	listWrap: { flex: 1, position: "relative" },
	list: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 18, gap: 18 },
	empty: { textAlign: "center", marginTop: 64, paddingHorizontal: 28, fontSize: 14, lineHeight: 21 },
	userBubble: { alignSelf: "flex-end", maxWidth: "85%", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
	userText: { fontSize: 15, lineHeight: 21 },
	userThinking: { fontSize: 12, fontStyle: "italic" },
	assistantBlock: { alignSelf: "stretch", paddingVertical: 2 },
	actionBar: { flexDirection: "row", marginTop: 8, gap: 8 },
	actionBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
	actionText: { fontSize: 11, fontWeight: "500" },
	qCard: { marginTop: 6, borderWidth: 1, borderRadius: 14, padding: 14, gap: 9 },
	qHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	qDismissBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
	qLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.1 },
	qText: { fontSize: 15, fontWeight: "600", lineHeight: 22 },
	qOption: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 10 },
	qOptionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
	qMark: { width: 22, height: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	qMarkRound: { borderRadius: 99 },
	qMarkSquare: { borderRadius: 6 },
	qOptionText: { fontSize: 14 },
	selectedBadge: { width: 20, height: 20, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	confWrap: { gap: 4, marginTop: 4 },
	confTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
	confReadoutRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
	confLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	confValue: { fontSize: 12, fontWeight: "700", minWidth: 34, textAlign: "right" },
	sliderTouchArea: { height: 28, justifyContent: "center", position: "relative" },
	sliderTrack: { height: 6, borderRadius: 99, borderWidth: 1, overflow: "hidden", position: "relative" },
	sliderFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 99 },
	sliderTick: { position: "absolute", top: 0, bottom: 0, width: 1.5 },
	sliderThumb: {
		position: "absolute",
		width: 18,
		height: 18,
		borderRadius: 99,
		borderWidth: 2,
		marginLeft: -9,
		top: 5,
	},
	sliderStopsRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
	sliderStopHit: { paddingVertical: 2, paddingHorizontal: 2 },
	thinkingInput: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, minHeight: 50, fontSize: 13 },
	submitBtn: { borderRadius: 9, paddingVertical: 11, alignItems: "center", marginTop: 2 },
	qExplainBox: { borderTopWidth: 1, paddingTop: 10, marginTop: 4, gap: 4 },
	qExplainLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1.2 },
	qAttachBtn: { width: 40, height: 40, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	questionDock: { maxHeight: "54%" },
	composerOuter: { paddingHorizontal: 14, paddingBottom: 12, paddingTop: 6, gap: 6 },
	draftPillRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 5 },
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
	errorCard: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 4 },
	errorBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 6 },
	scrollDownBtn: {
		position: "absolute",
		alignSelf: "center",
		bottom: 14,
		zIndex: 30,
		elevation: 8,
		width: 40,
		height: 40,
		borderRadius: 99,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
	thinkingBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8 },
	pillMicBtn: { width: 34, height: 34, borderRadius: 99, alignItems: "center", justifyContent: "center" },
	barTrack: { height: 6, borderRadius: 99, overflow: "hidden" },
	barFill: { height: "100%", borderRadius: 99 },
	findBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1 },
	findInput: { flex: 1, fontSize: 13, paddingVertical: 2 },
	conceptStrip: { maxHeight: 38, borderBottomWidth: 1 },
	conceptChip: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4 },
	revealWrap: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
	revealPill: { flex: 1, flexDirection: "row", alignItems: "center", borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
	revealDismiss: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	slashMenu: { borderWidth: 1, borderRadius: 14, overflow: "hidden", marginBottom: 4 },
	slashMenuHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 7 },
	slashHeaderText: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	slashRow: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, paddingHorizontal: 12, gap: 8 },
	slashFillBtn: { padding: 6 },
	toolTimelinePill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
	suggestRow: { gap: 6, paddingVertical: 2 },
	suggestChip: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 6 },
});
