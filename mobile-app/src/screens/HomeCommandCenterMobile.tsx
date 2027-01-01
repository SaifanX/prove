import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
	ArrowRight,
	ArrowUp,
	BookOpen,
	Clock,
	Dumbbell,
	FileText,
	GraduationCap,
	Layers,
	Plus,
	Search,
	X,
} from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { MOBILE_MOTION, runFadeSlide, useReducedMotion } from "../theme/motion";
import type { SyncChat, SyncGraphNode, SyncNote, SyncTopic } from "../types";

/**
 * Assistant-UI / Command Centre Home screen for Mobile:
 * Brings the Command Centre overview (global search, Continue Learning, Today stats,
 * Knowledge Spaces, Recent Notes) natively to Android alongside a thumb-zone composer.
 */
export function HomeCommandCenterMobile({
	chats,
	topics,
	notes,
	nodes,
	dueCardsCount,
	totalCardsCount,
	streak,
	homePrompt,
	onChangeHomePrompt,
	onSubmitPrompt,
	onResumeChat,
	onStartPractice,
	onGoLearn,
	onOpenReview,
	onOpenKnowledge,
	onOpenDrawer,
}: {
	chats: SyncChat[];
	topics: SyncTopic[];
	notes: SyncNote[];
	nodes: SyncGraphNode[];
	dueCardsCount: number;
	totalCardsCount: number;
	streak: number;
	homePrompt: string;
	onChangeHomePrompt: (t: string) => void;
	onSubmitPrompt: (text: string) => void;
	onResumeChat: (chatId: string) => void;
	onStartPractice: () => void;
	onGoLearn: () => void;
	onOpenReview: () => void;
	onOpenKnowledge: () => void;
	onOpenDrawer: () => void;
}) {
	const { theme } = useTheme();
	const [query, setQuery] = useState("");
	const reduced = useReducedMotion();
	const opacity = useRef(new Animated.Value(1)).current;
	const translateY = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		runFadeSlide(opacity, translateY, reduced, MOBILE_MOTION.normalMs);
	}, [opacity, translateY, reduced]);

	const lastChat = useMemo(() => {
		return [...chats].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
	}, [chats]);

	const searchResults = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return null;
		return {
			notes: notes.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)).slice(0, 4),
			nodes: nodes.filter((n) => n.name.toLowerCase().includes(q) || n.statement.toLowerCase().includes(q)).slice(0, 4),
			chats: chats.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 4),
		};
	}, [query, notes, nodes, chats]);

	return (
		<View style={{ flex: 1 }}>
			<ScrollView style={{ flex: 1 }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
				<Animated.View style={{ opacity, transform: [{ translateY }], gap: 14 }}>
					{/* Title + Search */}
					<View style={{ gap: 4 }}>
						<View style={styles.titleRow}>
							<Text style={[styles.title, { color: theme.text }]}>Command Centre</Text>
							<Text style={[styles.streakBadge, { color: theme.textMuted, borderColor: theme.hairline }]}>
								{streak}D STREAK
							</Text>
						</View>
						<Text style={{ color: theme.textMuted, fontSize: 12 }}>
							Capture, organise, understand, and retain across your knowledge system.
						</Text>
					</View>

					<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<Search color={theme.textMuted} size={14} />
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder="Search notes, concepts, or sessions…"
							placeholderTextColor={theme.textMuted}
							style={[styles.searchInput, { color: theme.text }]}
						/>
						{query.length > 0 && (
							<Pressable onPress={() => setQuery("")} hitSlop={8}>
								<X color={theme.textMuted} size={14} />
							</Pressable>
						)}
					</View>

					{/* Search Results Card */}
					{searchResults ? (
						<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
							<View style={styles.cardTopRow}>
								<Text style={[styles.cardKicker, { color: theme.textMuted }]}>
									SEARCH RESULTS FOR &ldquo;{query.trim()}&rdquo;
								</Text>
								<Pressable onPress={() => setQuery("")}>
									<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>Clear</Text>
								</Pressable>
							</View>
							{searchResults.notes.length === 0 && searchResults.nodes.length === 0 && searchResults.chats.length === 0 ? (
								<Text style={{ color: theme.textMuted, fontSize: 12 }}>
									No matching notes, graph concepts, or sessions.
								</Text>
							) : (
								<View style={{ gap: 6 }}>
									{searchResults.notes.map((n) => (
										<Pressable
											key={n.id}
											onPress={() => {
												haptic.select();
												onOpenKnowledge();
											}}
											style={[styles.resultRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
										>
											<Text style={[styles.resultKind, { color: theme.textMuted }]}>NOTE</Text>
											<Text style={[styles.resultTitle, { color: theme.text }]} numberOfLines={1}>
												{n.title}
											</Text>
										</Pressable>
									))}
									{searchResults.nodes.map((n) => (
										<Pressable
											key={n.id}
											onPress={() => {
												haptic.select();
												onOpenKnowledge();
											}}
											style={[styles.resultRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
										>
											<Text style={[styles.resultKind, { color: theme.textMuted }]}>CONCEPT</Text>
											<Text style={[styles.resultTitle, { color: theme.text }]} numberOfLines={1}>
												{n.name}
											</Text>
										</Pressable>
									))}
									{searchResults.chats.map((c) => (
										<Pressable
											key={c.id}
											onPress={() => {
												haptic.select();
												onResumeChat(c.id);
											}}
											style={[styles.resultRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
										>
											<Text style={[styles.resultKind, { color: theme.textMuted }]}>SESSION</Text>
											<Text style={[styles.resultTitle, { color: theme.text }]} numberOfLines={1}>
												{c.title}
											</Text>
										</Pressable>
									))}
								</View>
							)}
						</View>
					) : null}

					{/* Continue Learning Card */}
					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<View style={styles.cardTopRow}>
							<Text style={[styles.cardKicker, { color: theme.textMuted }]}>CONTINUE LEARNING</Text>
							{lastChat ? (
								<View style={[styles.pillBadge, { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline }]}>
									<Text style={{ color: theme.text, fontSize: 10, fontWeight: "600" }}>
										{lastChat.kind === "practice" ? "Practice" : "Teach"}
									</Text>
								</View>
							) : null}
						</View>

						{lastChat ? (
							<View style={{ gap: 4 }}>
								<Text style={[styles.cardHeading, { color: theme.text }]} numberOfLines={2}>
									{lastChat.title}
								</Text>
								<View style={styles.metaRow}>
									<Clock color={theme.textMuted} size={12} />
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>
										Last active {new Date(lastChat.updatedAt).toLocaleString()}
									</Text>
								</View>
							</View>
						) : (
							<View style={{ gap: 4 }}>
								<Text style={[styles.cardHeading, { color: theme.text }]}>No active session yet</Text>
								<Text style={{ color: theme.textMuted, fontSize: 12 }}>
									Start a teaching, practice, or explore session in Learn.
								</Text>
							</View>
						)}

						<View style={styles.btnRow}>
							{lastChat ? (
								<Pressable
									onPress={() => {
										haptic.tap();
										onResumeChat(lastChat.id);
									}}
									style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
								>
									<Text style={{ color: theme.primaryFg, fontSize: 13, fontWeight: "600" }}>
										Continue Session
									</Text>
									<ArrowRight color={theme.primaryFg} size={14} />
								</Pressable>
							) : null}
							<Pressable
								onPress={() => {
									haptic.tap();
									onGoLearn();
								}}
								style={[
									lastChat ? styles.secondaryBtn : styles.primaryBtn,
									lastChat
										? { borderColor: theme.border, backgroundColor: theme.background }
										: { backgroundColor: theme.primaryBg },
								]}
							>
								<GraduationCap
									color={lastChat ? theme.text : theme.primaryFg}
									size={14}
								/>
								<Text style={{ color: lastChat ? theme.text : theme.primaryFg, fontSize: 13, fontWeight: "600" }}>
									Learn Modes
								</Text>
							</Pressable>
							<Pressable
								onPress={() => {
									haptic.tap();
									onStartPractice();
								}}
								style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
							>
								<Dumbbell color={theme.textMuted} size={14} />
								<Text style={{ color: theme.textMuted, fontSize: 13, fontWeight: "600" }}>Practice</Text>
							</Pressable>
						</View>
					</View>

					{/* Today Summary Card */}
					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<View style={styles.cardTopRow}>
							<Text style={[styles.cardKicker, { color: theme.textMuted }]}>TODAY</Text>
							{chats.length > 0 && (
								<Pressable onPress={onOpenDrawer}>
									<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>
										All sessions ({chats.length})
									</Text>
								</Pressable>
							)}
						</View>

						<View style={{ gap: 8 }}>
							<View style={styles.statLine}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Flashcards due</Text>
								<Text style={[styles.statVal, { color: theme.text }]}>{dueCardsCount}</Text>
							</View>
							<View style={styles.statLine}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Total cards</Text>
								<Text style={[styles.statVal, { color: theme.text }]}>{totalCardsCount}</Text>
							</View>
							<View style={styles.statLine}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Knowledge nodes</Text>
								<Text style={[styles.statVal, { color: theme.text }]}>{nodes.length}</Text>
							</View>
						</View>

						<Pressable
							onPress={() => {
								haptic.tap();
								onOpenReview();
							}}
							style={[
								dueCardsCount > 0 ? styles.primaryBtn : styles.secondaryBtn,
								{
									width: "100%",
									justifyContent: "center",
									...(dueCardsCount > 0
										? { backgroundColor: theme.primaryBg }
										: { borderColor: theme.border, backgroundColor: theme.background }),
								},
							]}
						>
							<Layers color={dueCardsCount > 0 ? theme.primaryFg : theme.text} size={14} />
							<Text style={{ color: dueCardsCount > 0 ? theme.primaryFg : theme.text, fontSize: 13, fontWeight: "600" }}>
								{dueCardsCount > 0 ? `Review ${dueCardsCount} Due` : "Open Review"}
							</Text>
						</Pressable>
					</View>

					{/* Knowledge Spaces & Recent Notes */}
					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<View style={styles.cardTopRow}>
							<Text style={[styles.cardKicker, { color: theme.textMuted }]}>KNOWLEDGE SPACES</Text>
							<Pressable onPress={onOpenKnowledge}>
								<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>Open Knowledge →</Text>
							</Pressable>
						</View>
						{topics.length > 0 ? (
							<View style={styles.topicWrap}>
								{topics.slice(0, 8).map((t) => (
									<Pressable
										key={t.id}
										onPress={() => {
											haptic.select();
											onOpenKnowledge();
										}}
										style={[styles.topicChip, { backgroundColor: theme.background, borderColor: theme.hairline }]}
									>
										<BookOpen color={theme.textMuted} size={12} />
										<Text style={{ color: theme.text, fontSize: 12, fontWeight: "500" }}>{t.name}</Text>
									</Pressable>
								))}
							</View>
						) : (
							<Pressable
								onPress={onOpenKnowledge}
								style={[styles.secondaryBtn, { borderColor: theme.border, alignSelf: "flex-start" }]}
							>
								<Plus color={theme.text} size={13} />
								<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>Create first topic or note</Text>
							</Pressable>
						)}
					</View>

					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
						<View style={styles.cardTopRow}>
							<Text style={[styles.cardKicker, { color: theme.textMuted }]}>RECENT NOTES</Text>
							<Pressable onPress={onOpenKnowledge}>
								<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>
									All notes ({notes.length}) →
								</Text>
							</Pressable>
						</View>
						{notes.length > 0 ? (
							<View style={{ gap: 6 }}>
								{notes.slice(0, 4).map((n) => (
									<Pressable
										key={n.id}
										onPress={() => {
											haptic.select();
											onOpenKnowledge();
										}}
										style={[styles.noteRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
									>
										<FileText color={theme.textMuted} size={13} />
										<Text style={{ flex: 1, color: theme.text, fontSize: 12, fontWeight: "500" }} numberOfLines={1}>
											{n.title}
										</Text>
										<Text style={{ color: theme.textMuted, fontSize: 11 }}>
											{new Date(n.updatedAt).toLocaleDateString()}
										</Text>
									</Pressable>
								))}
							</View>
						) : (
							<Text style={{ color: theme.textMuted, fontSize: 12 }}>
								No notes captured yet. Create one in Knowledge or save an explanation from Learn.
							</Text>
						)}
					</View>
				</Animated.View>
			</ScrollView>

			{/* Bottom-docked thumb-zone quick prompt composer */}
			<View style={[styles.composerWrap, { borderTopColor: theme.hairline, backgroundColor: theme.background }]}>
				<View style={[styles.promptCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
					<TextInput
						value={homePrompt}
						onChangeText={onChangeHomePrompt}
						placeholder="Ask anything to start a lesson…"
						placeholderTextColor={theme.textMuted}
						onSubmitEditing={() => {
							if (homePrompt.trim()) onSubmitPrompt(homePrompt);
						}}
						style={[styles.promptInput, { color: theme.text }]}
					/>
					<Pressable
						onPress={() => onSubmitPrompt(homePrompt)}
						style={[styles.promptSend, { backgroundColor: homePrompt.trim() ? theme.primaryBg : theme.hairline }]}
					>
						<ArrowUp color={homePrompt.trim() ? theme.primaryFg : theme.textMuted} size={16} />
					</Pressable>
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 },
	titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.3 },
	streakBadge: {
		fontSize: 10,
		fontWeight: "700",
		letterSpacing: 0.8,
		borderWidth: 1,
		borderRadius: 99,
		paddingHorizontal: 8,
		paddingVertical: 3,
	},
	searchBox: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 11, height: 38 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	card: { borderWidth: 1, borderRadius: 14, padding: 15, gap: 12 },
	cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	cardKicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	cardHeading: { fontSize: 16, fontWeight: "700", lineHeight: 22 },
	metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
	pillBadge: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
	btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	primaryBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 9, paddingHorizontal: 13, paddingVertical: 9 },
	secondaryBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9 },
	statLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	statVal: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
	topicWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	topicChip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
	noteRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8 },
	resultRow: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
	resultKind: { fontSize: 9, fontWeight: "700", letterSpacing: 0.8 },
	resultTitle: { fontSize: 13, fontWeight: "600" },
	composerWrap: { paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1 },
	promptCard: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingLeft: 14, paddingRight: 8, paddingVertical: 6 },
	promptInput: { flex: 1, fontSize: 14, paddingVertical: 4 },
	promptSend: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});
