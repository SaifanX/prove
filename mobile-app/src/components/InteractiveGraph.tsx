import React, { useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { Maximize2, Minimize2, Minus, Plus, RotateCcw } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import type { SyncGraphChain, SyncGraphNode } from "../types";

/**
 * Interactive touch Pan + Pinch-Zoom SVG Knowledge Graph.
 * - PanResponder is created ONCE (reads pan/zoom via refs — zero thrashing).
 * - Every node has an invisible 22px hit target circle for easy thumb taps.
 */
export const InteractiveGraph = React.memo(function InteractiveGraph({
	nodes,
	chains,
	selectedId,
	highlightedIds,
	onSelectNode,
	height = 240,
	expanded,
	onToggleExpand,
}: {
	nodes: readonly SyncGraphNode[];
	chains: readonly SyncGraphChain[];
	selectedId?: string | null;
	highlightedIds?: ReadonlySet<string> | null;
	onSelectNode?: (node: SyncGraphNode) => void;
	height?: number | "100%";
	expanded?: boolean;
	onToggleExpand?: () => void;
}) {
	const { theme } = useTheme();
	const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
	const viewRef = useRef(view);
	viewRef.current = view;

	const panStart = useRef({ x: 0, y: 0 });
	const panDelta = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
	const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);
	const pinchRafRef = useRef<number | null>(null);

	// Created ONCE — capture phase ensures pinch & drag work even inside ScrollView or over SVG nodes!
	const panResponder = useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => false,
			onStartShouldSetPanResponderCapture: (evt) => evt.nativeEvent.touches.length >= 2,
			onMoveShouldSetPanResponderCapture: (evt, g) =>
				evt.nativeEvent.touches.length >= 2 || Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: (evt) => {
				panStart.current = { x: viewRef.current.x, y: viewRef.current.y };
				panDelta.setValue({ x: 0, y: 0 });
				const touches = evt.nativeEvent.touches;
				if (touches.length >= 2) {
					const dx = touches[0]!.pageX - touches[1]!.pageX;
					const dy = touches[0]!.pageY - touches[1]!.pageY;
					pinchStart.current = { dist: Math.hypot(dx, dy) || 1, zoom: viewRef.current.zoom };
				} else {
					pinchStart.current = null;
				}
			},
			onPanResponderMove: (evt, g) => {
				const touches = evt.nativeEvent.touches;
				if (touches.length >= 2) {
					const dx = touches[0]!.pageX - touches[1]!.pageX;
					const dy = touches[0]!.pageY - touches[1]!.pageY;
					const dist = Math.hypot(dx, dy) || 1;
					if (!pinchStart.current) {
						pinchStart.current = { dist, zoom: viewRef.current.zoom };
						return;
					}
					const nextZoom = Math.min(3.5, Math.max(0.4, (pinchStart.current.zoom * dist) / pinchStart.current.dist));
					if (pinchRafRef.current === null) {
						pinchRafRef.current = requestAnimationFrame(() => {
							pinchRafRef.current = null;
							setView((prev) => ({ ...prev, zoom: nextZoom }));
						});
					}
					return;
				}
				pinchStart.current = null;
				panDelta.setValue({ x: g.dx, y: g.dy });
			},
			onPanResponderRelease: (_evt, g) => {
				pinchStart.current = null;
				const z = viewRef.current.zoom;
				if (Math.abs(g.dx) > 2 || Math.abs(g.dy) > 2) {
					setView((prev) => ({
						...prev,
						x: panStart.current.x + g.dx / z,
						y: panStart.current.y + g.dy / z,
					}));
				}
				panDelta.setValue({ x: 0, y: 0 });
			},
			onPanResponderTerminate: () => {
				pinchStart.current = null;
				panDelta.setValue({ x: 0, y: 0 });
			},
		}),
	).current;

	// Chain-depth layered layout: premises sit above conclusions, unconnected nodes in a quiet footer row.
	const coords = useMemo(() => {
		const map = new Map<string, { x: number; y: number }>();
		if (nodes.length === 0) return map;

		const nodeIds = new Set(nodes.map((n) => n.id));
		const depth = new Map<string, number>();
		const connected = new Set<string>();

		for (const ch of chains) {
			if (!nodeIds.has(ch.conclusion)) continue;
			connected.add(ch.conclusion);
			for (const p of ch.premises) {
				if (nodeIds.has(p)) connected.add(p);
			}
		}

		// Relax depths along premise -> conclusion edges
		for (const id of connected) depth.set(id, 0);
		for (let iter = 0; iter < 6; iter++) {
			let changed = false;
			for (const ch of chains) {
				if (!nodeIds.has(ch.conclusion)) continue;
				const maxP = Math.max(
					0,
					...ch.premises.filter((p) => nodeIds.has(p)).map((p) => depth.get(p) ?? 0),
				);
				const cur = depth.get(ch.conclusion) ?? 0;
				if (maxP + 1 > cur) {
					depth.set(ch.conclusion, maxP + 1);
					changed = true;
				}
			}
			if (!changed) break;
		}

		const byLayer = new Map<number, SyncGraphNode[]>();
		const isolated: SyncGraphNode[] = [];
		for (const n of nodes) {
			if (!connected.has(n.id)) {
				isolated.push(n);
				continue;
			}
			const d = depth.get(n.id) ?? 0;
			const list = byLayer.get(d) ?? [];
			list.push(n);
			byLayer.set(d, list);
		}

		const layers = [...byLayer.entries()].sort((a, b) => a[0] - b[0]);
		const allRows: SyncGraphNode[][] = layers.map(([, list]) => list);
		if (isolated.length > 0) {
			const perRow = 4;
			for (let i = 0; i < isolated.length; i += perRow) {
				allRows.push(isolated.slice(i, i + perRow));
			}
		}

		const totalH = Math.max(240, (allRows.length - 1) * 72 + 80);
		const startY = 200 - totalH / 2 + 40;
		allRows.forEach((row, ri) => {
			const y = startY + ri * 72;
			const spacing = Math.min(82, 290 / Math.max(1, row.length));
			const startX = 180 - ((row.length - 1) * spacing) / 2;
			row.forEach((n, ni) => {
				map.set(n.id, { x: startX + ni * spacing, y });
			});
		});
		return map;
	}, [nodes, chains]);

	const vbW = 360 / view.zoom;
	const vbH = 400 / view.zoom;
	const vbX = 180 - vbW / 2 - view.x;
	const vbY = 200 - vbH / 2 - view.y;
	const inv = 1 / Math.sqrt(view.zoom);

	const [showHint, setShowHint] = useState(true);

	const fitAll = () => {
		setView({ x: 0, y: 0, zoom: 1 });
		setShowHint(false);
	};

	return (
		<View
			collapsable={false}
			style={[styles.wrap, height === "100%" ? { flex: 1 } : { height }]}
			accessible={false}
			accessibilityLabel={`Knowledge graph with ${nodes.length} concepts and ${chains.length} connections`}
			{...panResponder.panHandlers}
		>
			<Animated.View style={[StyleSheet.absoluteFill, { transform: panDelta.getTranslateTransform() }]}>
				<Svg width="100%" height="100%" viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}>
				<G>
					{chains.map((chain) => {
						const to = coords.get(chain.conclusion);
						if (!to) return null;
						return chain.premises.map((pId) => {
							const from = coords.get(pId);
							if (!from) return null;
							return (
								<Line
									key={`${chain.id}-${pId}`}
									x1={from.x}
									y1={from.y}
									x2={to.x}
									y2={to.y}
									stroke={theme.border}
									strokeWidth={1.2 * inv}
								/>
							);
						});
					})}
					{nodes.map((n) => {
						const pt = coords.get(n.id)!;
						const active = selectedId === n.id;
						const hasFilter = highlightedIds && highlightedIds.size > 0;
						const matched = !hasFilter || highlightedIds.has(n.id);
						return (
							<G
								key={n.id}
								onPress={() => {
									setShowHint(false);
									onSelectNode?.(n);
								}}
								accessibilityRole="button"
								accessibilityLabel={`Concept ${n.name}`}
								accessibilityHint={n.statement}
							>
								{/* Invisible 22px thumb-friendly hit target */}
								<Circle cx={pt.x} cy={pt.y} r={22 * inv} fill="transparent" />
								<Circle
									cx={pt.x}
									cy={pt.y}
									r={(active ? 9.5 : matched && hasFilter ? 8 : 6.5) * inv}
									fill={active ? theme.primaryBg : matched && hasFilter ? theme.accent : theme.textMuted}
									opacity={matched ? 1 : 0.25}
								/>
								<SvgText
									x={pt.x}
									y={pt.y + 18 * inv}
									fontSize={9.5 * inv}
									fill={active ? theme.text : matched && hasFilter ? theme.text : theme.textMuted}
									opacity={matched ? 1 : 0.3}
									textAnchor="middle"
								>
									{n.name.slice(0, 16)}
								</SvgText>
							</G>
						);
					})}
				</G>
				</Svg>
			</Animated.View>

			{showHint && nodes.length > 0 && (
				<Text style={[styles.hintLabel, { color: theme.textMuted }]} pointerEvents="none">
					Drag to pan · Pinch to zoom · Tap node
				</Text>
			)}

			<View style={[styles.controls, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				{onToggleExpand && (
					<Pressable
						onPress={onToggleExpand}
						style={styles.ctrlBtn}
						hitSlop={6}
						accessibilityRole="button"
						accessibilityLabel={expanded ? "Collapse graph" : "Expand graph full screen"}
					>
						{expanded ? <Minimize2 color={theme.text} size={13} /> : <Maximize2 color={theme.text} size={13} />}
					</Pressable>
				)}
				<Pressable
					onPress={() => {
						setShowHint(false);
						setView((v) => ({ ...v, zoom: Math.min(3.5, v.zoom * 1.3) }));
					}}
					style={styles.ctrlBtn}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Zoom in graph"
				>
					<Plus color={theme.text} size={13} />
				</Pressable>
				<Pressable
					onPress={() => {
						setShowHint(false);
						setView((v) => ({ ...v, zoom: Math.max(0.4, v.zoom / 1.3) }));
					}}
					style={styles.ctrlBtn}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Zoom out graph"
				>
					<Minus color={theme.text} size={13} />
				</Pressable>
				<Pressable
					onPress={fitAll}
					style={styles.ctrlBtn}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Reset and fit graph view"
				>
					<RotateCcw color={theme.textMuted} size={12} />
				</Pressable>
				<Text style={[styles.zoomText, { color: theme.textMuted }]}>{Math.round(view.zoom * 100)}%</Text>
			</View>
		</View>
	);
});

const styles = StyleSheet.create({
	wrap: { position: "relative", overflow: "hidden" },
	hintLabel: {
		position: "absolute",
		bottom: 12,
		left: 12,
		fontSize: 10,
		opacity: 0.78,
	},
	controls: {
		position: "absolute",
		right: 10,
		bottom: 10,
		flexDirection: "row",
		alignItems: "center",
		gap: 2,
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 4,
		paddingVertical: 3,
	},
	ctrlBtn: { padding: 5 },
	zoomText: { fontSize: 10, fontWeight: "600", paddingHorizontal: 4 },
});
