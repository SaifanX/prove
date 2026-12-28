import React, { useCallback, useMemo } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { Copy } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { useDialog } from "./DialogProvider";

const SUPERSCRIPTS: Record<string, string> = {
	"0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
	"5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
	"+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ",
};

const SUBSCRIPTS: Record<string, string> = {
	"0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
	"5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
	"+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
};

function mapChars(s: string, table: Record<string, string>): string {
	return [...s].map((c) => table[c] ?? c).join("");
}

/** Extract balanced {...} argument starting at index `start` (pointing at `{`). */
function readBraced(s: string, start: number): { content: string; end: number } | null {
	if (s[start] !== "{") return null;
	let depth = 0;
	for (let i = start; i < s.length; i++) {
		if (s[i] === "{") depth += 1;
		else if (s[i] === "}") {
			depth -= 1;
			if (depth === 0) return { content: s.slice(start + 1, i), end: i + 1 };
		}
	}
	return null;
}

/** Recursive LaTeX formatter handling nested \frac, \sqrt, exponents, subscripts, and symbols. */
function formatLatex(input: string): string {
	let out = input;

	// Resolve nested \frac{a}{b} iteratively
	for (let pass = 0; pass < 4; pass++) {
		const idx = out.indexOf("\\frac");
		if (idx < 0) break;
		const numStart = out.indexOf("{", idx + 5);
		const num = numStart >= 0 ? readBraced(out, numStart) : null;
		const denStart = num ? out.indexOf("{", num.end) : -1;
		const den = denStart >= 0 ? readBraced(out, denStart) : null;
		if (!num || !den) break;
		const nStr = formatLatex(num.content);
		const dStr = formatLatex(den.content);
		out = `${out.slice(0, idx)}(${nStr}) / (${dStr})${out.slice(den.end)}`;
	}

	// Resolve nested \sqrt{x}
	for (let pass = 0; pass < 4; pass++) {
		const idx = out.indexOf("\\sqrt");
		if (idx < 0) break;
		const argStart = out.indexOf("{", idx + 5);
		const arg = argStart >= 0 ? readBraced(out, argStart) : null;
		if (!arg) break;
		out = `${out.slice(0, idx)}√(${formatLatex(arg.content)})${out.slice(arg.end)}`;
	}

	out = out
		.replace(/\^\{([^}]+)\}/g, (_, g: string) => mapChars(g, SUPERSCRIPTS))
		.replace(/\^([0-9n+-])/g, (_, g: string) => mapChars(g, SUPERSCRIPTS))
		.replace(/_\{([^}]+)\}/g, (_, g: string) => mapChars(g, SUBSCRIPTS))
		.replace(/_([0-9+-])/g, (_, g: string) => mapChars(g, SUBSCRIPTS))
		.replace(/\\cdot/g, "·")
		.replace(/\\times/g, "×")
		.replace(/\\div/g, "÷")
		.replace(/\\pm/g, "±")
		.replace(/\\approx/g, "≈")
		.replace(/\\equiv/g, "≡")
		.replace(/\\neq|\\ne/g, "≠")
		.replace(/\\leq|\\le/g, "≤")
		.replace(/\\geq|\\ge/g, "≥")
		.replace(/\\infty/g, "∞")
		.replace(/\\rightarrow|\\to/g, "→")
		.replace(/\\Rightarrow|\\implies/g, "⇒")
		.replace(/\\leftrightarrow|\\iff/g, "⇔")
		.replace(/\\forall/g, "∀")
		.replace(/\\exists/g, "∃")
		.replace(/\\in/g, "∈")
		.replace(/\\notin/g, "∉")
		.replace(/\\subset/g, "⊂")
		.replace(/\\cup/g, "∪")
		.replace(/\\cap/g, "∩")
		.replace(/\\sum/g, "∑")
		.replace(/\\prod/g, "∏")
		.replace(/\\int/g, "∫")
		.replace(/\\partial/g, "∂")
		.replace(/\\nabla/g, "∇")
		.replace(/\\alpha/g, "α")
		.replace(/\\beta/g, "β")
		.replace(/\\gamma/g, "γ")
		.replace(/\\delta/g, "δ")
		.replace(/\\Delta/g, "Δ")
		.replace(/\\theta/g, "θ")
		.replace(/\\lambda/g, "λ")
		.replace(/\\mu/g, "μ")
		.replace(/\\sigma/g, "σ")
		.replace(/\\pi/g, "π")
		.replace(/\\phi/g, "φ")
		.replace(/\\omega/g, "ω")
		.replace(/\\Omega/g, "Ω")
		.replace(/\\left|\\right/g, "")
		.replace(/[{}]/g, "");

	return out;
}

type Block =
	| { kind: "code"; lang: string; body: string }
	| { kind: "math"; body: string }
	| { kind: "table"; headers: string[]; rows: string[][] }
	| { kind: "quote"; text: string }
	| { kind: "heading"; level: 1 | 2 | 3; text: string }
	| { kind: "ul"; text: string }
	| { kind: "ol"; marker: string; text: string }
	| { kind: "p"; text: string };

function parseBlocks(content: string): Block[] {
	const blocks: Block[] = [];
	// Normalize \[...\] into $$...$$ for display math splitting
	const normalized = content.replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => `\n$$\n${m.trim()}\n$$\n`);
	const codeSplit = normalized.split(/```/);

	for (let ci = 0; ci < codeSplit.length; ci++) {
		const chunk = codeSplit[ci]!;
		if (ci % 2 === 1) {
			const lines = chunk.split(/\r?\n/);
			const first = lines[0]?.trim() ?? "";
			const hasLang = lines.length > 1 && /^[a-z0-9_+-]+$/i.test(first);
			blocks.push({ kind: "code", lang: hasLang ? first : "", body: (hasLang ? lines.slice(1) : lines).join("\n").trim() });
			continue;
		}
		const mathSplit = chunk.split(/\$\$([\s\S]*?)\$\$/g);
		for (let mi = 0; mi < mathSplit.length; mi++) {
			const seg = mathSplit[mi]!;
			if (mi % 2 === 1) {
				blocks.push({ kind: "math", body: seg.trim() });
				continue;
			}
			const lines = seg.split(/\r?\n/);
			let i = 0;
			while (i < lines.length) {
				const raw = lines[i]!;
				const trimmed = raw.trim();
				if (!trimmed) { i++; continue; }

				// Markdown table detection
				if (trimmed.includes("|") && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]+\|?$/.test(lines[i + 1]!.trim())) {
					const parseRow = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
					const headers = parseRow(trimmed);
					i += 2;
					const rows: string[][] = [];
					while (i < lines.length && lines[i]!.trim().includes("|")) {
						rows.push(parseRow(lines[i]!));
						i++;
					}
					blocks.push({ kind: "table", headers, rows });
					continue;
				}

				if (trimmed.startsWith("### ")) blocks.push({ kind: "heading", level: 3, text: trimmed.slice(4) });
				else if (trimmed.startsWith("## ")) blocks.push({ kind: "heading", level: 2, text: trimmed.slice(3) });
				else if (trimmed.startsWith("# ")) blocks.push({ kind: "heading", level: 1, text: trimmed.slice(2) });
				else if (trimmed.startsWith("> ")) blocks.push({ kind: "quote", text: trimmed.slice(2) });
				else if (/^[-*]\s+/.test(trimmed)) blocks.push({ kind: "ul", text: trimmed.replace(/^[-*]\s+/, "") });
				else {
					const ol = /^(\d+\.)\s+(.*)$/.exec(trimmed);
					if (ol) blocks.push({ kind: "ol", marker: ol[1]!, text: ol[2]! });
					else blocks.push({ kind: "p", text: raw });
				}
				i++;
			}
		}
	}
	return blocks;
}

/** Inline parser supporting **bold**, *italic*, `code`, \(math\), and safe $math$ (ignores currency like $5). */
function renderInline(text: string, theme: ReturnType<typeof useTheme>["theme"]): React.ReactNode[] {
	const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\\\([\s\S]+?\\\)|(?<![\w\\])\$(?!\s)(?:[^$\n]*[^\s$])\$(?!\d)|\*[^*]+\*)/g;
	const out: React.ReactNode[] = [];
	let last = 0;
	let match: RegExpExecArray | null;
	let key = 0;

	while ((match = tokenRe.exec(text)) !== null) {
		if (match.index > last) out.push(<Text key={key++}>{text.slice(last, match.index)}</Text>);
		const tok = match[0]!;
		if (tok.startsWith("**") && tok.endsWith("**")) {
			out.push(<Text key={key++} style={{ fontWeight: "700", color: theme.bold }}>{tok.slice(2, -2)}</Text>);
		} else if (tok.startsWith("`") && tok.endsWith("`")) {
			out.push(<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>{` ${tok.slice(1, -1)} `}</Text>);
		} else if (tok.startsWith("\\(") && tok.endsWith("\\)")) {
			out.push(<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>{` ${formatLatex(tok.slice(2, -2))} `}</Text>);
		} else if (tok.startsWith("$") && tok.endsWith("$")) {
			const inner = tok.slice(1, -1);
			// Ignore pure currency numbers like "$5$"
			if (/^\d+(?:\.\d+)?$/.test(inner)) {
				out.push(<Text key={key++}>{tok}</Text>);
			} else {
				out.push(<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>{` ${formatLatex(inner)} `}</Text>);
			}
		} else if (tok.startsWith("*") && tok.endsWith("*")) {
			out.push(<Text key={key++} style={{ fontStyle: "italic", color: theme.italic }}>{tok.slice(1, -1)}</Text>);
		}
		last = tokenRe.lastIndex;
	}
	if (last < text.length) out.push(<Text key={key++}>{text.slice(last)}</Text>);
	return out;
}

export const MarkdownText = React.memo(function MarkdownText({ content }: { content: string }) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const blocks = useMemo(() => parseBlocks(content), [content]);

	const copyBlock = useCallback(async (text: string) => {
		try {
			await Share.share({ message: text });
		} catch {
			dialog.toast("Could not copy block", "error");
		}
	}, [dialog]);

	return (
		<View style={styles.root}>
			{blocks.map((b, i) => {
				if (b.kind === "code") {
					return (
						<View key={i} style={[styles.box, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<View style={[styles.boxHeader, { borderBottomColor: theme.hairline }]}>
								<Text style={[styles.boxLang, { color: theme.textMuted }]}>{b.lang ? b.lang.toUpperCase() : "CODE"}</Text>
								<Pressable onPress={() => void copyBlock(b.body)} hitSlop={8} style={styles.copyBtn}>
									<Copy color={theme.textMuted} size={12} />
									<Text style={[styles.copyLabel, { color: theme.textMuted }]}>Copy</Text>
								</Pressable>
							</View>
							<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.boxPad}>
								<Text selectable style={[styles.codeText, { color: theme.code }]}>{b.body}</Text>
							</ScrollView>
						</View>
					);
				}
				if (b.kind === "math") {
					const pretty = formatLatex(b.body);
					return (
						<View key={i} style={[styles.box, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<View style={[styles.boxHeader, { borderBottomColor: theme.hairline }]}>
								<Text style={[styles.boxLang, { color: theme.textMuted }]}>MATH</Text>
								<Pressable onPress={() => void copyBlock(b.body)} hitSlop={8} style={styles.copyBtn}>
									<Copy color={theme.textMuted} size={12} />
									<Text style={[styles.copyLabel, { color: theme.textMuted }]}>Copy</Text>
								</Pressable>
							</View>
							<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.boxPad, { alignItems: "center" }]}>
								<Text selectable style={[styles.mathText, { color: theme.code }]}>{pretty}</Text>
							</ScrollView>
						</View>
					);
				}
				if (b.kind === "table") {
					return (
						<ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} style={[styles.tableWrap, { borderColor: theme.hairline }]}>
							<View>
								<View style={[styles.tableRow, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
									{b.headers.map((h, hi) => (
										<Text key={hi} selectable style={[styles.tableCell, styles.tableHeader, { color: theme.text }]}>{h}</Text>
									))}
								</View>
								{b.rows.map((r, ri) => (
									<View key={ri} style={[styles.tableRow, { borderBottomColor: theme.hairline }]}>
										{r.map((c, ci) => (
											<Text key={ci} selectable style={[styles.tableCell, { color: theme.textMuted }]}>{c}</Text>
										))}
									</View>
								))}
							</View>
						</ScrollView>
					);
				}
				if (b.kind === "quote") {
					return (
						<View key={i} style={[styles.quote, { borderLeftColor: theme.border, backgroundColor: theme.surfaceAlt }]}>
							<Text selectable style={[styles.body, { color: theme.textMuted, fontStyle: "italic" }]}>
								{renderInline(b.text, theme)}
							</Text>
						</View>
					);
				}
				if (b.kind === "heading") {
					const st = b.level === 1 ? styles.h1 : b.level === 2 ? styles.h2 : styles.h3;
					return <Text key={i} selectable style={[st, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>;
				}
				if (b.kind === "ul") {
					return (
						<View key={i} style={styles.listRow}>
							<Text style={[styles.marker, { color: theme.textMuted }]}>•</Text>
							<Text selectable style={[styles.body, { color: theme.text, flex: 1 }]}>{renderInline(b.text, theme)}</Text>
						</View>
					);
				}
				if (b.kind === "ol") {
					return (
						<View key={i} style={styles.listRow}>
							<Text style={[styles.marker, { color: theme.textMuted }]}>{b.marker}</Text>
							<Text selectable style={[styles.body, { color: theme.text, flex: 1 }]}>{renderInline(b.text, theme)}</Text>
						</View>
					);
				}
				return <Text key={i} selectable style={[styles.body, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>;
			})}
		</View>
	);
});

const styles = StyleSheet.create({
	root: { gap: 8 },
	h1: { fontSize: 19, fontWeight: "700", marginTop: 4 },
	h2: { fontSize: 17, fontWeight: "700", marginTop: 4 },
	h3: { fontSize: 15, fontWeight: "600", marginTop: 2 },
	body: { fontSize: 15, lineHeight: 23 },
	listRow: { flexDirection: "row", gap: 8, paddingLeft: 4 },
	marker: { fontSize: 14, lineHeight: 23, minWidth: 16 },
	quote: { borderLeftWidth: 3, borderRadius: 4, paddingHorizontal: 12, paddingVertical: 8 },
	inlineCode: { fontFamily: "monospace", fontSize: 13 },
	box: { borderWidth: 1, borderRadius: 10, overflow: "hidden" },
	boxHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1 },
	boxLang: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	copyBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
	copyLabel: { fontSize: 11, fontWeight: "500" },
	boxPad: { padding: 12 },
	codeText: { fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
	mathText: { fontFamily: "monospace", fontSize: 15, lineHeight: 22 },
	tableWrap: { borderWidth: 1, borderRadius: 8 },
	tableRow: { flexDirection: "row", borderBottomWidth: 1 },
	tableCell: { minWidth: 96, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13 },
	tableHeader: { fontWeight: "700" },
});
