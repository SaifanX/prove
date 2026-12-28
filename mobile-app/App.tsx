import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
	ArrowUp,
	Dumbbell,
	Flame,
	Layers,
	MoreHorizontal,
	PanelLeftClose,
	PanelLeftOpen,
	Plus,
	Search,
	Settings,
	Waypoints,
	X,
} from "lucide-react-native";
import { ThemeProvider, useTheme } from "./src/theme/themes";
import { DialogProvider, useDialog } from "./src/components/DialogProvider";
import { LhMark } from "./src/components/LhMark";
import { InteractiveGraph } from "./src/components/InteractiveGraph";
import { ChatScreen } from "./src/screens/ChatScreen";
import { GraphScreen } from "./src/screens/GraphScreen";
import { FlashcardsScreen } from "./src/screens/FlashcardsScreen";
import { StudyScreen } from "./src/screens/StudyScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { loadSyncConfig } from "./src/lib/secure-config";
import { syncWithDesktop } from "./src/lib/sync";
import { addMessage, createChat, deleteChat, getStudyActivityDates, listChats, listGraphChains, listGraphNodes, renameChat } from "./src/db/store";
import type { SyncChat, SyncGraphChain, SyncGraphNode } from "./src/types";

type ViewMode = "home" | "chat" | "graph" | "flashcards" | "study" | "settings";

function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function DesktopStyleShell() {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [graphSheetOpen, setGraphSheetOpen] = useState(false);
	const [view, setView] = useState<ViewMode>("home");
	const [chats, setChats] = useState<SyncChat[]>([]);
	const [nodes, setNodes] = useState<SyncGraphNode[]>([]);
	const [chains, setChains] = useState<SyncGraphChain[]>([]);
	const [activeChatId, setActiveChatId] = useState<string | null>(null);
	const [draftKind, setDraftKind] = useState<"teach" | "practice">("teach");
	const [query, setQuery] = useState("");
	const [homePrompt, setHomePrompt] = useState("");
	const [selectedHomeNode, setSelectedHomeNode] = useState<SyncGraphNode | null>(null);
	const [streak, setStreak] = useState(0);
	const didAutoSyncRef = useRef(false);

	const refreshAll = useCallback(async () => {
		const [loadedChats, loadedNodes, loadedChains, dates] = await Promise.all([
			listChats(),
			listGraphNodes(),
			listGraphChains(),
			getStudyActivityDates(),
		]);
		setChats(loadedChats);
		setNodes(loadedNodes);
		setChains(loadedChains);
		const activeDays = new Set(
			dates
				.map((iso) => new Date(iso))
				.filter((d) => !Number.isNaN(d.getTime()))
				.map(dateKey),
		);
		let count = 0;
		const today = new Date();
		for (let i = 0; i < 60; i++) {
			const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
			const k = dateKey(d);
			if (i === 0 && !activeDays.has(k)) continue;
			if (activeDays.has(k)) count += 1;
			else break;
		}
		setStreak(count);
	}, []);

	// Load once on mount (fast startup — no reload on every drawer toggle or tab change)
	useEffect(() => {
		void refreshAll();
	}, [refreshAll]);

	// Run auto-sync at most ONCE per app launch if already paired
	useEffect(() => {
		if (didAutoSyncRef.current) return;
		didAutoSyncRef.current = true;
		void (async () => {
			try {
				const cfg = await loadSyncConfig();
				if (cfg.deviceToken && cfg.serverUrl) {
					const res = await syncWithDesktop(cfg.serverUrl, cfg.deviceToken);
					await refreshAll();
					if (res.pulledChats > 0 || res.pulledNodes > 0 || res.pulledCards > 0) {
						dialog.toast(`Auto-synced ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`, "success");
					}
				}
			} catch {
				// Offline or away from laptop: silent local-first mode
			}
		})();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const openNewSession = async (kind: "teach" | "practice", initialText?: string) => {
		const clean = initialText?.trim();
		setDrawerOpen(false);
		setDraftKind(kind);
		if (!clean) {
			// Just open an empty draft — do NOT write a blank row to SQLite yet!
			setActiveChatId(null);
			setView("chat");
			return;
		}
		const created = await createChat(clean.slice(0, 42), kind);
		await addMessage(created.id, { role: "user", text: clean });
		await refreshAll();
		setHomePrompt("");
		setActiveChatId(created.id);
		setView("chat");
	};

	const openSessionMenu = (chat: SyncChat) => {
		dialog.actionSheet({
			title: chat.title,
			subtitle: `${chat.kind === "practice" ? "Practice" : "Teaching"} · ${new Date(chat.updatedAt).toLocaleDateString()}`,
			actions: [
				{
					label: "Rename session",
					onPress: async () => {
						const next = await dialog.prompt({
							title: "Rename session",
							initialValue: chat.title,
							placeholder: "Session title",
							confirmLabel: "Rename",
						});
						if (next && next.trim()) {
							await renameChat(chat.id, next.trim());
							await refreshAll();
							dialog.toast("Session renamed", "success");
						}
					},
				},
				{
					label: "Delete session",
					destructive: true,
					onPress: async () => {
						const ok = await dialog.confirm({
							title: "Delete session?",
							message: `“${chat.title}” and all its local messages will be deleted.`,
							confirmLabel: "Delete",
							destructive: true,
						});
						if (ok) {
							await deleteChat(chat.id);
							if (activeChatId === chat.id) {
								setActiveChatId(null);
								setView("home");
							}
							await refreshAll();
							dialog.toast("Session deleted");
						}
					},
				},
			],
		});
	};

	const filteredChats = useMemo(
		() => chats.filter((c) => !query.trim() || c.title.toLowerCase().includes(query.trim().toLowerCase())),
		[chats, query],
	);
	const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

	const headerTitle =
		view === "chat"
			? activeChat?.title ?? (draftKind === "practice" ? "Practice" : "New Lesson")
			: view === "graph"
				? "Knowledge Graph"
				: view === "flashcards"
					? "Flashcards"
					: view === "study"
						? "Study & Timer"
						: view === "settings"
							? "Settings"
							: "LearnHarness";

	return (
		<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
			<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />

			{/* Minimal Desktop-style Top Bar */}
			<View style={[styles.topBar, { borderBottomColor: view === "home" ? "transparent" : theme.hairline, backgroundColor: theme.background }]}>
				<Pressable onPress={() => setDrawerOpen(true)} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Open sidebar">
					<PanelLeftOpen color={theme.text} size={20} />
				</Pressable>
				<Text style={[styles.topTitle, { color: theme.text }]} numberOfLines={1}>
					{headerTitle}
				</Text>
				{view === "chat" && activeChat ? (
					<Pressable
						onPress={() => setGraphSheetOpen(true)}
						style={[styles.chip, { borderColor: theme.border, backgroundColor: theme.surface }]}
					>
						<Waypoints color={theme.textMuted} size={12} />
						<Text style={[styles.chipText, { color: theme.textMuted }]}>GRAPH</Text>
					</Pressable>
				) : view === "home" ? (
					<View style={[styles.chip, { borderColor: theme.hairline, backgroundColor: theme.surface }]}>
						<Text style={[styles.chipText, { color: theme.textMuted }]}>{nodes.length} NODES</Text>
					</View>
				) : (
					<Pressable onPress={() => void openNewSession("teach")} style={styles.iconBtn} hitSlop={8}>
						<Plus color={theme.textMuted} size={20} />
					</Pressable>
				)}
			</View>

			{/* Main Content */}
			<View style={styles.body}>
				{view === "chat" ? (
					<ChatScreen
						chatId={activeChatId}
						draftKind={draftKind}
						onCreated={(newId) => setActiveChatId(newId)}
						onTitleChange={() => void refreshAll()}
					/>
				) : view === "graph" ? (
					<GraphScreen />
				) : view === "flashcards" ? (
					<FlashcardsScreen />
				) : view === "study" ? (
					<StudyScreen />
				) : view === "settings" ? (
					<SettingsScreen />
				) : (
					/* Desktop LearnHarness Home: Live Node Graph Canvas + Floating Bottom Composer */
					<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
						<View style={{ flex: 1 }}>
							<InteractiveGraph
								nodes={nodes}
								chains={chains}
								selectedId={selectedHomeNode?.id}
								onSelectNode={(n) => setSelectedHomeNode((prev) => (prev?.id === n.id ? null : n))}
								height="100%"
							/>

							{selectedHomeNode && (
								<View style={[styles.homeNodeCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
									<View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
										<Text style={[styles.homeNodeTitle, { color: theme.text }]} numberOfLines={1}>
											{selectedHomeNode.name}
										</Text>
										<Pressable onPress={() => setSelectedHomeNode(null)} hitSlop={8}>
											<X color={theme.textMuted} size={15} />
										</Pressable>
									</View>
									<Text style={[styles.homeNodeBody, { color: theme.textMuted }]} numberOfLines={3}>
										{selectedHomeNode.statement}
									</Text>
									<Pressable
										onPress={() => {
											setSelectedHomeNode(null);
											setView("graph");
										}}
										style={[styles.homeNodeLink, { borderColor: theme.hairline }]}
									>
										<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>Open in Graph</Text>
									</Pressable>
								</View>
							)}

							{nodes.length === 0 && (
								<View style={styles.emptyGraphOverlay} pointerEvents="none">
									<LhMark size={44} primary={theme.text} muted={theme.textMuted} />
									<Text style={[styles.emptyGraphTitle, { color: theme.text }]}>Your knowledge graph lives here</Text>
									<Text style={[styles.emptyGraphSub, { color: theme.textMuted }]}>
										Start a lesson below, or pair with Desktop in Settings to sync your graph.
									</Text>
								</View>
							)}
						</View>

						{/* Floating Desktop-Style Composer Pill */}
						<View style={styles.homeComposerWrap}>
							<View style={[styles.homeComposer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
								<TextInput
									value={homePrompt}
									onChangeText={setHomePrompt}
									placeholder="What do you want to understand?"
									placeholderTextColor={theme.textMuted}
									onSubmitEditing={() => {
										if (homePrompt.trim()) void openNewSession("teach", homePrompt);
									}}
									style={[styles.homeInput, { color: theme.text }]}
								/>
								<Pressable
									onPress={() => void openNewSession("teach", homePrompt)}
									style={[
										styles.homeSend,
										{ backgroundColor: homePrompt.trim() ? theme.primaryBg : theme.hairline },
									]}
								>
									<ArrowUp color={homePrompt.trim() ? theme.primaryFg : theme.textMuted} size={16} />
								</Pressable>
							</View>
						</View>
					</KeyboardAvoidingView>
				)}
			</View>

			{/* In-Chat Live Node Graph Sheet */}
			<Modal visible={graphSheetOpen} animationType="slide" onRequestClose={() => setGraphSheetOpen(false)}>
				<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
					<View style={[styles.topBar, { borderBottomColor: theme.hairline }]}>
						<Text style={[styles.topTitle, { color: theme.text, marginLeft: 8 }]}>Knowledge Graph</Text>
						<Pressable onPress={() => setGraphSheetOpen(false)} style={styles.iconBtn} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>
					<GraphScreen />
				</SafeAreaView>
			</Modal>

			{/* Left Slide-Out Sidebar Drawer */}
			<Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
				<Pressable style={styles.drawerBackdrop} onPress={() => setDrawerOpen(false)}>
					<Animated.View
						style={[styles.drawer, { backgroundColor: theme.background, borderRightColor: theme.border }]}
						onStartShouldSetResponder={() => true}
					>
						<SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
							<View style={styles.drawerHeader}>
								<Pressable
									style={styles.brandRow}
									onPress={() => {
										setView("home");
										setDrawerOpen(false);
									}}
								>
									<LhMark size={24} primary={theme.text} muted={theme.textMuted} />
									<Text style={[styles.brandText, { color: theme.text }]}>LearnHarness</Text>
								</Pressable>
								<Pressable onPress={() => setDrawerOpen(false)} style={styles.iconBtn} hitSlop={8}>
									<PanelLeftClose color={theme.textMuted} size={18} />
								</Pressable>
							</View>

							<View style={styles.doorGroup}>
								<Pressable style={styles.doorBtn} onPress={() => void openNewSession("teach")}>
									<Plus color={theme.textMuted} size={14} />
									<Text style={[styles.doorLabel, { color: theme.textMuted }]}>TEACHING</Text>
								</Pressable>
								<Pressable style={styles.doorBtn} onPress={() => void openNewSession("practice")}>
									<Dumbbell color={theme.textMuted} size={14} />
									<Text style={[styles.doorLabel, { color: theme.textMuted }]}>PRACTICE</Text>
								</Pressable>
								<Pressable
									style={[styles.doorBtn, view === "graph" && { backgroundColor: theme.surfaceAlt }]}
									onPress={() => { setView("graph"); setDrawerOpen(false); }}
								>
									<Waypoints color={view === "graph" ? theme.text : theme.textMuted} size={14} />
									<Text style={[styles.doorLabel, { color: view === "graph" ? theme.text : theme.textMuted }]}>KNOWLEDGE GRAPH</Text>
								</Pressable>
								<Pressable
									style={[styles.doorBtn, view === "flashcards" && { backgroundColor: theme.surfaceAlt }]}
									onPress={() => { setView("flashcards"); setDrawerOpen(false); }}
								>
									<Layers color={view === "flashcards" ? theme.text : theme.textMuted} size={14} />
									<Text style={[styles.doorLabel, { color: view === "flashcards" ? theme.text : theme.textMuted }]}>FLASHCARDS</Text>
								</Pressable>
							</View>

							<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
								<Search color={theme.textMuted} size={13} />
								<TextInput
									value={query}
									onChangeText={setQuery}
									placeholder="Search sessions…"
									placeholderTextColor={theme.textMuted}
									style={[styles.searchInput, { color: theme.text }]}
								/>
							</View>

							<ScrollView style={{ flex: 1, marginTop: 8 }} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }}>
								{filteredChats.length === 0 ? (
									<Text style={[styles.emptySessions, { color: theme.textMuted }]}>No sessions yet</Text>
								) : (
									filteredChats.map((c) => {
										const active = view === "chat" && activeChatId === c.id;
										return (
											<Pressable
												key={c.id}
												onPress={() => {
													setActiveChatId(c.id);
													setView("chat");
													setDrawerOpen(false);
												}}
												onLongPress={() => openSessionMenu(c)}
												style={[styles.sessionRow, active && { backgroundColor: theme.surfaceAlt }]}
											>
												<Text style={[styles.sessionTitle, { color: active ? theme.text : theme.textMuted }]} numberOfLines={1}>
													{c.title}
												</Text>
												<Pressable onPress={() => openSessionMenu(c)} hitSlop={8}>
													<MoreHorizontal color={theme.textMuted} size={15} />
												</Pressable>
											</Pressable>
										);
									})
								)}
							</ScrollView>

							<View style={[styles.drawerFooter, { borderTopColor: theme.hairline }]}>
								<Pressable
									style={styles.footerBtn}
									onPress={() => {
										setView("settings");
										setDrawerOpen(false);
									}}
								>
									<Settings color={view === "settings" ? theme.text : theme.textMuted} size={14} />
									<Text style={[styles.doorLabel, { color: view === "settings" ? theme.text : theme.textMuted }]}>SETTINGS</Text>
								</Pressable>
								<Pressable
									style={[styles.streakPill, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
									onPress={() => {
										setView("study");
										setDrawerOpen(false);
									}}
								>
									<Flame color={streak > 0 ? theme.warning : theme.textMuted} size={13} />
									<Text style={[styles.streakText, { color: theme.text }]}>{streak}</Text>
								</Pressable>
							</View>
						</SafeAreaView>
					</Animated.View>
				</Pressable>
			</Modal>
		</SafeAreaView>
	);
}

export default function App() {
	return (
		<SafeAreaProvider>
			<ThemeProvider>
				<DialogProvider>
					<DesktopStyleShell />
				</DialogProvider>
			</ThemeProvider>
		</SafeAreaProvider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	topBar: { height: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderBottomWidth: 1 },
	iconBtn: { width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	topTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
	chip: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4 },
	chipText: { fontSize: 10, fontWeight: "600", letterSpacing: 0.8 },
	body: { flex: 1 },
	emptyGraphOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
	emptyGraphTitle: { fontSize: 18, fontWeight: "600", textAlign: "center", marginTop: 4 },
	emptyGraphSub: { fontSize: 13, textAlign: "center", lineHeight: 19 },
	homeNodeCard: { position: "absolute", left: 14, right: 14, bottom: 12, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
	homeNodeTitle: { flex: 1, fontSize: 14, fontWeight: "600" },
	homeNodeBody: { fontSize: 12, lineHeight: 17 },
	homeNodeLink: { alignSelf: "flex-start", borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 5, marginTop: 2 },
	homeComposerWrap: { paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4 },
	homeComposer: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 16, paddingLeft: 14, paddingRight: 8, paddingVertical: 8 },
	homeInput: { flex: 1, fontSize: 15, paddingVertical: 4 },
	homeSend: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
	drawerBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.52)", flexDirection: "row" },
	drawer: { width: 280, maxWidth: "82%", height: "100%", borderRightWidth: 1 },
	drawerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 12 },
	brandRow: { flexDirection: "row", alignItems: "center", gap: 9 },
	brandText: { fontSize: 16, fontWeight: "600", letterSpacing: -0.2 },
	doorGroup: { paddingHorizontal: 10, gap: 2, marginBottom: 10 },
	doorBtn: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 9 },
	doorLabel: { fontSize: 11, fontWeight: "600", letterSpacing: 1.0 },
	searchBox: { flexDirection: "row", alignItems: "center", gap: 7, marginHorizontal: 12, borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, height: 34 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	emptySessions: { fontSize: 12, textAlign: "center", marginTop: 24 },
	sessionRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 9 },
	sessionTitle: { flex: 1, fontSize: 13 },
	drawerFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
	footerBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 6, paddingVertical: 6 },
	streakPill: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
	streakText: { fontSize: 12, fontWeight: "600" },
});
