import React, { useEffect, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Plus, Trash2, X } from "lucide-react-native";
import { deleteFlashcard, listFlashcards, makeId, saveFlashcard } from "../db/store";
import { formatInterval, reviewFlashcard, type Rating } from "../lib/fsrs";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { MarkdownText } from "../components/MarkdownText";
import type { SyncFlashcard } from "../types";

export function FlashcardsScreen({ onCardsChange }: { onCardsChange?: () => void }) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [cards, setCards] = useState<SyncFlashcard[]>([]);
	const [reviewing, setReviewing] = useState(false);
	const [showBack, setShowBack] = useState(false);
	const [adding, setAdding] = useState(false);
	const [deck, setDeck] = useState("General");
	const [front, setFront] = useState("");
	const [back, setBack] = useState("");

	const refresh = async () => {
		setCards(await listFlashcards());
		onCardsChange?.();
	};

	useEffect(() => {
		void refresh();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const dueCards = cards.filter((c) => Date.parse(c.dueAt) <= Date.now());
	const current = dueCards[0];

	const rate = async (rating: Rating) => {
		if (!current) return;
		await saveFlashcard(reviewFlashcard(current, rating));
		setShowBack(false);
		await refresh();
	};

	const createCard = async () => {
		if (!front.trim() || !back.trim()) return;
		const now = new Date().toISOString();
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
		setFront("");
		setBack("");
		setAdding(false);
		await refresh();
		dialog.toast("Flashcard saved locally", "success");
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
						<Pressable
							style={[styles.reviewCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
							onPress={() => setShowBack(true)}
						>
							<ScrollView style={{ width: "100%" }} contentContainerStyle={styles.reviewScroll}>
								<Text style={[styles.deckLabel, { color: theme.textMuted }]}>{current.deck.toUpperCase()}</Text>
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
						{dueCards.length} DUE · {cards.length} TOTAL · OFFLINE
					</Text>
				</View>
				<Pressable style={[styles.addBtn, { backgroundColor: theme.primaryBg }]} onPress={() => setAdding(true)}>
					<Plus color={theme.primaryFg} size={17} />
				</Pressable>
			</View>

			<Pressable
				disabled={dueCards.length === 0}
				style={[
					styles.studyBtn,
					{ backgroundColor: dueCards.length > 0 ? theme.primaryBg : theme.surface, borderColor: theme.hairline },
				]}
				onPress={() => setReviewing(true)}
			>
				<Text style={{ color: dueCards.length > 0 ? theme.primaryFg : theme.textMuted, fontWeight: "600", fontSize: 14 }}>
					{dueCards.length > 0 ? `Study ${dueCards.length} due cards` : "No cards due right now"}
				</Text>
			</Pressable>

			<FlatList
				data={cards}
				keyExtractor={(c) => c.id}
				contentContainerStyle={styles.listContent}
				renderItem={({ item }) => (
					<Pressable
						onLongPress={() => void removeCard(item)}
						style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
					>
						<View style={{ flex: 1 }}>
							<Text style={[styles.deckLabel, { color: theme.textMuted }]}>{item.deck.toUpperCase()}</Text>
							<Text style={[styles.rowTitle, { color: theme.text }]}>{item.front}</Text>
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
						Tap + to create your first offline flashcard.
					</Text>
				}
			/>

			<Modal visible={adding} transparent animationType="fade" onRequestClose={() => setAdding(false)}>
				<KeyboardAvoidingView style={styles.modalBg} behavior={Platform.OS === "ios" ? "padding" : "height"}>
					<Pressable style={styles.modalBackdropInner} onPress={() => setAdding(false)}>
						<Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
							<View style={styles.modalHeader}>
								<Text style={[styles.modalTitle, { color: theme.text }]}>New Flashcard</Text>
								<Pressable onPress={() => setAdding(false)}><X color={theme.textMuted} size={18} /></Pressable>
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
							<Pressable style={[styles.saveBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void createCard()}>
								<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>Save card</Text>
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
	studyBtn: { marginHorizontal: 14, marginBottom: 12, borderRadius: 10, borderWidth: 1, paddingVertical: 12, alignItems: "center" },
	listContent: { paddingHorizontal: 14, paddingBottom: 20, gap: 8 },
	row: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, padding: 12 },
	deckLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	rowTitle: { fontSize: 14, fontWeight: "600", marginTop: 2 },
	rowMeta: { fontSize: 11, marginTop: 2 },
	empty: { textAlign: "center", marginTop: 48, fontSize: 14 },
	reviewStage: { flex: 1, padding: 16, justifyContent: "center", gap: 16 },
	reviewCard: { maxHeight: "72%", borderWidth: 1, borderRadius: 14, overflow: "hidden" },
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
