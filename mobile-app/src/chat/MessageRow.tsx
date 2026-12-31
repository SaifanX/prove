import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image, LayoutAnimation, Pressable, StyleSheet, Text, View } from "react-native";
import { BookmarkPlus, Check, ChevronDown, ChevronRight, Copy, FileText, Layers, MessageSquareQuote, RefreshCw } from "lucide-react-native";
import { sanitizeMessageForDisplay } from "../ai/providers";
import { MarkdownText } from "../components/MarkdownText";
import { PlanGraphBlock } from "../components/PlanGraphBlock";
import { parseAttachmentJson } from "../lib/attachments";
import { InlineAttachmentCard } from "./InlineAttachmentCard";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import type { AgentStepItem, PlanBlockData, StructuredQuestion, SyncMessage } from "../types";
import { QuestionCard } from "./QuestionCard";
import { parseSavedAnswer } from "./question-helpers";

export const MessageRow = React.memo(function MessageRow({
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

	const agentSteps = useMemo<AgentStepItem[]>(() => {
		if (!item.agentStepsJson) return [];
		try {
			const arr = JSON.parse(item.agentStepsJson) as unknown;
			return Array.isArray(arr) ? (arr as AgentStepItem[]) : [];
		} catch {
			return [];
		}
	}, [item.agentStepsJson]);

	const persistedAttachment = useMemo(
		() => parseAttachmentJson(item.attachmentJson),
		[item.attachmentJson],
	);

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
				{persistedAttachment ? <InlineAttachmentCard attachment={persistedAttachment} /> : null}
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
			{sanitized.text ? <MarkdownText content={sanitized.text} /> : null}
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

const styles = StyleSheet.create({
	userBubble: { alignSelf: "flex-end", maxWidth: "85%", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
	userThinking: { fontSize: 12, fontStyle: "italic" },
	assistantBlock: { alignSelf: "stretch", paddingVertical: 2 },
	thinkingBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8 },
	actionBar: { flexDirection: "row", marginTop: 8, gap: 8 },
	actionBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
	actionText: { fontSize: 11, fontWeight: "500" },
});
