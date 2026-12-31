import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { G, Path, Polygon, Rect, Text as SvgText, TSpan } from "react-native-svg";
import { ArrowRight, Check, CircleDot, ListOrdered, Maximize2, Waypoints, X } from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { FONT } from "../theme/typography";
import type { PlanBlockData, PlanStepNode } from "../types";

interface LaidOutNode {
	node: PlanStepNode;
	index: number;
	x: number;
	y: number;
	w: number;
	h: number;
}

function wrapLabel(text: string, maxChars = 19): [string, string?] {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= maxChars) return [clean];
	const words = clean.split(" ");
	let line1 = "";
	let idx = 0;
	while (idx < words.length) {
		const w = words[idx]!;
		const candidate = line1 ? `${line1} ${w}` : w;
		if (candidate.length <= maxChars || !line1) {
			line1 = candidate;
			idx += 1;
		} else {
			break;
		}
	}
	const rest = words.slice(idx).join(" ").trim();
	if (!rest) return [line1.slice(0, maxChars)];
	const line2 = rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}…` : rest;
	return [line1, line2];
}

function layoutPlanDag(steps: readonly PlanStepNode[]) {
	if (steps.length === 0) {
		return {
			items: [] as LaidOutNode[],
			edges: [] as { from: LaidOutNode; to: LaidOutNode }[],
			width: 300,
			height: 110,
		};
	}

	const byId = new Map(steps.map((s) => [s.id, s]));
	const indexById = new Map(steps.map((s, i) => [s.id, i + 1]));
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
	const boxW = 156;
	const boxH = 48;
	const colGap = 16;
	const rowGap = 28;
	const padX = 12;
	const padY = 12;

	const maxCols = Math.max(1, ...sortedLayers.map(([, arr]) => arr.length));
	const totalW = Math.max(296, maxCols * boxW + (maxCols - 1) * colGap + padX * 2);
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
				index: indexById.get(node.id) ?? items.length + 1,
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

export const PlanGraphBlock = React.memo(function PlanGraphBlock({
	plan,
	onFocusStep,
}: {
	plan: PlanBlockData;
	onFocusStep?: (step: PlanStepNode, index: number) => void;
}) {
	const { theme } = useTheme();
	const [expanded, setExpanded] = useState(false);
	const [mode, setMode] = useState<"steps" | "map">("map");

	const steps = plan.steps ?? [];
	const doneCount = useMemo(() => steps.filter((s) => s.status === "done").length, [steps]);
	const pct = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;
	const indexMap = useMemo(() => new Map(steps.map((s, i) => [s.id, i + 1])), [steps]);
	const layout = useMemo(() => layoutPlanDag(steps), [steps]);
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
					const y2 = to.y - 4;
					const midY = (y1 + y2) / 2;
					return (
						<G key={idx}>
							<Path
								d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
								stroke={theme.border}
								strokeWidth={1.5}
								fill="none"
							/>
							<Polygon
								points={`${x2},${to.y} ${x2 - 4},${to.y - 6} ${x2 + 4},${to.y - 6}`}
								fill={theme.border}
							/>
						</G>
					);
				})}
				{layout.items.map(({ node, index, x, y, w, h }) => {
					const status = node.status ?? "pending";
					const isCurrent = status === "current";
					const isDone = status === "done";
					const fill = isCurrent ? theme.primaryBg : isDone ? theme.surfaceAlt : theme.surface;
					const stroke = isCurrent ? theme.text : isDone ? theme.success : theme.border;
					const labelColor = isCurrent ? theme.primaryFg : isDone ? theme.text : theme.textMuted;
					const [line1, line2] = wrapLabel(`${index}. ${node.label}`, 20);
					return (
						<G key={node.id}>
							<Rect
								x={x}
								y={y}
								width={w}
								height={h}
								rx={10}
								fill={fill}
								stroke={stroke}
								strokeWidth={isCurrent ? 1.6 : 1}
							/>
							<SvgText
								x={x + w / 2}
								y={line2 ? y + 20 : y + 28}
								fontSize={10.5}
								fontWeight={isCurrent ? "700" : "500"}
								fill={labelColor}
								textAnchor="middle"
							>
								<TSpan x={x + w / 2}>{line1}</TSpan>
								{line2 ? <TSpan x={x + w / 2} dy={13}>{line2}</TSpan> : null}
							</SvgText>
						</G>
					);
				})}
			</G>
		</Svg>
	);

	return (
		<>
			<View style={[styles.wrap, { borderColor: theme.hairline, backgroundColor: theme.surface }]}>
				<View style={styles.header}>
					<View style={{ flex: 1, gap: 4 }}>
						<View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
							<Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
								{plan.title || "Learning Plan"}
							</Text>
							<Text style={[styles.subMeta, { color: theme.textMuted }]}>
								{`${doneCount}/${steps.length} · ${pct}%`}
							</Text>
						</View>
						<View style={[styles.progressTrack, { backgroundColor: theme.background }]}>
							<View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: pct === 100 ? theme.success : theme.accent }]} />
						</View>
					</View>
					<View style={styles.headerActions}>
						<Pressable
							onPress={() => setMode((m) => (m === "map" ? "steps" : "map"))}
							hitSlop={8}
							style={[styles.modePill, { borderColor: theme.hairline, backgroundColor: theme.background }]}
						>
							{mode === "map" ? (
								<ListOrdered color={theme.textMuted} size={12} />
							) : (
								<Waypoints color={theme.textMuted} size={12} />
							)}
							<Text style={{ fontSize: 10, fontWeight: "600", color: theme.textMuted }}>
								{mode === "map" ? "Steps" : "Map"}
							</Text>
						</Pressable>
						<Pressable
							onPress={() => setExpanded(true)}
							hitSlop={8}
							style={[styles.expandBtn, { borderColor: theme.hairline, backgroundColor: theme.background }]}
						>
							<Maximize2 color={theme.textMuted} size={12} />
						</Pressable>
					</View>
				</View>

				{mode === "map" ? (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={{ paddingBottom: 4, flexGrow: 1, justifyContent: "center" }}
					>
						<Pressable onPress={() => setExpanded(true)}>{renderSvg(0.92)}</Pressable>
					</ScrollView>
				) : (
					<View style={{ gap: 6, paddingTop: 2 }}>
						{steps.map((s, idx) => {
							const st = s.status ?? "pending";
							const isCurrent = st === "current";
							const isDone = st === "done";
							return (
								<Pressable
									key={s.id}
									disabled={!onFocusStep}
									onPress={() => {
										haptic.select();
										onFocusStep?.(s, idx + 1);
									}}
									style={({ pressed }) => [
										styles.compactStep,
										{
											borderColor: isCurrent ? theme.accent : theme.hairline,
											backgroundColor: isCurrent ? theme.surfaceAlt : theme.background,
											opacity: pressed ? 0.78 : 1,
										},
									]}
								>
									{isDone ? (
										<Check color={theme.success} size={13} />
									) : isCurrent ? (
										<CircleDot color={theme.accent} size={13} />
									) : (
										<Text style={{ fontFamily: FONT.mono, fontSize: 10, color: theme.textMuted, minWidth: 14 }}>
											{idx + 1}
										</Text>
									)}
									<Text
										style={{
											flex: 1,
											fontSize: 13,
											fontWeight: isCurrent ? "600" : "400",
											color: isDone || isCurrent ? theme.text : theme.textMuted,
										}}
									>
										{s.label}
									</Text>
									{onFocusStep && <ArrowRight color={theme.textMuted} size={12} />}
								</Pressable>
							);
						})}
					</View>
				)}
			</View>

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
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}>
							{renderSvg(1.05)}
						</ScrollView>
						<View style={{ marginTop: 18, gap: 8 }}>
							{steps.map((s, idx) => {
								const reqs = (s.parents ?? [])
									.map((pid) => indexMap.get(pid))
									.filter((n): n is number => typeof n === "number");
								const isCurrent = s.status === "current";
								const isDone = s.status === "done";
								return (
									<Pressable
										key={s.id}
										disabled={!onFocusStep}
										onPress={() => {
											haptic.select();
											setExpanded(false);
											onFocusStep?.(s, idx + 1);
										}}
										style={({ pressed }) => [
											styles.stepRow,
											{
												borderColor: isCurrent ? theme.accent : theme.hairline,
												backgroundColor: isCurrent ? theme.surfaceAlt : theme.surface,
												opacity: pressed ? 0.78 : 1,
											},
										]}
									>
										<View style={{ flex: 1, gap: 3 }}>
											<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
												<Text
													style={{
														fontFamily: FONT.mono,
														fontSize: 10,
														fontWeight: "700",
														color: isDone ? theme.success : isCurrent ? theme.accent : theme.textMuted,
													}}
												>
													{`${idx + 1}. ${(s.status ?? "pending").toUpperCase()}`}
												</Text>
												{reqs.length > 0 && (
													<Text style={{ fontFamily: FONT.mono, fontSize: 10, color: theme.textMuted }}>
														{`After step ${reqs.join(", ")}`}
													</Text>
												)}
											</View>
											<Text style={{ color: theme.text, fontSize: 14, fontWeight: isCurrent ? "600" : "400" }}>
												{s.label}
											</Text>
										</View>
										{onFocusStep && <ArrowRight color={isCurrent ? theme.accent : theme.textMuted} size={15} />}
									</Pressable>
								);
							})}
						</View>
					</ScrollView>
				</SafeAreaView>
			</Modal>
		</>
	);
});

const styles = StyleSheet.create({
	wrap: { borderWidth: 1, borderRadius: 12, padding: 10, marginVertical: 6, gap: 8 },
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 2 },
	headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
	modePill: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4 },
	expandBtn: { borderWidth: 1, borderRadius: 7, padding: 5 },
	title: { fontSize: 13, fontWeight: "600", flex: 1 },
	subMeta: { fontFamily: FONT.mono, fontSize: 10, letterSpacing: 0.5 },
	progressTrack: { height: 4, borderRadius: 99, overflow: "hidden" },
	progressFill: { height: "100%", borderRadius: 99 },
	compactStep: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
	modalBar: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, borderBottomWidth: 1 },
	modalTitle: { fontFamily: FONT.display, fontSize: 18, fontWeight: "600", flex: 1 },
	stepRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
});
