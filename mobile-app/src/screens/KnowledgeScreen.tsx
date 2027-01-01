import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	FlatList,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import { BookOpen, FilePlus2, Network, Plus, Search, Sparkles, Trash2, X } from "lucide-react-native";
import {
	deleteNote,
	listGraphChains,
	listGraphNodes,
	listNotes,
	listTopics,
	subscribeStoreChanges,
	upsertNote,
	upsertTopic,
} from "../db/store";
import { scheduleCloudSync } from "../lib/convex-auth";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { GraphScreen } from "./GraphScreen";
import type { SyncGraphChain, SyncGraphNode, SyncNote, SyncTopic } from "../types";

export function KnowledgeScreen({
	onStartLearnPrompt,
	onSubTabChange,
}: {
	onStartLearnPrompt?: (prompt: string, mode?: "teach" | "practice") => void;
	onSubTabChange?: (subTab: "notes" | "graph") => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [subTab, setSubTab] = useState<"notes" | "graph">("notes");
	const updateSubTab = (next: "notes" | "graph") => {
		setSubTab(next);
		onSubTabChange?.(next);
	};
	const [topics, setTopics] = useState<SyncTopic[]>([]);
	const [notes, setNotes] = useState<SyncNote[]>([]);
	const [nodes, setNodes] = useState<SyncGraphNode[]>([]);
	const [chains, setChains] = useState<SyncGraphChain[]>([]);
	const [topicFilter, setTopicFilter] = useState<string>("all");
	const [query, setQuery] = useState("");
	const [editingNote, setEditingNote] = useState<SyncNote | null>(null);
	const [noteTitle, setNoteTitle] = useState("");
	const [noteContent, setNoteContent] = useState("");
	const [noteTopicId, setNoteTopicId] = useState<string | undefined>(undefined);
	const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
	const [addingTopic, setAddingTopic] = useState(false);
	const [newTopicName, setNewTopicName] = useState("");
	const autosaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const refresh = useCallback(async () => {
		const [t, n, gn, gc] = await Promise.all([
			listTopics(),
			listNotes(),
			listGraphNodes(),
			listGraphChains(),
		]);
		setTopics(t);
		setNotes(n);
		setNodes(gn);
		setChains(gc);
	}, []);

	useEffect(() => {
		void refresh();
		return subscribeStoreChanges((area) => {
			if (area === "knowledge" || area === "graph" || area === "sync") {
				void refresh();
			}
		});
	}, [refresh]);

	const filteredNotes = useMemo(() => {
		const q = query.trim().toLowerCase();
		return notes.filter((n) => {
			if (topicFilter !== "all" && n.topicId !== topicFilter) return false;
			if (!q) return true;
			return n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q);
		});
	}, [notes, topicFilter, query]);

	const openNewNote = async () => {
		const created = await upsertNote({
			title: "Untitled Note",
			content: "",
			topicId: topicFilter !== "all" ? topicFilter : undefined,
		});
		scheduleCloudSync();
		await refresh();
		setEditingNote(created);
		setNoteTitle(created.title);
		setNoteContent(created.content);
		setNoteTopicId(created.topicId);
		setSaveStatus("saved");
	};

	const openNote = (n: SyncNote) => {
		setEditingNote(n);
		setNoteTitle(n.title);
		setNoteContent(n.content);
		setNoteTopicId(n.topicId);
		setSaveStatus("saved");
	};

	const scheduleAutosave = (nextTitle: string, nextContent: string, nextTopicId?: string) => {
		if (!editingNote) return;
		setSaveStatus("saving");
		if (autosaveRef.current) clearTimeout(autosaveRef.current);
		autosaveRef.current = setTimeout(async () => {
			const updated = await upsertNote({
				id: editingNote.id,
				topicId: nextTopicId,
				title: nextTitle,
				content: nextContent,
				linkedNodeIds: editingNote.linkedNodeIds,
				linkedChatIds: editingNote.linkedChatIds,
			});
			setEditingNote(updated);
			setSaveStatus("saved");
			scheduleCloudSync();
		}, 450);
	};

	const createTopic = async () => {
		if (!newTopicName.trim()) return;
		await upsertTopic({ name: newTopicName.trim() });
		setNewTopicName("");
		setAddingTopic(false);
		scheduleCloudSync();
		await refresh();
		dialog.toast("Knowledge space created", "success");
	};

	const removeNote = async (n: SyncNote) => {
		const ok = await dialog.confirm({
			title: "Delete note?",
			message: `Remove “${n.title}”?`,
			confirmLabel: "Delete",
			destructive: true,
		});
		if (!ok) return;
		await deleteNote(n.id);
		if (editingNote?.id === n.id) setEditingNote(null);
		scheduleCloudSync();
		await refresh();
	};

	return (
		<View style={[styles.root, { backgroundColor: theme.background }]}>
			<View style={styles.segmentRow}>
				<Pressable
					onPress={() => updateSubTab("notes")}
					style={[
						styles.segmentBtn,
						{
							backgroundColor: subTab === "notes" ? theme.primaryBg : theme.surface,
							borderColor: subTab === "notes" ? theme.primaryBg : theme.hairline,
						},
					]}
				>
					<BookOpen color={subTab === "notes" ? theme.primaryFg : theme.textMuted} size={14} />
					<Text style={{ color: subTab === "notes" ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>
						Notes ({notes.length})
					</Text>
				</Pressable>
				<Pressable
					onPress={() => updateSubTab("graph")}
					style={[
						styles.segmentBtn,
						{
							backgroundColor: subTab === "graph" ? theme.primaryBg : theme.surface,
							borderColor: subTab === "graph" ? theme.primaryBg : theme.hairline,
						},
					]}
				>
					<Network color={subTab === "graph" ? theme.primaryFg : theme.textMuted} size={14} />
					<Text style={{ color: subTab === "graph" ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>
						Graph ({nodes.length})
					</Text>
				</Pressable>
			</View>

			{subTab === "graph" ? (
				<GraphScreen onGraphChange={() => void refresh()} />
			) : (
				<View style={{ flex: 1 }}>
					<View style={styles.toolbar}>
						<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Search color={theme.textMuted} size={14} />
							<TextInput
								value={query}
								onChangeText={setQuery}
								placeholder="Search notes…"
								placeholderTextColor={theme.textMuted}
								style={[styles.searchInput, { color: theme.text }]}
							/>
							{query.length > 0 && (
								<Pressable onPress={() => setQuery("")} hitSlop={8}>
									<X color={theme.textMuted} size={14} />
								</Pressable>
							)}
						</View>
						<Pressable
							onPress={() => setAddingTopic(true)}
							style={[styles.iconAction, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
							accessibilityLabel="Create topic"
						>
							<Plus color={theme.text} size={16} />
						</Pressable>
						<Pressable
							onPress={() => void openNewNote()}
							style={[styles.iconAction, { backgroundColor: theme.primaryBg, borderColor: theme.primaryBg }]}
							accessibilityLabel="Create note"
						>
							<FilePlus2 color={theme.primaryFg} size={16} />
						</Pressable>
					</View>

					{topics.length > 0 ? (
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							style={{ maxHeight: 40, marginBottom: 8 }}
							contentContainerStyle={{ paddingHorizontal: 14, gap: 6, alignItems: "center" }}
						>
							<Pressable
								onPress={() => setTopicFilter("all")}
								style={[
									styles.topicChip,
									{
										backgroundColor: topicFilter === "all" ? theme.surfaceAlt : theme.surface,
										borderColor: topicFilter === "all" ? theme.text : theme.hairline,
									},
								]}
							>
								<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>All</Text>
							</Pressable>
							{topics.map((t) => (
								<Pressable
									key={t.id}
									onPress={() => setTopicFilter(t.id)}
									style={[
										styles.topicChip,
										{
											backgroundColor: topicFilter === t.id ? theme.surfaceAlt : theme.surface,
											borderColor: topicFilter === t.id ? theme.text : theme.hairline,
										},
									]}
								>
									<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>{t.name}</Text>
								</Pressable>
							))}
						</ScrollView>
					) : null}

					<FlatList
						data={filteredNotes}
						keyExtractor={(item) => item.id}
						contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 24, gap: 10 }}
						ListEmptyComponent={
							<View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
								<Text style={{ color: theme.text, fontSize: 15, fontWeight: "600" }}>Your knowledge starts here.</Text>
								<Text style={{ color: theme.textMuted, fontSize: 12, textAlign: "center" }}>
									Create your first note or organise concepts by topic.
								</Text>
								<Pressable
									onPress={() => void openNewNote()}
									style={[styles.primaryCta, { backgroundColor: theme.primaryBg }]}
								>
									<Text style={{ color: theme.primaryFg, fontSize: 13, fontWeight: "600" }}>Create your first note</Text>
								</Pressable>
							</View>
						}
						renderItem={({ item }) => {
							const topic = topics.find((t) => t.id === item.topicId);
							return (
								<Pressable
									onPress={() => openNote(item)}
									style={[styles.noteCard, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
								>
									<View style={styles.noteTop}>
										<Text style={[styles.noteTitle, { color: theme.text }]} numberOfLines={1}>
											{item.title}
										</Text>
										<Pressable onPress={() => void removeNote(item)} hitSlop={8}>
											<Trash2 color={theme.textMuted} size={14} />
										</Pressable>
									</View>
									<Text style={{ color: theme.textMuted, fontSize: 12 }} numberOfLines={2}>
										{item.content || "Tap to write Markdown or LaTeX notes…"}
									</Text>
									<View style={styles.noteFooter}>
										<Text style={{ color: theme.textMuted, fontSize: 10 }}>
											{topic ? topic.name : "Unfiled"}
										</Text>
										<Text style={{ color: theme.textMuted, fontSize: 10 }}>
											{new Date(item.updatedAt).toLocaleDateString()}
										</Text>
									</View>
								</Pressable>
							);
						}}
					/>
				</View>
			)}

			{/* Note Editor Modal */}
			<Modal visible={Boolean(editingNote)} animationType="slide" onRequestClose={() => setEditingNote(null)}>
				<View style={[styles.editorRoot, { backgroundColor: theme.background }]}>
					<View style={[styles.editorHeader, { borderBottomColor: theme.hairline }]}>
						<Pressable onPress={() => setEditingNote(null)} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
						<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>
							{saveStatus === "saving" ? "SAVING…" : "SAVED"}
						</Text>
						{onStartLearnPrompt ? (
							<Pressable
								onPress={() => {
									const prompt = `Teach and test me on my note "${noteTitle}":\n\n${noteContent.slice(0, 1200)}`;
									setEditingNote(null);
									onStartLearnPrompt(prompt, "teach");
								}}
								style={[styles.learnBtn, { backgroundColor: theme.primaryBg }]}
							>
								<Sparkles color={theme.primaryFg} size={13} />
								<Text style={{ color: theme.primaryFg, fontSize: 11, fontWeight: "600" }}>Learn</Text>
							</Pressable>
						) : (
							<View style={{ width: 20 }} />
						)}
					</View>

					{topics.length > 0 ? (
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							style={{ maxHeight: 42 }}
							contentContainerStyle={{ paddingHorizontal: 16, gap: 6, alignItems: "center" }}
						>
							{topics.map((t) => (
								<Pressable
									key={t.id}
									onPress={() => {
										const nextTid = noteTopicId === t.id ? undefined : t.id;
										setNoteTopicId(nextTid);
										scheduleAutosave(noteTitle, noteContent, nextTid);
									}}
									style={[
										styles.topicChip,
										{
											backgroundColor: noteTopicId === t.id ? theme.primaryBg : theme.surface,
											borderColor: noteTopicId === t.id ? theme.primaryBg : theme.hairline,
										},
									]}
								>
									<Text style={{ color: noteTopicId === t.id ? theme.primaryFg : theme.text, fontSize: 11 }}>
										{t.name}
									</Text>
								</Pressable>
							))}
						</ScrollView>
					) : null}

					<TextInput
						value={noteTitle}
						onChangeText={(t) => {
							setNoteTitle(t);
							scheduleAutosave(t, noteContent, noteTopicId);
						}}
						placeholder="Note title…"
						placeholderTextColor={theme.textMuted}
						style={[styles.editorTitle, { color: theme.text }]}
					/>
					<TextInput
						value={noteContent}
						onChangeText={(c) => {
							setNoteContent(c);
							scheduleAutosave(noteTitle, c, noteTopicId);
						}}
						placeholder="Write Markdown and $LaTeX$ notes… Autosaves automatically."
						placeholderTextColor={theme.textMuted}
						multiline
						textAlignVertical="top"
						style={[styles.editorBody, { color: theme.text }]}
					/>
				</View>
			</Modal>

			{/* Add Topic Modal */}
			<Modal visible={addingTopic} transparent animationType="fade" onRequestClose={() => setAddingTopic(false)}>
				<Pressable style={styles.modalBackdrop} onPress={() => setAddingTopic(false)}>
					<Pressable
						style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<Text style={{ color: theme.text, fontSize: 16, fontWeight: "700" }}>New Knowledge Topic</Text>
						<TextInput
							value={newTopicName}
							onChangeText={setNewTopicName}
							placeholder="e.g. Linear Algebra, Physics"
							placeholderTextColor={theme.textMuted}
							style={[styles.modalInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
						/>
						<Pressable
							onPress={() => void createTopic()}
							style={[styles.primaryCta, { backgroundColor: theme.primaryBg, alignSelf: "stretch", alignItems: "center" }]}
						>
							<Text style={{ color: theme.primaryFg, fontSize: 13, fontWeight: "600" }}>Create Topic</Text>
						</Pressable>
					</Pressable>
				</Pressable>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	segmentRow: { flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
	segmentBtn: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 6,
		paddingVertical: 9,
		borderRadius: 10,
		borderWidth: 1,
	},
	toolbar: { flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingVertical: 8, alignItems: "center" },
	searchBox: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		paddingHorizontal: 10,
		height: 38,
		borderRadius: 10,
		borderWidth: 1,
	},
	searchInput: { flex: 1, fontSize: 13 },
	iconAction: {
		width: 38,
		height: 38,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
	topicChip: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 99, borderWidth: 1 },
	emptyCard: {
		marginTop: 24,
		padding: 22,
		borderRadius: 14,
		borderWidth: 1,
		alignItems: "center",
		gap: 10,
	},
	primaryCta: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
	noteCard: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 6 },
	noteTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	noteTitle: { fontSize: 14, fontWeight: "600", flex: 1 },
	noteFooter: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
	editorRoot: { flex: 1, paddingTop: 44 },
	editorHeader: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	learnBtn: {
		flexDirection: "row",
		alignItems: "center",
		gap: 5,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
	},
	editorTitle: { fontSize: 20, fontWeight: "700", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
	editorBody: { flex: 1, fontSize: 15, lineHeight: 22, paddingHorizontal: 16, paddingBottom: 32 },
	modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 },
	modalCard: { borderRadius: 14, borderWidth: 1, padding: 18, gap: 12 },
	modalInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
});
