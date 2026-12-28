import React, { useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { Minus, Plus, RotateCcw } from "lucide-react-native";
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
	onSelectNode,
	height = 240,
}: {
	nodes: readonly SyncGraphNode[];
	chains: readonly SyncGraphChain[];
	selectedId?: string | null;
	onSelectNode?: (node: SyncGraphNode) => void;
	height?: number | "100%";
}) {
	const { theme } = useTheme();
	const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
	const viewRef = useRef(view);
	viewRef.current = view;

	const panStart = useRef({ x: 0, y: 0 });
	const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

	// Created ONCE — never recreated on every drag pixel!
	const panResponder = useRef(
		PanResponder.create({
			onStartShouldSetPanResponder: () => false,
			onMoveShouldSetPanResponder: (evt, g) =>
				evt.nativeEvent.touches.length >= 2 || Math.abs(g.dx) > 5 || Math.abs(g.dy) > 5,
			onPanResponderGrant: (evt) => {
				panStart.current = { x: viewRef.current.x, y: viewRef.current.y };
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
					setView((prev) => ({ ...prev, zoom: nextZoom }));
					return;
				}
				pinchStart.current = null;
				const z = viewRef.current.zoom;
				setView((prev) => ({
					...prev,
					x: panStart.current.x + g.dx / z,
					y: panStart.current.y + g.dy / z,
				}));
			},
			onPanResponderRelease: () => {
				pinchStart.current = null;
			},
		}),
	).current;

	const coords = useMemo(() => {
		const map = new Map<string, { x: number; y: number }>();
		const cx = 180;
		const cy = 200;
		const golden = Math.PI * (3 - Math.sqrt(5));
		nodes.forEach((n, idx) => {
			if (idx === 0) {
				map.set(n.id, { x: cx, y: cy });
				return;
			}
			const radius = 42 * Math.sqrt(idx);
			const angle = idx * golden;
			map.set(n.id, { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
		});
		return map;
	}, [nodes]);

	const vbW = 360 / view.zoom;
	const vbH = 400 / view.zoom;
	const vbX = 180 - vbW / 2 - view.x;
	const vbY = 200 - vbH / 2 - view.y;
	const inv = 1 / Math.sqrt(view.zoom);

	return (
		<View style={[styles.wrap, height === "100%" ? { flex: 1 } : { height }]} {...panResponder.panHandlers}>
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
						return (
							<G key={n.id} onPress={() => onSelectNode?.(n)}>
								{/* Invisible 22px thumb-friendly hit target */}
								<Circle cx={pt.x} cy={pt.y} r={22 * inv} fill="transparent" />
								<Circle
									cx={pt.x}
									cy={pt.y}
									r={(active ? 9 : 6.5) * inv}
									fill={active ? theme.primaryBg : theme.textMuted}
								/>
								<SvgText
									x={pt.x}
									y={pt.y + 18 * inv}
									fontSize={9.5 * inv}
									fill={active ? theme.text : theme.textMuted}
									textAnchor="middle"
								>
									{n.name.slice(0, 16)}
								</SvgText>
							</G>
						);
					})}
				</G>
			</Svg>

			<View style={[styles.controls, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Pressable onPress={() => setView((v) => ({ ...v, zoom: Math.min(3.5, v.zoom * 1.3) }))} style={styles.ctrlBtn} hitSlop={6}>
					<Plus color={theme.text} size={13} />
				</Pressable>
				<Pressable onPress={() => setView((v) => ({ ...v, zoom: Math.max(0.4, v.zoom / 1.3) }))} style={styles.ctrlBtn} hitSlop={6}>
					<Minus color={theme.text} size={13} />
				</Pressable>
				<Pressable onPress={() => setView({ x: 0, y: 0, zoom: 1 })} style={styles.ctrlBtn} hitSlop={6}>
					<RotateCcw color={theme.textMuted} size={12} />
				</Pressable>
				<Text style={[styles.zoomText, { color: theme.textMuted }]}>{Math.round(view.zoom * 100)}%</Text>
			</View>
		</View>
	);
});

const styles = StyleSheet.create({
	wrap: { position: "relative", overflow: "hidden" },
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
