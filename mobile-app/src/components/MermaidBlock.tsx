import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { G, Path, Polygon, Rect, Text as SvgText, TSpan } from "react-native-svg";
import { Code2, Maximize2, Waypoints, X } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { FONT } from "../theme/typography";

interface MNode {
	id: string;
	label: string;
}

interface MEdge {
	from: string;
	to: string;
	label?: string;
}

interface ParsedDiagram {
	kind: "flowchart" | "sequence" | "unsupported";
	direction: "TD" | "LR";
	nodes: MNode[];
	edges: MEdge[];
}

function cleanNodeLabel(raw: string, fallbackId: string): string {
	const m =
		/^\[(.*)\]$|^\(\((.*)\)\)$|^\((.*)\)$|^\{(.*)\}$|^\[\[(.*)\]\]$/s.exec(raw.trim());
	const inner = m ? (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? "") : raw;
	return inner.replace(/^["']|["']$/g, "").trim() || fallbackId;
}

function parseNodeToken(tok: string): MNode {
	const clean = tok.trim();
	const m = /^([A-Za-z0-9_.-]+)\s*([\[({].*[\])}])$/.exec(clean);
	if (m) {
		return { id: m[1]!, label: cleanNodeLabel(m[2]!, m[1]!) };
	}
	return { id: clean.replace(/[^A-Za-z0-9_.-]/g, "_") || clean, label: clean.replace(/^["']|["']$/g, "") };
}

function parseMermaid(code: string): ParsedDiagram {
	const lines = code
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith("%%"));

	if (lines.length === 0) return { kind: "unsupported", direction: "TD", nodes: [], edges: [] };
	const header = lines[0]!.toLowerCase();

	if (header.startsWith("sequencediagram")) {
		const actors = new Map<string, MNode>();
		const edges: MEdge[] = [];
		for (let i = 1; i < lines.length; i++) {
			const line = lines[i]!;
			const part = /^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(line);
			if (part) {
				actors.set(part[1]!, { id: part[1]!, label: (part[2] ?? part[1]!).trim() });
				continue;
			}
			const msg = /^([A-Za-z0-9_.-]+)\s*-+>>?\+?-?\s*([A-Za-z0-9_.-]+)\s*:\s*(.+)$/.exec(line);
			if (msg) {
				const [, a, b, text] = msg;
				if (!actors.has(a!)) actors.set(a!, { id: a!, label: a! });
				if (!actors.has(b!)) actors.set(b!, { id: b!, label: b! });
				edges.push({ from: a!, to: b!, label: text!.trim() });
			}
		}
		if (edges.length === 0) return { kind: "unsupported", direction: "LR", nodes: [], edges: [] };
		return { kind: "sequence", direction: "LR", nodes: [...actors.values()], edges };
	}

	if (!header.startsWith("graph") && !header.startsWith("flowchart")) {
		return { kind: "unsupported", direction: "TD", nodes: [], edges: [] };
	}

	const dir: "TD" | "LR" = /\b(lr|rl)\b/i.test(header) ? "LR" : "TD";
	const nodeMap = new Map<string, MNode>();
	const edges: MEdge[] = [];

	const register = (n: MNode) => {
		const prev = nodeMap.get(n.id);
		if (!prev || (prev.label === prev.id && n.label !== n.id)) {
			nodeMap.set(n.id, n);
		}
	};

	for (let i = 1; i < lines.length; i++) {
		const line = lines[i]!.replace(/;$/, "").trim();
		if (!line || /^(?:subgraph|end|classDef|class|style|linkStyle|click)\b/i.test(line)) continue;

		// Split chained edges like: A[Start] -->|yes| B[Mid] --> C[End]
		const arrowRe = /\s*(?:--\|([^|]*)\|-->|--\s*([^->]+)\s*-->|-->|==>|-.->|---)\s*/g;
		const segments: string[] = [];
		const edgeLabels: (string | undefined)[] = [];
		let lastIdx = 0;
		let m: RegExpExecArray | null;
		while ((m = arrowRe.exec(line)) !== null) {
			segments.push(line.slice(lastIdx, m.index).trim());
			edgeLabels.push((m[1] ?? m[2])?.trim() || undefined);
			lastIdx = arrowRe.lastIndex;
		}
		if (segments.length > 0) {
			segments.push(line.slice(lastIdx).trim());
			for (let j = 0; j < segments.length - 1; j++) {
				const lhs = segments[j];
				const rhs = segments[j + 1];
				if (!lhs || !rhs) continue;
				const n1 = parseNodeToken(lhs);
				const n2 = parseNodeToken(rhs);
				register(n1);
				register(n2);
				edges.push({ from: n1.id, to: n2.id, label: edgeLabels[j] });
			}
			continue;
		}

		// Standalone node definition
		const single = /^([A-Za-z0-9_.-]+)\s*([\[({].*[\])}])$/.exec(line);
		if (single) {
			register({ id: single[1]!, label: cleanNodeLabel(single[2]!, single[1]!) });
		}
	}

	if (nodeMap.size === 0) return { kind: "unsupported", direction: dir, nodes: [], edges: [] };
	return { kind: "flowchart", direction: dir, nodes: [...nodeMap.values()], edges };
}

function wrapLines(text: string, maxChars = 18): [string, string?] {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= maxChars) return [clean];
	const words = clean.split(" ");
	let line1 = "";
	let idx = 0;
	while (idx < words.length) {
		const candidate = line1 ? `${line1} ${words[idx]}` : words[idx]!;
		if (candidate.length <= maxChars || !line1) {
			line1 = candidate;
			idx += 1;
		} else break;
	}
	const rest = words.slice(idx).join(" ").trim();
	if (!rest) return [line1.slice(0, maxChars)];
	return [line1, rest.length > maxChars ? `${rest.slice(0, maxChars - 1)}…` : rest];
}

function layoutDiagram(parsed: ParsedDiagram) {
	const { nodes, edges, direction } = parsed;
	if (nodes.length === 0) return { items: [], links: [], width: 280, height: 90 };

	const byId = new Map(nodes.map((n) => [n.id, n]));
	const rank = new Map<string, number>();
	nodes.forEach((n) => rank.set(n.id, 0));

	for (let pass = 0; pass < nodes.length; pass++) {
		let changed = false;
		for (const e of edges) {
			if (!byId.has(e.from) || !byId.has(e.to)) continue;
			const next = (rank.get(e.from) ?? 0) + 1;
			if (next > (rank.get(e.to) ?? 0)) {
				rank.set(e.to, next);
				changed = true;
			}
		}
		if (!changed) break;
	}

	const groups = new Map<number, MNode[]>();
	nodes.forEach((n) => {
		const r = rank.get(n.id) ?? 0;
		const arr = groups.get(r) ?? [];
		arr.push(n);
		groups.set(r, arr);
	});
	const layers = [...groups.entries()].sort((a, b) => a[0] - b[0]);

	const boxW = 142;
	const boxH = 44;
	const gapA = direction === "LR" ? 36 : 16;
	const gapB = direction === "LR" ? 18 : 30;
	const pad = 12;

	const maxCross = Math.max(1, ...layers.map(([, arr]) => arr.length));
	const width = direction === "LR"
		? Math.max(296, layers.length * boxW + (layers.length - 1) * gapA + pad * 2)
		: Math.max(296, maxCross * boxW + (maxCross - 1) * gapA + pad * 2);
	const height = direction === "LR"
		? Math.max(130, maxCross * boxH + (maxCross - 1) * gapB + pad * 2)
		: Math.max(130, layers.length * boxH + (layers.length - 1) * gapB + pad * 2);

	const placed = new Map<string, { node: MNode; x: number; y: number; w: number; h: number }>();
	const items: { node: MNode; x: number; y: number; w: number; h: number }[] = [];

	layers.forEach(([, arr], li) => {
		if (direction === "LR") {
			const colH = arr.length * boxH + (arr.length - 1) * gapB;
			const startY = (height - colH) / 2;
			const x = pad + li * (boxW + gapA);
			arr.forEach((node, ci) => {
				const item = { node, x, y: startY + ci * (boxH + gapB), w: boxW, h: boxH };
				placed.set(node.id, item);
				items.push(item);
			});
		} else {
			const rowW = arr.length * boxW + (arr.length - 1) * gapA;
			const startX = (width - rowW) / 2;
			const y = pad + li * (boxH + gapB);
			arr.forEach((node, ci) => {
				const item = { node, x: startX + ci * (boxW + gapA), y, w: boxW, h: boxH };
				placed.set(node.id, item);
				items.push(item);
			});
		}
	});

	const links = edges
		.map((e) => {
			const from = placed.get(e.from);
			const to = placed.get(e.to);
			return from && to ? { from, to, label: e.label } : null;
		})
		.filter((x): x is NonNullable<typeof x> => Boolean(x));

	return { items, links, width, height };
}

export const MermaidBlock = React.memo(function MermaidBlock({ code }: { code: string }) {
	const { theme } = useTheme();
	const [showCode, setShowCode] = useState(false);
	const [expanded, setExpanded] = useState(false);

	const parsed = useMemo(() => parseMermaid(code), [code]);
	const layout = useMemo(() => layoutDiagram(parsed), [parsed]);

	if (parsed.kind === "unsupported") {
		return (
			<View style={[styles.wrap, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Text style={[styles.label, { color: theme.textMuted }]}>MERMAID</Text>
				<ScrollView horizontal showsHorizontalScrollIndicator={false}>
					<Text selectable style={[styles.codeText, { color: theme.code }]}>{code}</Text>
				</ScrollView>
			</View>
		);
	}

	const renderDiagram = (scale = 1) => {
		if (parsed.kind === "sequence") {
			const colW = 112;
			const rowH = 38;
			const topPad = 48;
			const seqW = Math.max(296, parsed.nodes.length * colW + 24);
			const seqH = topPad + parsed.edges.length * rowH + 24;
			const xOf = new Map(parsed.nodes.map((n, i) => [n.id, 12 + i * colW + colW / 2]));
			return (
				<Svg width={seqW * scale} height={seqH * scale} viewBox={`0 0 ${seqW} ${seqH}`}>
					<G>
						{parsed.nodes.map((n) => {
							const cx = xOf.get(n.id)!;
							return (
								<G key={n.id}>
									<Rect x={cx - 46} y={8} width={92} height={28} rx={7} fill={theme.background} stroke={theme.border} strokeWidth={1} />
									<SvgText x={cx} y={26} fontSize={10.5} fontWeight="600" fill={theme.text} textAnchor="middle">
										{n.label.slice(0, 13)}
									</SvgText>
									<Path d={`M ${cx} 36 L ${cx} ${seqH - 8}`} stroke={theme.hairline} strokeDasharray="4,3" strokeWidth={1} />
								</G>
							);
						})}
						{parsed.edges.map((e, i) => {
							const x1 = xOf.get(e.from) ?? 40;
							const x2 = xOf.get(e.to) ?? 140;
							const y = topPad + i * rowH + 20;
							const dir = x2 >= x1 ? 1 : -1;
							const tipX = x2 - dir * 2;
							return (
								<G key={i}>
									<Path d={`M ${x1} ${y} L ${tipX} ${y}`} stroke={theme.accent} strokeWidth={1.4} fill="none" />
									<Polygon points={`${tipX},${y} ${tipX - dir * 6},${y - 3.5} ${tipX - dir * 6},${y + 3.5}`} fill={theme.accent} />
									{e.label ? (
										<SvgText x={(x1 + x2) / 2} y={y - 6} fontSize={9.5} fill={theme.textMuted} textAnchor="middle">
											{e.label.slice(0, 26)}
										</SvgText>
									) : null}
								</G>
							);
						})}
					</G>
				</Svg>
			);
		}

		const isLR = parsed.direction === "LR";
		return (
			<Svg width={layout.width * scale} height={layout.height * scale} viewBox={`0 0 ${layout.width} ${layout.height}`}>
				<G>
					{layout.links.map(({ from, to, label }, idx) => {
						const x1 = isLR ? from.x + from.w : from.x + from.w / 2;
						const y1 = isLR ? from.y + from.h / 2 : from.y + from.h;
						const x2 = isLR ? to.x - 4 : to.x + to.w / 2;
						const y2 = isLR ? to.y + to.h / 2 : to.y - 4;
						const midX = (x1 + x2) / 2;
						const midY = (y1 + y2) / 2;
						const d = isLR
							? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
							: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
						const arrow = isLR
							? `${to.x},${to.y + to.h / 2} ${to.x - 6},${to.y + to.h / 2 - 4} ${to.x - 6},${to.y + to.h / 2 + 4}`
							: `${x2},${to.y} ${x2 - 4},${to.y - 6} ${x2 + 4},${to.y - 6}`;
						return (
							<G key={idx}>
								<Path d={d} stroke={theme.border} strokeWidth={1.4} fill="none" />
								<Polygon points={arrow} fill={theme.border} />
								{label ? (
									<SvgText x={midX} y={midY - 3} fontSize={9} fill={theme.textMuted} textAnchor="middle">
										{label.slice(0, 14)}
									</SvgText>
								) : null}
							</G>
						);
					})}
					{layout.items.map(({ node, x, y, w, h }) => {
						const [l1, l2] = wrapLines(node.label, 18);
						return (
							<G key={node.id}>
								<Rect x={x} y={y} width={w} height={h} rx={9} fill={theme.background} stroke={theme.border} strokeWidth={1.1} />
								<SvgText x={x + w / 2} y={l2 ? y + 18 : y + 26} fontSize={10.5} fontWeight="500" fill={theme.text} textAnchor="middle">
									<TSpan x={x + w / 2}>{l1}</TSpan>
									{l2 ? <TSpan x={x + w / 2} dy={13}>{l2}</TSpan> : null}
								</SvgText>
							</G>
						);
					})}
				</G>
			</Svg>
		);
	};

	return (
		<>
			<View style={[styles.wrap, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.hdr}>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
						<Waypoints color={theme.textMuted} size={12} />
						<Text style={[styles.label, { color: theme.textMuted }]}>DIAGRAM</Text>
					</View>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
						<Pressable onPress={() => setShowCode((v) => !v)} hitSlop={8} style={[styles.hdrBtn, { borderColor: theme.hairline }]}>
							<Code2 color={theme.textMuted} size={12} />
							<Text style={{ fontSize: 10, fontWeight: "600", color: theme.textMuted }}>
								{showCode ? "Diagram" : "Code"}
							</Text>
						</Pressable>
						{!showCode && (
							<Pressable onPress={() => setExpanded(true)} hitSlop={8} style={[styles.hdrBtn, { borderColor: theme.hairline }]}>
								<Maximize2 color={theme.textMuted} size={12} />
							</Pressable>
						)}
					</View>
				</View>

				{showCode ? (
					<ScrollView horizontal showsHorizontalScrollIndicator={false}>
						<Text selectable style={[styles.codeText, { color: theme.code }]}>{code}</Text>
					</ScrollView>
				) : (
					<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}>
						<Pressable onPress={() => setExpanded(true)}>{renderDiagram(0.92)}</Pressable>
					</ScrollView>
				)}
			</View>

			<Modal visible={expanded} animationType="fade" onRequestClose={() => setExpanded(false)}>
				<SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top", "bottom"]}>
					<View style={[styles.modalBar, { borderBottomColor: theme.hairline }]}>
						<Text style={{ color: theme.text, fontSize: 16, fontWeight: "600" }}>Diagram</Text>
						<Pressable onPress={() => setExpanded(false)} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>
					<ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
						<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}>
							{renderDiagram(1.1)}
						</ScrollView>
					</ScrollView>
				</SafeAreaView>
			</Modal>
		</>
	);
});

const styles = StyleSheet.create({
	wrap: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 },
	hdr: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	label: { fontFamily: FONT.mono, fontSize: 10, fontWeight: "600", letterSpacing: 1 },
	hdrBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
	codeText: { fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
	modalBar: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, borderBottomWidth: 1 },
});
