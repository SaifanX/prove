import React, { useEffect, useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react-native";
import { deleteGraphNode, listGraphChains, listGraphNodes, subscribeStoreChanges, upsertGraphNode } from "../db/store";
import { scheduleCloudSync } from "../lib/convex-auth";
import { useTheme } from "../theme/themes";
import { TYPE } from "../theme/typography";
import { useDialog } from "../components/DialogProvider";
import { InteractiveGraph } from "../components/InteractiveGraph";
import type { SyncGraphChain, SyncGraphNode } from "../types";

export function GraphScreen({ onGraphChange }: { onGraphChange?: () => void }) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [nodes, setNodes] = useState<SyncGraphNode[]>([]);
	const [chains, setChains] = useState<SyncGraphChain[]>([]);
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState<SyncGraphNode | null>(null);
	const [editingNode, setEditingNode] = useState<SyncGraphNode | null>(null);
	const [adding, setAdding] = useState(false);
	const [name, setName] = useState("");
	const [statement, setStatement] = useState("");
	const [canvasExpanded, setCanvasExpanded] = useState(false);

	const refresh = async () => {
		setNodes(await listGraphNodes());
		setChains(await listGraphChains());
	};

	useEffect(() => {
		void refresh();
		return subscribeStoreChanges((area) => {
			if (area === "graph" || area === "sync") {
				void refresh();
			}
		});
	}, []);

	const filtered = useMemo(
		() =>
			nodes.filter(
				(n) =>
					!query.trim() ||
					n.name.toLowerCase().includes(query.toLowerCase()) ||
					n.statement.toLowerCase().includes(query.toLowerCase()),
			),
		[nodes, query],
	);

	const saveNode = async () => {
		if (!name.trim() || !statement.trim()) return;
		await upsertGraphNode({
			id: editingNode?.id,
			name,
			statement,
			sessionId: editingNode?.sessionId,
		});
		setName("");
		setStatement("");
		setEditingNode(null);
		setAdding(false);
		await refresh();
		scheduleCloudSync();
		onGraphChange?.();
		dialog.toast(editingNode ? "Proposition updated" : "Proposition saved locally", "success");
	};

	const openEditNode = (node: SyncGraphNode) => {
		setSelected(null);
		setEditingNode(node);
		setName(node.name);
		setStatement(node.statement);
		setAdding(true);
	};

	const removeNode = async (node: SyncGraphNode) => {
		const ok = await dialog.confirm({
			title: "Delete node?",
			message: `Remove “${node.name}” from your local knowledge graph?`,
			confirmLabel: "Delete",
			destructive: true,
		});
		if (!ok) return;
		await deleteGraphNode(node.id);
		setSelected(null);
		await refresh();
		scheduleCloudSync();
		onGraphChange?.();
		dialog.toast("Node deleted");
	};

	const openNodeMenu = (node: SyncGraphNode) => {
		dialog.actionSheet({
			title: node.name,
			subtitle: node.statement,
			actions: [
				{ label: "View details", onPress: () => setSelected(node) },
				{ label: "Edit node", onPress: () => openEditNode(node) },
				{ label: "Delete node", destructive: true, onPress: () => removeNode(node) },
			],
		});
	};

	return (
		<View style={[styles.root, { backgroundColor: theme.background }]}>
			<View style={styles.toolbar}>
				<View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
					<Search color={theme.textMuted} size={14} />
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Filter propositions…"
						placeholderTextColor={theme.textMuted}
						style={[styles.searchInput, { color: theme.text }]}
					/>
					{query.length > 0 && (
						<Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear graph search">
							<X color={theme.textMuted} size={14} />
						</Pressable>
					)}
				</View>
				<Pressable
					style={[styles.addBtn, { backgroundColor: theme.primaryBg }]}
					onPress={() => setAdding(true)}
					accessibilityRole="button"
					accessibilityLabel="Add knowledge graph concept"
				>
					<Plus color={theme.primaryFg} size={17} />
				</Pressable>
			</View>

			{nodes.length > 0 && (
				<View
					style={[
						styles.canvasBox,
						{ backgroundColor: theme.surface, borderColor: theme.hairline },
						canvasExpanded && { flex: 1 },
					]}
				>
					<Text style={[styles.canvasMeta, { color: theme.textMuted }]}>
						{query.trim()
							? `${filtered.length}/${nodes.length} MATCHED`
							: `${nodes.length} NODES · ${chains.length} CHAINS`}
					</Text>
					<InteractiveGraph
						nodes={nodes}
						chains={chains}
						selectedId={selected?.id}
						highlightedIds={query.trim() ? new Set(filtered.map((n) => n.id)) : null}
						onSelectNode={(n) => setSelected(n)}
						height={canvasExpanded ? "100%" : query.trim() ? 150 : 230}
						expanded={canvasExpanded}
						onToggleExpand={() => setCanvasExpanded((v) => !v)}
					/>
				</View>
			)}

			{!canvasExpanded && (
			<FlatList
				data={filtered}
				keyExtractor={(n) => n.id}
				contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
				renderItem={({ item }) => (
					<Pressable
						onPress={() => setSelected(item)}
						onLongPress={() => openNodeMenu(item)}
						style={[styles.card, { borderBottomColor: theme.hairline }]}
						accessibilityRole="button"
						accessibilityLabel={`Concept ${item.name}`}
						accessibilityHint={item.statement}
					>
						<Text style={[styles.cardTitle, { color: theme.text }]}>{item.name}</Text>
						<Text style={[styles.cardBody, { color: theme.textMuted }]} numberOfLines={2}>
							{item.statement}
						</Text>
					</Pressable>
				)}
				ListEmptyComponent={
					<Text style={[styles.empty, { color: theme.textMuted }]}>
						No propositions yet. Tap + or sync from Desktop.
					</Text>
				}
			/>
			)}

			<Modal visible={Boolean(selected)} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
				<Pressable style={styles.modalBg} onPress={() => setSelected(null)}>
					<Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
						<View style={styles.modalHeader}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>{selected?.name}</Text>
							<Pressable onPress={() => setSelected(null)}><X color={theme.textMuted} size={18} /></Pressable>
						</View>
						<Text style={[styles.modalBody, { color: theme.textMuted }]}>{selected?.statement}</Text>
						{selected && (() => {
							const nodeMap = new Map(nodes.map((n) => [n.id, n.name]));
							const linked = chains.filter(
								(ch) => ch.conclusion === selected.id || ch.premises.includes(selected.id),
							);
							if (linked.length === 0) return null;
							return (
								<View style={{ borderTopWidth: 1, borderTopColor: theme.hairline, paddingTop: 10, gap: 6 }}>
									<Text style={[TYPE.monoLabel, { color: theme.textMuted }]}>
										{`LINKED CHAINS (${linked.length})`}
									</Text>
									{linked.slice(0, 5).map((ch) => (
										<Text key={ch.id} style={[TYPE.monoMeta, { color: theme.text, lineHeight: 16 }]}>
											{`${ch.premises.map((p) => nodeMap.get(p) ?? p).join(" + ")} → ${nodeMap.get(ch.conclusion) ?? ch.conclusion}`}
										</Text>
									))}
								</View>
							);
						})()}
						<View style={{ flexDirection: "row", alignItems: "center", gap: 18, paddingTop: 4 }}>
							<Pressable style={styles.deleteBtn} onPress={() => selected && openEditNode(selected)}>
								<Pencil color={theme.text} size={15} />
								<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Edit</Text>
							</Pressable>
							<Pressable style={styles.deleteBtn} onPress={() => selected && void removeNode(selected)}>
								<Trash2 color={theme.error} size={15} />
								<Text style={{ color: theme.error, fontSize: 13, fontWeight: "600" }}>Delete</Text>
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
			</Modal>

			<Modal visible={adding} transparent animationType="fade" onRequestClose={() => { setAdding(false); setEditingNode(null); }}>
				<Pressable style={styles.modalBg} onPress={() => { setAdding(false); setEditingNode(null); }}>
					<Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
						<View style={styles.modalHeader}>
							<Text style={[styles.modalTitle, { color: theme.text }]}>
								{editingNode ? "Edit Proposition" : "Add Proposition"}
							</Text>
							<Pressable onPress={() => { setAdding(false); setEditingNode(null); }}><X color={theme.textMuted} size={18} /></Pressable>
						</View>
						<TextInput
							value={name}
							onChangeText={setName}
							placeholder="Short concept name"
							placeholderTextColor={theme.textMuted}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={statement}
							onChangeText={setStatement}
							placeholder="Minimal true statement…"
							placeholderTextColor={theme.textMuted}
							multiline
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text, minHeight: 84 }]}
						/>
						<Pressable style={[styles.saveBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void saveNode()}>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>Save locally</Text>
						</Pressable>
					</Pressable>
				</Pressable>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	toolbar: { flexDirection: "row", alignItems: "center", gap: 8, padding: 14, paddingBottom: 10 },
	searchBox: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, height: 38 },
	searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
	addBtn: { width: 38, height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	canvasBox: { marginHorizontal: 14, marginBottom: 12, borderRadius: 12, borderWidth: 1, overflow: "hidden" },
	canvasMeta: { position: "absolute", top: 10, left: 12, fontSize: 10, fontWeight: "600", letterSpacing: 1.0, zIndex: 2 },
	card: { borderBottomWidth: 1, paddingVertical: 13 },
	cardTitle: { fontSize: 14, fontWeight: "600" },
	cardBody: { fontSize: 12, marginTop: 3, lineHeight: 18 },
	empty: { textAlign: "center", marginTop: 28, fontSize: 13 },
	modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)", justifyContent: "center", padding: 20 },
	modalCard: { borderRadius: 14, borderWidth: 1, padding: 18, gap: 12 },
	modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
	modalTitle: { fontSize: 16, fontWeight: "600" },
	modalBody: { fontSize: 14, lineHeight: 20 },
	deleteBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 4 },
	input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
	saveBtn: { paddingVertical: 11, borderRadius: 8, alignItems: "center" },
});
