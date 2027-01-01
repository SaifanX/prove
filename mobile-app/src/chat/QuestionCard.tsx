import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, PanResponder, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { BookmarkPlus, Check, ImagePlus, X } from "lucide-react-native";
import { MarkdownText } from "../components/MarkdownText";
import { getQuestionDraft, logCalibration, setQuestionDraft } from "../db/store";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import type { StructuredQuestion } from "../types";
import {
	CONFIDENCE_STOPS,
	OPTION_LETTERS,
	confidenceColorFor,
	nearestConfidenceStop,
	normalizeQuestionOptions,
	parseSavedAnswer,
	resolveCorrectIndices,
	type PersistedAnswerState,
} from "./question-helpers";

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
			onStartShouldSetPanResponderCapture: () => !disabledRef.current,
			onMoveShouldSetPanResponder: () => !disabledRef.current,
			onMoveShouldSetPanResponderCapture: () => !disabledRef.current,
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

export const QuestionCard = React.memo(function QuestionCard({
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

const styles = StyleSheet.create({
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
	sliderTouchArea: { height: 40, justifyContent: "center", position: "relative" },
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
	quickCardBtn: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 5, marginTop: 6 },
	thumbRow: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
	thumb: { width: 52, height: 52, borderRadius: 8 },
	thumbRemove: { position: "absolute", left: 38, top: -4, width: 20, height: 20, borderRadius: 99, alignItems: "center", justifyContent: "center" },
});
