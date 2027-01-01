import React, { useMemo, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
	Dumbbell,
	GraduationCap,
	MoreHorizontal,
	PanelLeftClose,
	Pin,
	Plus,
	Search,
	Settings,
	User,
	X,
} from "lucide-react-native";
import { LhMark } from "./LhMark";
import { ThreadListPrimitive } from "@assistant-ui/react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import type { CloudSyncSnapshot, ConvexSession } from "../lib/convex-auth";
import type { SyncChat } from "../types";

export interface ThreadSection {
	label: string;
	items: (SyncChat & { pinned?: boolean })[];
}

export function groupThreadsByDate(
	chats: (SyncChat & { pinned?: boolean })[],
	nowMs = Date.now(),
): ThreadSection[] {
	const pinned: (SyncChat & { pinned?: boolean })[] = [];
	const today: (SyncChat & { pinned?: boolean })[] = [];
	const yesterday: (SyncChat & { pinned?: boolean })[] = [];
	const week: (SyncChat & { pinned?: boolean })[] = [];
	const older: (SyncChat & { pinned?: boolean })[] = [];

	const now = new Date(nowMs);
	const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startYesterday = startToday - 86_400_000;
	const startWeek = startToday - 6 * 86_400_000;

	for (const c of chats) {
		if (c.pinned) {
			pinned.push(c);
			continue;
		}
		const ts = Date.parse(c.updatedAt) || 0;
		if (ts >= startToday) today.push(c);
		else if (ts >= startYesterday) yesterday.push(c);
		else if (ts >= startWeek) week.push(c);
		else older.push(c);
	}

	const sections: ThreadSection[] = [];
	if (pinned.length > 0) sections.push({ label: "Pinned", items: pinned });
	if (today.length > 0) sections.push({ label: "Today", items: today });
	if (yesterday.length > 0) sections.push({ label: "Yesterday", items: yesterday });
	if (week.length > 0) sections.push({ label: "Previous 7 days", items: week });
	if (older.length > 0) sections.push({ label: "Older", items: older });
	return sections;
}

/**
 * Assistant-UI styled ThreadListSidebar drawer native implementation:
 * - Prominent "+ New Thread" pill trigger
 * - Filter chips (All / Teach / Practice) + thread search
 * - Chronological day-grouped ThreadList with active pill highlight & inline actions
 * - Account + 6-state Sync Status + Settings footer rail
 */
export function AssistantThreadDrawer({
	visible,
	drawerWidth,
	drawerX,
	drawerBackdropOpacity,
	drawerClosePanHandlers,
	chats,
	activeChatId,
	isChatRoute,
	query,
	onQueryChange,
	session,
	cloudSync,
	onClose,
	onNewThread,
	onSelectChat,
	onOpenSessionMenu,
	onSyncPress,
	onOpenSettings,
}: {
	visible: boolean;
	drawerWidth: number;
	drawerX: Animated.Value;
	drawerBackdropOpacity: Animated.AnimatedInterpolation<string | number>;
	drawerClosePanHandlers: Record<string, unknown>;
	chats: (SyncChat & { pinned?: boolean })[];
	activeChatId: string | null;
	isChatRoute: boolean;
	query: string;
	onQueryChange: (q: string) => void;
	session: ConvexSession | null;
	cloudSync: CloudSyncSnapshot;
	onClose: () => void;
	onNewThread: () => void;
	onSelectChat: (chatId: string) => void;
	onOpenSessionMenu: (chat: SyncChat & { pinned?: boolean }) => void;
	onSyncPress: () => void;
	onOpenSettings: () => void;
}) {
	const { theme } = useTheme();
	const [kindFilter, setKindFilter] = useState<"all" | "teach" | "practice">("all");

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return chats.filter((c) => {
			if (kindFilter !== "all" && c.kind !== kindFilter) return false;
			if (!q) return true;
			return c.title.toLowerCase().includes(q);
		});
	}, [chats, kindFilter, query]);

	const sections = useMemo(() => groupThreadsByDate(filtered), [filtered]);

	if (!visible) return null;

	const syncColor =
		cloudSync.state === "failed"
			? theme.error
			: cloudSync.state === "conflict" ||
				  cloudSync.state === "offline" ||
				  cloudSync.state === "saved_local" ||
				  cloudSync.state === "syncing"
				? theme.warning
				: theme.success;

	return (
		<View style={StyleSheet.absoluteFill} pointerEvents="box-none" {...drawerClosePanHandlers}>
			<Animated.View style={[styles.backdrop, { opacity: drawerBackdropOpacity }]}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
			</Animated.View>

			<Animated.View
				style={[
					styles.drawer,
					{
						width: drawerWidth,
						backgroundColor: theme.background,
						borderRightColor: theme.border,
						transform: [{ translateX: drawerX }],
					},
				]}
			>
				<SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
				<ThreadListPrimitive.Root style={{ flex: 1 }}>
					{/* Sidebar Header (assistant-ui SidebarHeader rail) */}
					<View style={styles.header}>
						<View style={styles.brandRow}>
							<LhMark size={20} primary={theme.text} muted={theme.textMuted} />
							<Text style={[styles.brandText, { color: theme.text }]}>Prove</Text>
						</View>
						<Pressable
							onPress={onClose}
							style={styles.iconBtn}
							hitSlop={8}
							accessibilityRole="button"
							accessibilityLabel="Collapse sidebar"
						>
							<PanelLeftClose color={theme.textMuted} size={18} />
						</Pressable>
					</View>

					{/* Assistant-UI primary New Thread action */}
					<ThreadListPrimitive.New asChild>
						<Pressable
							onPress={() => haptic.tap()}
							style={({ pressed }) => [
								styles.newThreadBtn,
								{
									backgroundColor: theme.surface,
									borderColor: theme.border,
									opacity: pressed ? 0.8 : 1,
								},
							]}
						>
							<Plus color={theme.text} size={15} />
							<Text style={[styles.newThreadText, { color: theme.text }]}>New Thread</Text>
						</Pressable>
					</ThreadListPrimitive.New>

					{/* Thread Search + Segmented Kind Filter */}
					<View style={styles.filterBlock}>
						<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Search color={theme.textMuted} size={13} />
							<TextInput
								value={query}
								onChangeText={onQueryChange}
								placeholder="Search threads…"
								placeholderTextColor={theme.textMuted}
								style={[styles.searchInput, { color: theme.text }]}
							/>
							{query.length > 0 && (
								<Pressable onPress={() => onQueryChange("")} hitSlop={8}>
									<X color={theme.textMuted} size={13} />
								</Pressable>
							)}
						</View>

						<View style={[styles.filterPills, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							{(
								[
									{ id: "all", label: "All" },
									{ id: "teach", label: "Teach" },
									{ id: "practice", label: "Practice" },
								] as const
							).map(({ id, label }) => {
								const active = kindFilter === id;
								return (
									<Pressable
										key={id}
										onPress={() => {
											haptic.select();
											setKindFilter(id);
										}}
										style={[
											styles.filterPill,
											active && { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
										]}
									>
										<Text
											style={[
												styles.filterPillText,
												{ color: active ? theme.text : theme.textMuted, fontWeight: active ? "600" : "400" },
											]}
										>
											{label}
										</Text>
									</Pressable>
								);
							})}
						</View>
					</View>

					{/* Day-grouped ThreadList (assistant-ui ThreadList anatomy) */}
					<ScrollView style={{ flex: 1 }} contentContainerStyle={styles.listContent}>
						{sections.length === 0 ? (
							<View style={styles.emptyBox}>
								<Text style={[styles.emptyTitle, { color: theme.text }]}>
									{query.trim() ? "No matching threads" : "No threads yet"}
								</Text>
								<Text style={[styles.emptySub, { color: theme.textMuted }]}>
									{query.trim()
										? "Try another search term or filter."
										: "Start a new thread above to begin learning."}
								</Text>
							</View>
						) : (
							sections.map((sec) => (
								<View key={sec.label} style={styles.sectionBlock}>
									<Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
										{sec.label.toUpperCase()}
									</Text>
									{sec.items.map((c) => {
										const active = isChatRoute && activeChatId === c.id;
										const KindIcon = c.kind === "practice" ? Dumbbell : GraduationCap;
										return (
											<Pressable
												key={c.id}
												onPress={() => {
													haptic.select();
													onSelectChat(c.id);
												}}
												onLongPress={() => onOpenSessionMenu(c)}
												style={({ pressed }) => [
													styles.threadRow,
													active && { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline },
													!active && pressed && { backgroundColor: `${theme.surface}bb` },
												]}
											>
												<KindIcon
													color={active ? theme.text : theme.textMuted}
													size={13}
												/>
												<Text
													style={[
														styles.threadTitle,
														{ color: active ? theme.text : theme.textMuted, fontWeight: active ? "600" : "400" },
													]}
													numberOfLines={1}
												>
													{c.title}
												</Text>
												{c.pinned ? <Pin color={theme.textMuted} size={11} /> : null}
												<Pressable
													onPress={() => onOpenSessionMenu(c)}
													hitSlop={8}
													style={styles.moreBtn}
													accessibilityLabel={`Options for ${c.title}`}
												>
													<MoreHorizontal color={theme.textMuted} size={14} />
												</Pressable>
											</Pressable>
										);
									})}
								</View>
							))
						)}
					</ScrollView>

					{/* SidebarFooter Rail */}
					<View style={[styles.footer, { borderTopColor: theme.hairline, backgroundColor: theme.surface }]}>
						<Pressable
							onPress={session ? onSyncPress : onOpenSettings}
							style={styles.syncRow}
							accessibilityLabel="Account and cloud sync status"
						>
							<View style={[styles.avatar, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
								{session ? (
									<Text style={[styles.avatarText, { color: theme.text }]}>
										{session.username.slice(0, 1).toUpperCase()}
									</Text>
								) : (
									<User color={theme.textMuted} size={12} />
								)}
							</View>
							<View style={{ flex: 1 }}>
								<Text style={[styles.accountName, { color: theme.text }]} numberOfLines={1}>
									{session ? session.username : "Offline mode"}
								</Text>
								<View style={styles.syncSubRow}>
									<View style={[styles.syncDot, { backgroundColor: syncColor }]} />
									<Text style={[styles.syncLabel, { color: theme.textMuted }]} numberOfLines={1}>
										{session
											? cloudSync.state === "synced" && cloudSync.lastSyncedAt
												? `Synced · ${new Date(cloudSync.lastSyncedAt).toLocaleTimeString()}`
												: cloudSync.label
											: "Local SQLite only"}
									</Text>
								</View>
							</View>
						</Pressable>
						<Pressable
							onPress={onOpenSettings}
							style={[styles.iconBtn, { backgroundColor: theme.background, borderColor: theme.hairline, borderWidth: 1 }]}
							hitSlop={6}
							accessibilityRole="button"
							accessibilityLabel="Open settings"
						>
							<Settings color={theme.textMuted} size={16} />
						</Pressable>
					</View>
				</ThreadListPrimitive.Root>
				</SafeAreaView>
			</Animated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.54)" },
	drawer: { position: "absolute", top: 0, bottom: 0, left: 0, borderRightWidth: 1 },
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
	brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	brandText: { fontSize: 15, fontWeight: "700", letterSpacing: -0.2 },
	iconBtn: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	newThreadBtn: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 7,
		marginHorizontal: 12,
		marginBottom: 10,
		borderRadius: 10,
		borderWidth: 1,
		paddingVertical: 9,
	},
	newThreadText: { fontSize: 13, fontWeight: "600" },
	filterBlock: { paddingHorizontal: 12, gap: 8, marginBottom: 6 },
	searchBox: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, height: 34 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	filterPills: { flexDirection: "row", borderWidth: 1, borderRadius: 8, padding: 2, gap: 2 },
	filterPill: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: "transparent" },
	filterPillText: { fontSize: 11 },
	listContent: { paddingHorizontal: 10, paddingTop: 4, paddingBottom: 16, gap: 10 },
	sectionBlock: { gap: 2 },
	sectionHeader: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, paddingHorizontal: 8, paddingVertical: 4 },
	threadRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		borderRadius: 9,
		borderWidth: 1,
		borderColor: "transparent",
		paddingHorizontal: 9,
		paddingVertical: 9,
	},
	threadTitle: { flex: 1, fontSize: 13 },
	moreBtn: { padding: 2 },
	emptyBox: { paddingVertical: 32, paddingHorizontal: 16, alignItems: "center", gap: 4 },
	emptyTitle: { fontSize: 13, fontWeight: "600" },
	emptySub: { fontSize: 12, textAlign: "center", lineHeight: 17 },
	footer: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
	syncRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 9 },
	avatar: { width: 28, height: 28, borderRadius: 99, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	avatarText: { fontSize: 12, fontWeight: "700" },
	accountName: { fontSize: 12, fontWeight: "600" },
	syncSubRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
	syncDot: { width: 6, height: 6, borderRadius: 99 },
	syncLabel: { fontSize: 10, flex: 1 },
});
