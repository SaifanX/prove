import React, { useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { Minus, Plus, RotateCcw } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import type { SyncGraphChain, SyncGraphNode } from "../types";

/**
 * Interactive touch Pan + Zoom SVG Knowledge Graph shared across Home and GraphScreen.
 * Supports unlimited nodes arranged in spiral rings + drag panning + +/-/reset zoom.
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
	const [pan, setPan] = useState({ x: 0, y: 0 });
	const [zoom, setZoom] = useState(1);
	const panStart = useRef({ x: 0, y: 0 });
	const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => false,
				onMoveShouldSetPanResponder: (evt, g) =>
					evt.nativeEvent.touches.length >= 2 || Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
				onPanResponderGrant: (evt) => {
					panStart.current = { ...pan };
					const touches = evt.nativeEvent.touches;
					if (touches.length >= 2) {
						const dx = touches[0]!.pageX - touches[1]!.pageX;
						const dy = touches[0]!.pageY - touches[1]!.pageY;
						pinchStart.current = { dist: Math.hypot(dx, dy) || 1, zoom };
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
							pinchStart.current = { dist, zoom };
							return;
						}
						const nextZoom = Math.min(3.5, Math.max(0.4, (pinchStart.current.zoom * dist) / pinchStart.current.dist));
						setZoom(nextZoom);
						return;
					}
					pinchStart.current = null;
					setPan({
						x: panStart.current.x + g.dx / zoom,
						y: panStart.current.y + g.dy / zoom,
					});
				},
				onPanResponderRelease: () => {
					pinchStart.current = null;
				},
			}),
		[pan, zoom],
	);

	// Golden-angle spiral layout scales cleanly from 5 to 200+ nodes without overlap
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
			const radius = 38 * Math.sqrt(idx);
			const angle = idx * golden;
			map.set(n.id, {
				x: cx + Math.cos(angle) * radius,
				y: cy + Math.sin(angle) * radius,
			});
		});
		return map;
	}, [nodes]);

	const vbW = 360 / zoom;
	const vbH = 400 / zoom;
	const vbX = 180 - vbW / 2 - pan.x;
	const vbY = 200 - vbH / 2 - pan.y;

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
									strokeWidth={1.1 / Math.sqrt(zoom)}
								/>
							);
						});
					})}
					{nodes.map((n) => {
						const pt = coords.get(n.id)!;
						const active = selectedId === n.id;
						return (
							<React.Fragment key={n.id}>
								<Circle
									cx={pt.x}
									cy={pt.y}
									r={(active ? 9 : 6.5) / Math.sqrt(zoom)}
									fill={active ? theme.primaryBg : theme.textMuted}
									onPress={() => onSelectNode?.(n)}
								/>
								<SvgText
									x={pt.x}
									y={pt.y + 17 / Math.sqrt(zoom)}
									fontSize={9 / Math.sqrt(zoom)}
									fill={active ? theme.text : theme.textMuted}
									textAnchor="middle"
								>
									{n.name.slice(0, 16)}
								</SvgText>
							</React.Fragment>
						);
					})}
				</G>
			</Svg>

			{/* Compact Zoom Controls */}
			<View style={[styles.controls, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Pressable onPress={() => setZoom((z) => Math.min(3.5, z * 1.3))} style={styles.ctrlBtn} hitSlop={6}>
					<Plus color={theme.text} size={13} />
				</Pressable>
				<Pressable onPress={() => setZoom((z) => Math.max(0.4, z / 1.3))} style={styles.ctrlBtn} hitSlop={6}>
					<Minus color={theme.text} size={13} />
				</Pressable>
				<Pressable
					onPress={() => {
						setPan({ x: 0, y: 0 });
						setZoom(1);
					}}
					style={styles.ctrlBtn}
					hitSlop={6}
				>
					<RotateCcw color={theme.textMuted} size={12} />
				</Pressable>
				<Text style={[styles.zoomText, { color: theme.textMuted }]}>{Math.round(zoom * 100)}%</Text>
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
