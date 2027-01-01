import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, FlatList, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Plus, Search, Trash2, X } from "lucide-react-native";
import { deleteFlashcard, listFlashcards, makeId, saveFlashcard, subscribeStoreChanges } from "../db/store";
import { scheduleCloudSync } from "../lib/convex-auth";
import { formatInterval, isLeech, reviewFlashcard, type Rating } from "../lib/fsrs";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { MarkdownText } from "../components/MarkdownText";
import type { SyncFlashcard } from "../types";

export function FlashcardsScreen({
	onCardsChange,
	onReviewBackVisibleChange,
}: {
	onCardsChange?: () => void;
	onReviewBackVisibleChange?: (flipped: boolean) => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [cards, setCards] = useState<SyncFlashcard[]>([]);
	const [reviewing, setReviewing] = useState(false);
	const [showBack, setShowBack] = useState(false);
	useEffect(() => {
		onReviewBackVisibleChange?.(reviewing && showBack);
	}, [reviewing, showBack, onReviewBackVisibleChange]);
	const [adding, setAdding] = useState(false);
	const [editingCard, setEditingCard] = useState<SyncFlashcard | null>(null);
	const [deck, setDeck] = useState("General");
	const [front, setFront] = useState("");
	const [back, setBack] = useState("");
	const [searchQuery, setSearchQuery] = useState("");
	const [deckFilter, setDeckFilter] = useState<string>("__all__");
	const [swipeHint, setSwipeHint] = useState<"again" | "good" | "easy" | null>(null);
	const drag = useRef(new Animated.ValueXY()).current;
	const showBackRef = useRef(false);
	showBackRef.current = showBack;
	const hintRef = useRef<"again" | "good" | "easy" | null>(null);
	const rateRef = useRef<(r: Rating) => Promise<void>>(async () => {});

	const refresh = async () => {
		setCards(await listFlashcards());
		onCardsChange?.();
	};

	useEffect(() => {
		void refresh();
		return subscribeStoreChanges((area) => {
			if (area === "flashcards" || area === "sync") {
				void listFlashcards().then(setCards).catch(() => {});
			}
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const dueCards = useMemo(() => cards.filter((c) => Date.parse(c.dueAt) <= Date.now()), [cards]);
	const decks = useMemo(() => {
		const map = new Map<string, number>();
		for (const c of cards) {
			const d = c.deck.trim() || "General";
			map.set(d, (map.get(d) ?? 0) + 1);
		}
		return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
	}, [cards]);

	const filteredCards = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		const now = Date.now();
		return cards.filter((c) => {
			if (deckFilter === "__due__" && Date.parse(c.dueAt) > now) return false;
			if (deckFilter !== "__all__" && deckFilter !== "__due__" && (c.deck.trim() || "General") !== deckFilter) {
				return false;
			}
			if (!q) return true;
			return (
				c.front.toLowerCase().includes(q) ||
				c.back.toLowerCase().includes(q) ||
				c.deck.toLowerCase().includes(q)
			);
		});
	}, [cards, deckFilter, searchQuery]);

	const reviewQueue = useMemo(() => {
		const now = Date.now();
		if (deckFilter !== "__all__" && deckFilter !== "__due__") {
			return dueCards.filter((c) => (c.deck.trim() || "General") === deckFilter);
		}
		return cards.filter((c) => Date.parse(c.dueAt) <= now);
	}, [cards, dueCards, deckFilter]);

	const current = reviewQueue[0];

	const rate = async (rating: Rating) => {
		if (!current) return;
		if (rating === 1) haptic.warning();
		else if (rating === 4) haptic.success();
		else haptic.tap();
		await saveFlashcard(reviewFlashcard(current, rating), { logReview: true });
		scheduleCloudSync();
		drag.setValue({ x: 0, y: 0 });
		setSwipeHint(null);
		hintRef.current = null;
		setShowBack(false);
		await refresh();
	};
	rateRef.current = rate;

	const cardPan = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponderCapture: (_, g) =>
				showBackRef.current && (Math.abs(g.dx) > 14 || g.dy < -14),
			onMoveShouldSetPanResponder: (_, g) =>
				showBackRef.current && (Math.abs(g.dx) > 14 || g.dy < -14),
			onPanResponderTerminationRequest: () => false,
			onPanResponderMove: (_, g) => {
				const dy = g.dy > 0 ? g.dy * 0.2 : g.dy;
				drag.setValue({ x: g.dx, y: dy });
				let next: "again" | "good" | "easy" | null = null;
				if (g.dx > 85) next = "good";
				else if (g.dx < -85) next = "again";
				else if (g.dy < -85) next = "easy";
				if (next !== hintRef.current) {
					hintRef.current = next;
					setSwipeHint(next);
					if (next) haptic.select();
				}
			},
			onPanResponderRelease: (_, g) => {
				const flickRight = g.dx > 90 || (g.vx > 0.65 && g.dx > 35);
				const flickLeft = g.dx < -90 || (g.vx < -0.65 && g.dx < -35);
				const flickUp = g.dy < -90 || (g.vy < -0.65 && g.dy < -35);

				const finishExit = (toValue: { x: number; y: number }, rating: Rating) => {
					Animated.timing(drag, { toValue, duration: 180, useNativeDriver: true }).start(() => {
						void rateRef.current(rating);
					});
				};

				if (flickRight) finishExit({ x: 420, y: g.dy * 0.2 }, 3);
				else if (flickLeft) finishExit({ x: -420, y: g.dy * 0.2 }, 1);
				else if (flickUp) finishExit({ x: g.dx * 0.2, y: -520 }, 4);
				else {
					hintRef.current = null;
					setSwipeHint(null);
					Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: true, bounciness: 5 }).start();
				}
			},
		}),
	).current;

	const saveCardForm = async () => {
		if (!front.trim() || !back.trim()) return;
		const now = new Date().toISOString();
		if (editingCard) {
			await saveFlashcard({
				...editingCard,
				deck: deck.trim() || "General",
				front: front.trim(),
				back: back.trim(),
				updatedAt: now,
			});
		} else {
			await saveFlashcard({
				id: makeId("fc"),
				deck: deck.trim() || "General",
				front: front.trim(),
				back: back.trim(),
				dueAt: now,
				intervalDays: 0,
				ease: 2.5,
				reps: 0,
				lapses: 0,
				updatedAt: now,
			});
		}
		setFront("");
		setBack("");
		setEditingCard(null);
		setAdding(false);
		await refresh();
		scheduleCloudSync();
		dialog.toast(editingCard ? "Flashcard updated" : "Flashcard saved locally", "success");
	};

	const openEditCard = (card: SyncFlashcard) => {
		setEditingCard(card);
		setDeck(card.deck);
		setFront(card.front);
		setBack(card.back);
		setAdding(true);
	};

	const removeCard = async (card: SyncFlashcard) => {
		const ok = await dialog.confirm({
			title: "Delete flashcard?",
			message: card.front,
			confirmLabel: "Delete",
			destructive: true,
		});
		if (!ok) return;
		await deleteFlashcard(card.id);
		await refresh();
		scheduleCloudSync();
		dialog.toast("Card deleted");
	};

	if (reviewing) {
		return (
			<View style={[styles.root, { backgroundColor: theme.background }]}>
				<View style={styles.reviewHeader}>
					<Text style={[styles.metaLabel, { color: theme.textMuted }]}>
						{dueCards.length} DUE
					</Text>
					<Pressable onPress={() => { setReviewing(false); setShowBack(false); }}>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Done</Text>
					</Pressable>
				</View>
				{!current ? (
					<Text style={[styles.empty, { color: theme.textMuted }]}>All caught up for now.</Text>
				) : (
					<View style={styles.reviewStage}>
						<Animated.View
							{...cardPan.panHandlers}
							style={{
								flex: 1,
								transform: [
									{ translateX: drag.x },
									{ translateY: drag.y },
									{
										rotate: drag.x.interpolate({
											inputRange: [-200, 0, 200],
											outputRange: ["-7deg", "0deg", "7deg"],
										}),
									},
								],
							}}
						>
							<Pressable
								style={[
									styles.reviewCard,
									{
										flex: 1,
										backgroundColor: theme.surface,
										borderColor:
											swipeHint === "good"
												? theme.success
												: swipeHint === "again"
													? theme.error
													: swipeHint === "easy"
														? theme.accent
														: theme.border,
										borderWidth: swipeHint ? 2 : 1,
									},
								]}
								onPress={() => {
									haptic.tap();
									setShowBack(true);
								}}
							>
								<ScrollView style={{ width: "100%" }} contentContainerStyle={styles.reviewScroll}>
									<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
										<Text style={[styles.deckLabel, { color: theme.textMuted }]}>{current.deck.toUpperCase()}</Text>
										{isLeech(current) && (
											<Text style={[styles.leechTag, { color: theme.warning, borderColor: theme.warning }]}>LEECH</Text>
										)}
									</View>
									<Text style={[styles.cardFront, { color: theme.text }]}>{current.front}</Text>
									{showBack ? (
										<View style={[styles.divider, { borderTopColor: theme.hairline }]}>
											<MarkdownText content={current.back} />
										</View>
									) : (
										<Text style={[styles.tapHint, { color: theme.textMuted }]}>Tap to reveal answer</Text>
									)}
								</ScrollView>
							</Pressable>
						</Animated.View>
						{showBack && (
							<Text style={[styles.swipeLegend, { color: theme.textMuted }]}>
								← Again  ·  ↑ Easy  ·  Good →
							</Text>
						)}
						{showBack && (
							<View style={styles.ratings}>
								{([
									[1, "Again", theme.error],
									[2, "Hard", theme.warning],
									[3, "Good", theme.success],
									[4, "Easy", theme.text],
								] as const).map(([r, label, color]) => (
									<Pressable
										key={r}
										style={[styles.rateBtn, { borderColor: color, backgroundColor: theme.surface }]}
										onPress={() => void rate(r)}
									>
										<Text style={[styles.rateLabel, { color }]}>{label}</Text>
										<Text style={[styles.rateHint, { color: theme.textMuted }]}>
											{formatInterval(reviewFlashcard(current, r).intervalDays)}
										</Text>
									</Pressable>
								))}
							</View>
						)}
					</View>
				)}
			</View>
		);
	}

	return (
		<View style={[styles.root, { backgroundColor: theme.background }]}>
			<View style={styles.toolbar}>
				<View style={{ flex: 1 }}>
					<Text style={[styles.metaLabel, { color: theme.textMuted }]}>
						{`${dueCards.length} due · ${cards.length} ${cards.length === 1 ? "card" : "cards"}`}
					</Text>
				</View>
				<Pressable
					style={({ pressed }) => [
						styles.addBtn,
						{ backgroundColor: theme.primaryBg, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] },
					]}
					onPress={() => {
						haptic.tap();
						setAdding(true);
					}}
				>
					<Plus color={theme.primaryFg} size={17} />
				</Pressable>
			</View>

			{reviewQueue.length > 0 && (
				<Pressable
					style={({ pressed }) => [
						styles.studyBtn,
						{
							backgroundColor: theme.primaryBg,
							borderColor: theme.hairline,
							opacity: pressed ? 0.82 : 1,
							transform: [{ scale: pressed ? 0.985 : 1 }],
						},
					]}
					onPress={() => {
						haptic.tap();
						setReviewing(true);
					}}
				>
					<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
						{deckFilter !== "__all__" && deckFilter !== "__due__"
							? `Study ${reviewQueue.length} due in ${deckFilter}`
							: `Study ${reviewQueue.length} due ${reviewQueue.length === 1 ? "card" : "cards"}`}
					</Text>
				</Pressable>
			)}

			{cards.length > 0 && (
				<View style={styles.filterSection}>
					<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Search color={theme.textMuted} size={14} />
						<TextInput
							value={searchQuery}
							onChangeText={setSearchQuery}
							placeholder="Search flashcards or decks…"
							placeholderTextColor={theme.textMuted}
							style={[styles.searchInput, { color: theme.text }]}
						/>
						{searchQuery.length > 0 && (
							<Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
								<X color={theme.textMuted} size={14} />
							</Pressable>
						)}
					</View>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.chipRow}
					>
						<Pressable
							onPress={() => {
								haptic.select();
								setDeckFilter("__all__");
							}}
							style={[
								styles.filterChip,
								{
									backgroundColor: deckFilter === "__all__" ? theme.primaryBg : theme.surface,
									borderColor: deckFilter === "__all__" ? theme.primaryBg : theme.hairline,
								},
							]}
						>
							<Text style={[styles.filterChipText, { color: deckFilter === "__all__" ? theme.primaryFg : theme.textMuted }]}>
								{`All (${cards.length})`}
							</Text>
						</Pressable>
						<Pressable
							onPress={() => {
								haptic.select();
								setDeckFilter("__due__");
							}}
							style={[
								styles.filterChip,
								{
									backgroundColor: deckFilter === "__due__" ? theme.primaryBg : theme.surface,
									borderColor: deckFilter === "__due__" ? theme.primaryBg : theme.hairline,
								},
							]}
						>
							<Text style={[styles.filterChipText, { color: deckFilter === "__due__" ? theme.primaryFg : theme.textMuted }]}>
								{`Due (${dueCards.length})`}
							</Text>
						</Pressable>
						{decks.map(([name, count]) => {
							const active = deckFilter === name;
							return (
								<Pressable
									key={name}
									onPress={() => {
										haptic.select();
										setDeckFilter(name);
									}}
									style={[
										styles.filterChip,
										{
											backgroundColor: active ? theme.primaryBg : theme.surface,
											borderColor: active ? theme.primaryBg : theme.hairline,
										},
									]}
								>
									<Text style={[styles.filterChipText, { color: active ? theme.primaryFg : theme.textMuted }]}>
										{`${name} (${count})`}
									</Text>
								</Pressable>
							);
						})}
					</ScrollView>
				</View>
			)}

			<FlatList
				data={filteredCards}
				keyExtractor={(c) => c.id}
				contentContainerStyle={styles.listContent}
				renderItem={({ item }) => (
					<Pressable
						onPress={() => openEditCard(item)}
						onLongPress={() => void removeCard(item)}
						style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
					>
						<View style={{ flex: 1 }}>
							<Text style={[styles.deckLabel, { color: theme.textMuted }]}>{item.deck.toUpperCase()}</Text>
							<Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={2}>{item.front}</Text>
							<Text style={[styles.rowMeta, { color: theme.textMuted }]}>
								{Date.parse(item.dueAt) <= Date.now() ? "Due now" : `In ${formatInterval(item.intervalDays)}`}
							</Text>
						</View>
						<Pressable onPress={() => void removeCard(item)} hitSlop={10}>
							<Trash2 color={theme.textMuted} size={15} />
						</Pressable>
					</Pressable>
				)}
				ListEmptyComponent={
					<Text style={[styles.empty, { color: theme.textMuted }]}>
						{cards.length > 0 ? "No flashcards match this filter." : "Tap + to create your first offline flashcard."}
					</Text>
				}
			/>

			<Modal visible={adding} transparent animationType="fade" onRequestClose={() => { setAdding(false); setEditingCard(null); }}>
				<KeyboardAvoidingView style={styles.modalBg} behavior={Platform.OS === "ios" ? "padding" : "height"}>
					<Pressable style={styles.modalBackdropInner} onPress={() => { setAdding(false); setEditingCard(null); }}>
						<Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
							<View style={styles.modalHeader}>
								<Text style={[styles.modalTitle, { color: theme.text }]}>
									{editingCard ? "Edit Flashcard" : "New Flashcard"}
								</Text>
								<Pressable onPress={() => { setAdding(false); setEditingCard(null); }}><X color={theme.textMuted} size={18} /></Pressable>
							</View>
							<TextInput
								value={deck}
								onChangeText={setDeck}
								placeholder="Deck"
								placeholderTextColor={theme.textMuted}
								style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
							/>
							<TextInput
								value={front}
								onChangeText={setFront}
								placeholder="Front (question)"
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text, minHeight: 64 }]}
							/>
							<TextInput
								value={back}
								onChangeText={setBack}
								placeholder="Back (answer — supports Markdown & math)"
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text, minHeight: 72 }]}
							/>
							<Pressable style={[styles.saveBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void saveCardForm()}>
								<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
									{editingCard ? "Update card" : "Save card"}
								</Text>
							</Pressable>
						</Pressable>
					</Pressable>
				</KeyboardAvoidingView>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14, paddingBottom: 10 },
	reviewHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
	metaLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
	addBtn: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	studyBtn: { marginHorizontal: 14, marginBottom: 10, borderRadius: 10, borderWidth: 1, paddingVertical: 12, alignItems: "center" },
	filterSection: { gap: 8, marginBottom: 10 },
	searchBox: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 14, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, height: 38 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	chipRow: { paddingHorizontal: 14, gap: 6 },
	filterChip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
	filterChipText: { fontSize: 11, fontWeight: "600" },
	listContent: { paddingHorizontal: 14, paddingBottom: 20, gap: 8 },
	row: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, padding: 12 },
	deckLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	rowTitle: { fontSize: 14, fontWeight: "600", marginTop: 2 },
	rowMeta: { fontSize: 11, marginTop: 2 },
	empty: { textAlign: "center", marginTop: 48, fontSize: 14 },
	reviewStage: { flex: 1, padding: 16, justifyContent: "center", gap: 16 },
	reviewCard: { flex: 1, borderWidth: 1, borderRadius: 14, overflow: "hidden" },
	leechTag: { fontSize: 9, fontWeight: "700", borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, letterSpacing: 0.8 },
	swipeLegend: { textAlign: "center", fontSize: 11, fontWeight: "500" },
	reviewScroll: { padding: 22, alignItems: "center", gap: 12 },
	cardFront: { fontSize: 19, fontWeight: "600", textAlign: "center", lineHeight: 27 },
	divider: { width: "100%", borderTopWidth: 1, paddingTop: 14, marginTop: 6 },
	tapHint: { fontSize: 12, marginTop: 10 },
	ratings: { flexDirection: "row", gap: 8 },
	rateBtn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 10, alignItems: "center", gap: 2 },
	rateLabel: { fontSize: 13, fontWeight: "600" },
	rateHint: { fontSize: 10 },
	modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)" },
	modalBackdropInner: { flex: 1, justifyContent: "center", padding: 20 },
	modalCard: { borderRadius: 14, borderWidth: 1, padding: 18, gap: 10 },
	modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
	modalTitle: { fontSize: 16, fontWeight: "600" },
	input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
	saveBtn: { paddingVertical: 11, borderRadius: 8, alignItems: "center" },
});
