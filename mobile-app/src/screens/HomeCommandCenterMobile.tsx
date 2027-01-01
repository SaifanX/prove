import React, { useEffect, useMemo, useRef, useState } from "react";
import {
	Animated,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import {
	ArrowRight,
	ArrowUp,
	Clock,
	Dumbbell,
	GraduationCap,
	X,
} from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { MOBILE_MOTION, runFadeSlide, useReducedMotion } from "../theme/motion";
import type { SyncChat, SyncGraphNode, SyncNote, SyncTopic } from "../types";

/**
 * Clean minimal mobile Home screen with only two focused actions:
 * 1) Continue the most recent chat session.
 * 2) Start a new chat from a single composer, prompting for Teach or Practice mode on submit.
 */
export function HomeCommandCenterMobile({
	chats,
	homePrompt,
	onChangeHomePrompt,
	onSubmitPrompt,
	onResumeChat,
}: {
	chats: SyncChat[];
	topics?: SyncTopic[];
	notes?: SyncNote[];
	nodes?: SyncGraphNode[];
	dueCardsCount?: number;
	totalCardsCount?: number;
	streak?: number;
	homePrompt: string;
	onChangeHomePrompt: (t: string) => void;
	onSubmitPrompt: (text: string, kind: "teach" | "practice") => void;
	onResumeChat: (chatId: string) => void;
	onStartPractice?: () => void;
	onGoLearn?: () => void;
	onOpenReview?: () => void;
	onOpenKnowledge?: () => void;
	onOpenDrawer?: () => void;
}) {
	const { theme } = useTheme();
	const reduced = useReducedMotion();
	const opacity = useRef(new Animated.Value(1)).current;
	const translateY = useRef(new Animated.Value(0)).current;
	const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

	useEffect(() => {
		runFadeSlide(opacity, translateY, reduced, MOBILE_MOTION.normalMs);
	}, [opacity, translateY, reduced]);

	const lastChat = useMemo(() => {
		return [...chats].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
	}, [chats]);

	const handleSubmitDraft = () => {
		const clean = homePrompt.trim();
		if (!clean) return;
		haptic.tap();
		setPendingPrompt(clean);
	};

	const handlePickMode = (kind: "teach" | "practice") => {
		const text = pendingPrompt?.trim();
		setPendingPrompt(null);
		if (!text) return;
		haptic.medium();
		onChangeHomePrompt("");
		onSubmitPrompt(text, kind);
	};

	return (
		<KeyboardAvoidingView
			style={{ flex: 1 }}
			behavior={Platform.OS === "ios" ? "padding" : undefined}
			keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
		>
			<View style={styles.root}>
				<Animated.View style={[styles.centerWrap, { opacity, transform: [{ translateY }] }]}>
					{/* 1. Continue Most Recent Chat */}
					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<View style={styles.cardTopRow}>
							<Text style={[styles.cardKicker, { color: theme.textMuted }]}>MOST RECENT CHAT</Text>
							{lastChat ? (
								<View style={[styles.pillBadge, { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline }]}>
									<Text style={{ color: theme.text, fontSize: 10, fontWeight: "600" }}>
										{lastChat.kind === "practice" ? "Practice" : "Teach"}
									</Text>
								</View>
							) : null}
						</View>

						{lastChat ? (
							<>
								<View style={{ gap: 5 }}>
									<Text style={[styles.cardHeading, { color: theme.text }]} numberOfLines={2}>
										{lastChat.title}
									</Text>
									<View style={styles.metaRow}>
										<Clock color={theme.textMuted} size={12} />
										<Text style={{ color: theme.textMuted, fontSize: 11 }}>
											{new Date(lastChat.updatedAt).toLocaleString()}
										</Text>
									</View>
								</View>
								<Pressable
									onPress={() => {
										haptic.tap();
										onResumeChat(lastChat.id);
									}}
									style={({ pressed }) => [
										styles.primaryBtn,
										{ backgroundColor: theme.primaryBg, opacity: pressed ? 0.85 : 1 },
									]}
								>
									<Text style={{ color: theme.primaryFg, fontSize: 14, fontWeight: "700" }}>
										Continue chat
									</Text>
									<ArrowRight color={theme.primaryFg} size={15} />
								</Pressable>
							</>
						) : (
							<Text style={{ color: theme.textMuted, fontSize: 13, lineHeight: 19 }}>
								No chats yet. Type what you want to learn or practice below to begin.
							</Text>
						)}
					</View>
				</Animated.View>

				{/* 2. Single New Chat Box */}
				<View style={[styles.composerWrap, { borderTopColor: theme.hairline, backgroundColor: theme.background }]}>
					<View style={[styles.promptCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<TextInput
							value={homePrompt}
							onChangeText={onChangeHomePrompt}
							placeholder="Start a new chat…"
							placeholderTextColor={theme.textMuted}
							onSubmitEditing={handleSubmitDraft}
							returnKeyType="send"
							style={[styles.promptInput, { color: theme.text }]}
						/>
						<Pressable
							onPress={handleSubmitDraft}
							disabled={!homePrompt.trim()}
							accessibilityLabel="Start new chat"
							style={[styles.promptSend, { backgroundColor: homePrompt.trim() ? theme.primaryBg : theme.hairline }]}
						>
							<ArrowUp color={homePrompt.trim() ? theme.primaryFg : theme.textMuted} size={16} />
						</Pressable>
					</View>
				</View>
			</View>

			{/* Teach or Practice Mode Picker Modal */}
			<Modal
				visible={Boolean(pendingPrompt)}
				transparent
				animationType="fade"
				onRequestClose={() => setPendingPrompt(null)}
			>
				<Pressable style={styles.modalOverlay} onPress={() => setPendingPrompt(null)}>
					<Pressable
						style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<View style={styles.modalHeader}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>Choose session mode</Text>
							<Pressable onPress={() => setPendingPrompt(null)} hitSlop={8} accessibilityLabel="Cancel">
								<X color={theme.textMuted} size={18} />
							</Pressable>
						</View>
						{pendingPrompt ? (
							<Text style={[styles.modalPreview, { color: theme.textMuted }]} numberOfLines={2}>
								&ldquo;{pendingPrompt}&rdquo;
							</Text>
						) : null}
						<View style={{ gap: 10 }}>
							<Pressable
								onPress={() => handlePickMode("teach")}
								style={({ pressed }) => [
									styles.modeOption,
									{ backgroundColor: theme.background, borderColor: theme.border, opacity: pressed ? 0.85 : 1 },
								]}
							>
								<View style={[styles.modeIconWrap, { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline }]}>
									<GraduationCap color={theme.text} size={18} />
								</View>
								<View style={{ flex: 1, gap: 2 }}>
									<Text style={[styles.modeTitle, { color: theme.text }]}>Teach</Text>
									<Text style={[styles.modeSub, { color: theme.textMuted }]}>
										Guided explanations, intuitions, and inline checks
									</Text>
								</View>
								<ArrowRight color={theme.textMuted} size={15} />
							</Pressable>

							<Pressable
								onPress={() => handlePickMode("practice")}
								style={({ pressed }) => [
									styles.modeOption,
									{ backgroundColor: theme.background, borderColor: theme.border, opacity: pressed ? 0.85 : 1 },
								]}
							>
								<View style={[styles.modeIconWrap, { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline }]}>
									<Dumbbell color={theme.text} size={18} />
								</View>
								<View style={{ flex: 1, gap: 2 }}>
									<Text style={[styles.modeTitle, { color: theme.text }]}>Practice</Text>
									<Text style={[styles.modeSub, { color: theme.textMuted }]}>
										Active diagnostic problems with confidence scoring
									</Text>
								</View>
								<ArrowRight color={theme.textMuted} size={15} />
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
			</Modal>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1, justifyContent: "space-between" },
	centerWrap: { flex: 1, justifyContent: "center", paddingHorizontal: 18 },
	card: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 14 },
	cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	cardKicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.1 },
	cardHeading: { fontSize: 18, fontWeight: "700", lineHeight: 24 },
	metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
	pillBadge: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
	primaryBtn: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
		borderRadius: 10,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	composerWrap: { paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1 },
	promptCard: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		borderWidth: 1,
		borderRadius: 14,
		paddingLeft: 14,
		paddingRight: 8,
		paddingVertical: 7,
	},
	promptInput: { flex: 1, fontSize: 15, paddingVertical: 4 },
	promptSend: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
	modalOverlay: {
		flex: 1,
		backgroundColor: "rgba(0,0,0,0.68)",
		justifyContent: "center",
		paddingHorizontal: 22,
	},
	modalCard: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 14 },
	modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	modalTitle: { fontSize: 17, fontWeight: "700" },
	modalPreview: { fontSize: 13, fontStyle: "italic", lineHeight: 18 },
	modeOption: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 13,
	},
	modeIconWrap: {
		width: 36,
		height: 36,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
	modeTitle: { fontSize: 15, fontWeight: "700" },
	modeSub: { fontSize: 12, lineHeight: 16 },
});
