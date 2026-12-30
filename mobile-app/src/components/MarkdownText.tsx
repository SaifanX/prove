import React, { useCallback, useMemo } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Copy } from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "./DialogProvider";
import { hasLatex, KatexWebBlock } from "./KatexWebBlock";
import { MermaidBlock } from "./MermaidBlock";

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

function normalizeLatexEscapes(input: string): string {
	return input
		.replace(/\\\\([a-zA-Z()[\]])/g, "\\$1")
		.replace(/\\×/g, "×")
		.replace(/\\·/g, "·")
		.replace(/\\÷/g, "÷")
		.replace(/\\±/g, "±");
}

function formatLatex(input: string): string {
	let out = normalizeLatexEscapes(input)
		.replace(/\\text\{([^}]*)\}/g, "$1")
		.replace(/\\mathrm\{([^}]*)\}/g, "$1")
		.replace(/\\\(|\\\)/g, "")
		.replace(/\\([()[\]])/g, "");

	for (let pass = 0; pass < 4; pass++) {
		const idx = out.indexOf("\\frac");
		if (idx < 0) break;
		const numStart = out.indexOf("{", idx + 5);
		const num = numStart >= 0 ? readBraced(out, numStart) : null;
		const denStart = num ? out.indexOf("{", num.end) : -1;
		const den = denStart >= 0 ? readBraced(out, denStart) : null;
		if (!num || !den) break;
		out = `${out.slice(0, idx)}(${formatLatex(num.content)}) / (${formatLatex(den.content)})${out.slice(den.end)}`;
	}

	for (let pass = 0; pass < 4; pass++) {
		const idx = out.indexOf("\\sqrt");
		if (idx < 0) break;
		const argStart = out.indexOf("{", idx + 5);
		const arg = argStart >= 0 ? readBraced(out, argStart) : null;
		if (!arg) break;
		out = `${out.slice(0, idx)}√(${formatLatex(arg.content)})${out.slice(arg.end)}`;
	}

	return out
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
		.replace(/\\([a-zA-Z]+)/g, "$1")
		.replace(/[{}]/g, "")
		.trim();
}

type CalloutTone = "IMPORTANT" | "NOTE" | "TIP" | "WARNING" | "CAUTION";

type Block =
	| { kind: "code"; lang: string; body: string }
	| { kind: "math"; body: string }
	| { kind: "hr" }
	| { kind: "table"; headers: string[]; rows: string[][] }
	| { kind: "callout"; tone: CalloutTone; body: string }
	| { kind: "quote"; text: string }
	| { kind: "heading"; level: 1 | 2 | 3; text: string }
	| { kind: "ul"; text: string; indent: number }
	| { kind: "ol"; marker: string; text: string; indent: number }
	| { kind: "p"; text: string };

function parseBlocks(content: string): Block[] {
	const blocks: Block[] = [];
	const safe = normalizeLatexEscapes(typeof content === "string" ? content : "");
	const normalized = safe
		.replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => `\n$$\n${m.trim()}\n$$\n`);
	const codeSplit = normalized.split(/```/);

	for (let ci = 0; ci < codeSplit.length; ci++) {
		const chunk = codeSplit[ci] ?? "";
		if (ci % 2 === 1) {
			const lines = chunk.split(/\r?\n/);
			const first = lines[0]?.trim() ?? "";
			const hasLang = lines.length > 1 && /^[a-z0-9_+-]+$/i.test(first);
			blocks.push({
				kind: "code",
				lang: hasLang ? first : "",
				body: (hasLang ? lines.slice(1) : lines).join("\n").trim(),
			});
			continue;
		}
		const mathSplit = chunk.split(/\$\$([\s\S]*?)\$\$/g);
		for (let mi = 0; mi < mathSplit.length; mi++) {
			const seg = mathSplit[mi] ?? "";
			if (mi % 2 === 1) {
				blocks.push({ kind: "math", body: seg.trim() });
				continue;
			}
			const lines = seg.split(/\r?\n/);
			let i = 0;
			while (i < lines.length) {
				const raw = lines[i] ?? "";
				const trimmed = raw.trim();
				if (!trimmed) {
					i++;
					continue;
				}
				if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
					blocks.push({ kind: "hr" });
					i++;
					continue;
				}
				// Markdown table
				if (
					trimmed.includes("|") &&
					i + 1 < lines.length &&
					/^\|?[\s:|-]+\|[\s:|-]+\|?$/.test((lines[i + 1] ?? "").trim())
				) {
					const parseRow = (l: string) =>
						l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
					const headers = parseRow(trimmed);
					i += 2;
					const rows: string[][] = [];
					while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
						rows.push(parseRow(lines[i]!));
						i++;
					}
					blocks.push({ kind: "table", headers, rows });
					continue;
				}

				const leadingSpaces = raw.length - raw.trimStart().length;
				const indent = Math.min(3, Math.floor(leadingSpaces / 2));

				if (trimmed.startsWith("### ")) blocks.push({ kind: "heading", level: 3, text: trimmed.slice(4) });
				else if (trimmed.startsWith("## ")) blocks.push({ kind: "heading", level: 2, text: trimmed.slice(3) });
				else if (trimmed.startsWith("# ")) blocks.push({ kind: "heading", level: 1, text: trimmed.slice(2) });
				else if (/^>\s?/.test(trimmed)) {
					const qLines: string[] = [trimmed.replace(/^>\s?/, "")];
					while (i + 1 < lines.length && /^>\s?/.test((lines[i + 1] ?? "").trim())) {
						i++;
						qLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
					}
					const firstLine = qLines[0] ?? "";
					const calloutMatch = /^\[!(IMPORTANT|NOTE|TIP|WARNING|CAUTION)\]\s*(.*)$/i.exec(firstLine);
					if (calloutMatch) {
						const tone = calloutMatch[1]!.toUpperCase() as CalloutTone;
						const rest = [calloutMatch[2], ...qLines.slice(1)].filter(Boolean).join("\n").trim();
						blocks.push({ kind: "callout", tone, body: rest });
					} else {
						blocks.push({ kind: "quote", text: qLines.join(" ") });
					}
					i++;
					continue;
				} else if (/^[-*•]\s+/.test(trimmed)) blocks.push({ kind: "ul", text: trimmed.replace(/^[-*•]\s+/, ""), indent });
				else {
					const ol = /^(\d+\.)\s+(.*)$/.exec(trimmed);
					if (ol) blocks.push({ kind: "ol", marker: ol[1]!, text: ol[2]!, indent });
					else blocks.push({ kind: "p", text: trimmed });
				}
				i++;
			}
		}
	}
	return blocks;
}

/**
 * Safe inline parser with NO lookbehind regexes (works cleanly on all Android Hermes versions).
 * Supports: ***bold italic***, **bold**, *italic*, ~~strike~~, `code`, [label](url), \(math\), and $math$.
 */
function renderInline(text: string, theme: ReturnType<typeof useTheme>["theme"]): React.ReactNode[] {
	const out: React.ReactNode[] = [];
	const re = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\\\([\s\S]+?\\\)|\$[^$\n]+\$|\*[^*\n]+\*)/g;
	let last = 0;
	let match: RegExpExecArray | null;
	let key = 0;

	while ((match = re.exec(text)) !== null) {
		if (match.index > last) {
			out.push(<Text key={key++}>{text.slice(last, match.index)}</Text>);
		}
		const tok = match[0] ?? "";
		if (tok.startsWith("***") && tok.endsWith("***") && tok.length > 6) {
			out.push(
				<Text key={key++} style={{ fontWeight: "700", fontStyle: "italic", color: theme.bold }}>
					{tok.slice(3, -3)}
				</Text>,
			);
		} else if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
			out.push(
				<Text key={key++} style={{ fontWeight: "700", color: theme.bold }}>
					{tok.slice(2, -2)}
				</Text>,
			);
		} else if (tok.startsWith("~~") && tok.endsWith("~~") && tok.length > 4) {
			out.push(
				<Text key={key++} style={{ textDecorationLine: "line-through", color: theme.textMuted }}>
					{tok.slice(2, -2)}
				</Text>,
			);
		} else if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
			out.push(
				<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>
					{` ${tok.slice(1, -1)} `}
				</Text>,
			);
		} else if (tok.startsWith("[")) {
			const m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
			if (m) {
				const url = m[2]!;
				out.push(
					<Text
						key={key++}
						onPress={() => void Linking.openURL(url).catch(() => {})}
						style={{ color: theme.accent, textDecorationLine: "underline" }}
					>
						{m[1]}
					</Text>,
				);
			} else {
				out.push(<Text key={key++}>{tok}</Text>);
			}
		} else if (tok.startsWith("\\(") && tok.endsWith("\\)")) {
			out.push(
				<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>
					{` ${formatLatex(tok.slice(2, -2))} `}
				</Text>,
			);
		} else if (tok.startsWith("$") && tok.endsWith("$")) {
			const inner = tok.slice(1, -1).trim();
			// Skip currency like "$5" or "$10.99" or "$5 and $10"
			if (!inner || /^\d+(?:[.,]\d+)?$/.test(inner) || /^\d/.test(inner) && /\s/.test(inner) && !/[\\^_=+\-*/]/.test(inner)) {
				out.push(<Text key={key++}>{tok}</Text>);
			} else {
				out.push(
					<Text key={key++} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>
						{` ${formatLatex(inner)} `}
					</Text>,
				);
			}
		} else if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
			out.push(
				<Text key={key++} style={{ fontStyle: "italic", color: theme.italic }}>
					{tok.slice(1, -1)}
				</Text>,
			);
		} else {
			out.push(<Text key={key++}>{tok}</Text>);
		}
		last = re.lastIndex;
	}
	if (last < text.length) {
		out.push(<Text key={key++}>{text.slice(last)}</Text>);
	}
	return out;
}

export const MarkdownText = React.memo(function MarkdownText({
	content,
	inlineOnly = false,
	textStyle,
}: {
	content: string;
	inlineOnly?: boolean;
	textStyle?: import("react-native").TextStyle;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const normalizedContent = useMemo(() => normalizeLatexEscapes(typeof content === "string" ? content : ""), [content]);
	const blocks = useMemo(() => (inlineOnly ? [] : parseBlocks(normalizedContent)), [normalizedContent, inlineOnly]);

	const copyBlock = useCallback(async (text: string) => {
		try {
			await Clipboard.setStringAsync(text);
			haptic.tap();
			dialog.toast("Copied to clipboard", "success");
		} catch {
			dialog.toast("Could not copy", "error");
		}
	}, [dialog]);

	if (inlineOnly) {
		if (hasLatex(normalizedContent)) {
			const fs = typeof textStyle?.fontSize === "number" ? textStyle.fontSize : 14;
			const isBold = textStyle?.fontWeight === "600" || textStyle?.fontWeight === "700";
			return <KatexWebBlock content={normalizedContent} fontSize={fs} bold={isBold} nonInteractive />;
		}
		return (
			<Text selectable style={[styles.body, { color: theme.text }, textStyle]}>
				{renderInline(normalizedContent, theme)}
			</Text>
		);
	}

	return (
		<View style={styles.root}>
			{blocks.map((b, i) => {
				if (b.kind === "hr") {
					return <View key={i} style={[styles.hr, { backgroundColor: theme.hairline }]} />;
				}
				if (b.kind === "code") {
					if (b.lang.toLowerCase() === "mermaid") {
						return <MermaidBlock key={i} code={b.body} />;
					}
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
					return (
						<View key={i} style={[styles.box, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<View style={[styles.boxHeader, { borderBottomColor: theme.hairline }]}>
								<Text style={[styles.boxLang, { color: theme.textMuted }]}>MATH</Text>
								<Pressable onPress={() => void copyBlock(b.body)} hitSlop={8} style={styles.copyBtn}>
									<Copy color={theme.textMuted} size={12} />
									<Text style={[styles.copyLabel, { color: theme.textMuted }]}>Copy</Text>
								</Pressable>
							</View>
							<View style={styles.boxPad}>
								<KatexWebBlock content={b.body} displayMode fontSize={16} />
							</View>
						</View>
					);
				}
				if (b.kind === "table") {
					return (
						<ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} style={[styles.tableWrap, { borderColor: theme.hairline }]}>
							<View>
								<View style={[styles.tableRow, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
									{b.headers.map((h, hi) => (
										<Text key={hi} selectable style={[styles.tableCell, styles.tableHeader, { color: theme.text }]}>
											{renderInline(h, theme)}
										</Text>
									))}
								</View>
								{b.rows.map((r, ri) => (
									<View key={ri} style={[styles.tableRow, { borderBottomColor: theme.hairline }]}>
										{r.map((c, ci) => (
											<Text key={ci} selectable style={[styles.tableCell, { color: theme.textMuted }]}>
												{renderInline(c, theme)}
											</Text>
										))}
									</View>
								))}
							</View>
						</ScrollView>
					);
				}
				if (b.kind === "callout") {
					const toneColor =
						b.tone === "WARNING" || b.tone === "CAUTION"
							? theme.warning
							: b.tone === "TIP"
								? theme.success
								: theme.accent;
					return (
						<View key={i} style={[styles.callout, { borderColor: toneColor, backgroundColor: theme.surface }]}>
							<Text style={[styles.calloutTitle, { color: toneColor }]}>{b.tone}</Text>
							{b.body ? (
								hasLatex(b.body) ? (
									<KatexWebBlock content={b.body} fontSize={14} />
								) : (
									<Text selectable style={[styles.body, { color: theme.text }]}>
										{renderInline(b.body, theme)}
									</Text>
								)
							) : null}
						</View>
					);
				}
				if (b.kind === "quote") {
					return (
						<View key={i} style={[styles.quote, { borderLeftColor: theme.border, backgroundColor: theme.surfaceAlt }]}>
							{hasLatex(b.text) ? (
								<KatexWebBlock content={b.text} fontSize={15} muted />
							) : (
								<Text selectable style={[styles.body, { color: theme.textMuted, fontStyle: "italic" }]}>
									{renderInline(b.text, theme)}
								</Text>
							)}
						</View>
					);
				}
				if (b.kind === "heading") {
					const st = b.level === 1 ? styles.h1 : b.level === 2 ? styles.h2 : styles.h3;
					if (hasLatex(b.text)) {
						return <KatexWebBlock key={i} content={b.text} fontSize={b.level === 1 ? 19 : b.level === 2 ? 17 : 15} bold />;
					}
					return <Text key={i} selectable style={[st, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>;
				}
				if (b.kind === "ul") {
					return (
						<View key={i} style={[styles.listRow, { paddingLeft: 4 + b.indent * 14 }]}>
							<Text style={[styles.marker, { color: theme.textMuted }]}>•</Text>
							<View style={{ flex: 1 }}>
								{hasLatex(b.text) ? (
									<KatexWebBlock content={b.text} fontSize={15} />
								) : (
									<Text selectable style={[styles.body, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>
								)}
							</View>
						</View>
					);
				}
				if (b.kind === "ol") {
					return (
						<View key={i} style={[styles.listRow, { paddingLeft: 4 + b.indent * 14 }]}>
							<Text style={[styles.marker, { color: theme.textMuted }]}>{b.marker}</Text>
							<View style={{ flex: 1 }}>
								{hasLatex(b.text) ? (
									<KatexWebBlock content={b.text} fontSize={15} />
								) : (
									<Text selectable style={[styles.body, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>
								)}
							</View>
						</View>
					);
				}
				if (hasLatex(b.text)) {
					return <KatexWebBlock key={i} content={b.text} fontSize={15} />;
				}
				return <Text key={i} selectable style={[styles.body, { color: theme.text }]}>{renderInline(b.text, theme)}</Text>;
			})}
		</View>
	);
});

const styles = StyleSheet.create({
	root: { gap: 8 },
	hr: { height: 1, width: "100%", marginVertical: 4 },
	h1: { fontSize: 19, fontWeight: "700", marginTop: 4 },
	h2: { fontSize: 17, fontWeight: "700", marginTop: 4 },
	h3: { fontSize: 15, fontWeight: "600", marginTop: 2 },
	body: { fontSize: 15, lineHeight: 23 },
	listRow: { flexDirection: "row", gap: 8 },
	marker: { fontSize: 14, lineHeight: 23, minWidth: 16 },
	quote: { borderLeftWidth: 3, borderRadius: 4, paddingHorizontal: 12, paddingVertical: 8 },
	callout: { borderLeftWidth: 3, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
	calloutTitle: { fontSize: 10, fontWeight: "700", letterSpacing: 1.1 },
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
