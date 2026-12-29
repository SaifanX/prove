import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { G, Path, Rect, Text as SvgText } from "react-native-svg";
import { Maximize2, X } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { FONT } from "../theme/typography";
import type { PlanBlockData, PlanStepNode } from "../types";

interface LaidOutNode {
	node: PlanStepNode;
	x: number;
	y: number;
	w: number;
	h: number;
}

function layoutPlanDag(steps: readonly PlanStepNode[]) {
	if (steps.length === 0) return { items: [] as LaidOutNode[], edges: [] as { from: LaidOutNode; to: LaidOutNode }[], width: 320, height: 120 };

	const byId = new Map(steps.map((s) => [s.id, s]));
	const depth = new Map<string, number>();

	for (const s of steps) depth.set(s.id, 0);
	for (let pass = 0; pass < steps.length; pass++) {
		let changed = false;
		for (const s of steps) {
			const ps = (s.parents ?? []).filter((pid) => byId.has(pid));
			if (ps.length === 0) continue;
			const nextD = Math.max(...ps.map((pid) => depth.get(pid) ?? 0)) + 1;
			if (nextD > (depth.get(s.id) ?? 0)) {
				depth.set(s.id, nextD);
				changed = true;
			}
		}
		if (!changed) break;
	}

	const layers = new Map<number, PlanStepNode[]>();
	for (const s of steps) {
		const d = depth.get(s.id) ?? 0;
		const arr = layers.get(d) ?? [];
		arr.push(s);
		layers.set(d, arr);
	}

	const sortedLayers = [...layers.entries()].sort((a, b) => a[0] - b[0]);
	const boxW = 144;
	const boxH = 38;
	const colGap = 16;
	const rowGap = 28;
	const padX = 14;
	const padY = 14;

	const maxCols = Math.max(1, ...sortedLayers.map(([, arr]) => arr.length));
	const totalW = Math.max(300, maxCols * boxW + (maxCols - 1) * colGap + padX * 2);
	const totalH = sortedLayers.length * boxH + (sortedLayers.length - 1) * rowGap + padY * 2;

	const placedMap = new Map<string, LaidOutNode>();
	const items: LaidOutNode[] = [];

	sortedLayers.forEach(([, arr], ri) => {
		const rowW = arr.length * boxW + (arr.length - 1) * colGap;
		const startX = (totalW - rowW) / 2;
		const y = padY + ri * (boxH + rowGap);
		arr.forEach((node, ci) => {
			const placed: LaidOutNode = {
				node,
				x: startX + ci * (boxW + colGap),
				y,
				w: boxW,
				h: boxH,
			};
			placedMap.set(node.id, placed);
			items.push(placed);
		});
	});

	const edges: { from: LaidOutNode; to: LaidOutNode }[] = [];
	for (const s of steps) {
		const to = placedMap.get(s.id);
		if (!to) continue;
		for (const pid of s.parents ?? []) {
			const from = placedMap.get(pid);
			if (from) edges.push({ from, to });
		}
	}

	return { items, edges, width: totalW, height: totalH };
}

export const PlanGraphBlock = React.memo(function PlanGraphBlock({ plan }: { plan: PlanBlockData }) {
	const { theme } = useTheme();
	const [expanded, setExpanded] = useState(false);

	const layout = useMemo(() => layoutPlanDag(plan.steps ?? []), [plan.steps]);
	if (layout.items.length === 0) return null;

	const renderSvg = (scale = 1) => (
		<Svg
			width={layout.width * scale}
			height={layout.height * scale}
			viewBox={`0 0 ${layout.width} ${layout.height}`}
		>
			<G>
				{layout.edges.map(({ from, to }, idx) => {
					const x1 = from.x + from.w / 2;
					const y1 = from.y + from.h;
					const x2 = to.x + to.w / 2;
					const y2 = to.y;
					const midY = (y1 + y2) / 2;
					return (
						<Path
							key={idx}
							d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
							stroke={theme.border}
							strokeWidth={1.4}
							fill="none"
						/>
					);
				})}
				{layout.items.map(({ node, x, y, w, h }) => {
					const status = node.status ?? "pending";
					const isCurrent = status === "current";
					const isDone = status === "done";
					const fill = isCurrent ? theme.primaryBg : isDone ? theme.surfaceAlt : theme.surface;
					const stroke = isCurrent ? theme.text : isDone ? theme.success : theme.border;
					const labelColor = isCurrent ? theme.primaryFg : isDone ? theme.text : theme.textMuted;
					const short = node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;
					return (
						<G key={node.id}>
							<Rect
								x={x}
								y={y}
								width={w}
								height={h}
								rx={9}
								fill={fill}
								stroke={stroke}
								strokeWidth={isCurrent ? 1.5 : 1}
							/>
							<SvgText
								x={x + w / 2}
								y={y + h / 2 + 4}
								fontSize={11}
								fontWeight={isCurrent ? "700" : "500"}
								fill={labelColor}
								textAnchor="middle"
							>
								{short}
							</SvgText>
						</G>
					);
				})}
			</G>
		</Svg>
	);

	return (
		<>
			<Pressable
				onPress={() => setExpanded(true)}
				style={[styles.wrap, { borderColor: theme.hairline, backgroundColor: theme.surface }]}
			>
				<View style={styles.header}>
					<Text style={[styles.title, { color: theme.textMuted }]} numberOfLines={1}>
						{plan.title || "Learning Plan"}
					</Text>
					<Maximize2 color={theme.textMuted} size={13} />
				</View>
				<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 6 }}>
					{renderSvg(0.9)}
				</ScrollView>
			</Pressable>

			<Modal visible={expanded} animationType="fade" onRequestClose={() => setExpanded(false)}>
				<SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top", "bottom"]}>
					<View style={[styles.modalBar, { borderBottomColor: theme.hairline }]}>
						<Text style={[styles.modalTitle, { color: theme.text }]} numberOfLines={1}>
							{plan.title || "Learning Plan"}
						</Text>
						<Pressable onPress={() => setExpanded(false)} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>
					<ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
						<ScrollView horizontal showsHorizontalScrollIndicator={false}>
							{renderSvg(1.1)}
						</ScrollView>
						<View style={{ marginTop: 18, gap: 8 }}>
							{plan.steps.map((s) => (
								<View key={s.id} style={[styles.stepRow, { borderColor: theme.hairline, backgroundColor: theme.surface }]}>
									<Text style={{ fontFamily: FONT.mono, fontSize: 10, fontWeight: "700", color: s.status === "done" ? theme.success : s.status === "current" ? theme.accent : theme.textMuted }}>
										{(s.status ?? "pending").toUpperCase()}
									</Text>
									<Text style={{ flex: 1, color: theme.text, fontSize: 14 }}>{s.label}</Text>
								</View>
							))}
						</View>
					</ScrollView>
				</SafeAreaView>
			</Modal>
		</>
	);
});

const styles = StyleSheet.create({
	wrap: { borderWidth: 1, borderRadius: 12, padding: 10, marginVertical: 6, gap: 4 },
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
	title: { fontFamily: FONT.mono, fontSize: 10, fontWeight: "600", letterSpacing: 0.8 },
	modalBar: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, borderBottomWidth: 1 },
	modalTitle: { fontFamily: FONT.display, fontSize: 18, fontWeight: "600", flex: 1 },
	stepRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
});
