import React, { useCallback, useMemo } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Copy } from "lucide-react-native";
import { haptic } from "../lib/haptics";
import {
	coalesceLatexProse,
	formatLatex,
	hasLatex,
	normalizeLatexEscapes,
	parseBlocks,
	tokenizeCodeLine,
} from "../lib/markdown-blocks";
import { useTheme } from "../theme/themes";
import { useDialog } from "./DialogProvider";
import { KatexWebBlock } from "./KatexWebBlock";
import { MermaidBlock } from "./MermaidBlock";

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
						onPress={() => {
							if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {});
						}}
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
			if (!inner || /^\d+(?:[.,]\d+)?$/.test(inner) || (/^\d/.test(inner) && /\s/.test(inner) && !/[\\^_=+\-*/]/.test(inner))) {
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
	const normalizedContent = useMemo(
		() => normalizeLatexEscapes(typeof content === "string" ? content : ""),
		[content],
	);
	const blocks = useMemo(
		() => (inlineOnly ? [] : coalesceLatexProse(parseBlocks(normalizedContent))),
		[normalizedContent, inlineOnly],
	);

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
				if (b.kind === "rich_latex") {
					return <KatexWebBlock key={i} richBlocks={b.blocks} fontSize={15} />;
				}
				if (b.kind === "hr") {
					return <View key={i} style={[styles.hr, { backgroundColor: theme.hairline }]} />;
				}
				if (b.kind === "code") {
					if (b.lang.toLowerCase() === "mermaid") {
						return <MermaidBlock key={i} code={b.body} />;
					}
					const lines = b.body.split(/\r?\n/);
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
								<View>
									{lines.map((line, li) => (
										<Text key={li} selectable style={[styles.codeText, { color: theme.code }]}>
											{line.length === 0
												? " "
												: tokenizeCodeLine(line).map((tk, ti) => (
													<Text
														key={ti}
														style={{
															color:
																tk.kind === "comment"
																	? theme.textMuted
																	: tk.kind === "keyword"
																		? theme.accent
																		: tk.kind === "string"
																			? theme.success
																			: tk.kind === "number"
																				? theme.warning
																				: theme.code,
														}}
													>
														{tk.text}
													</Text>
												))}
										</Text>
									))}
								</View>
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
										<View key={hi} style={styles.tableCellWrap}>
											<Text selectable style={[styles.tableCell, styles.tableHeader, { color: theme.text }]}>
												{renderInline(h, theme)}
											</Text>
										</View>
									))}
								</View>
								{b.rows.map((r, ri) => (
									<View key={ri} style={[styles.tableRow, { borderBottomColor: theme.hairline }]}>
										{r.map((c, ci) => (
											<View key={ci} style={styles.tableCellWrap}>
												<Text selectable style={[styles.tableCell, { color: theme.textMuted }]}>
													{renderInline(c, theme)}
												</Text>
											</View>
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
	tableCellWrap: { minWidth: 104, maxWidth: 210, paddingHorizontal: 10, paddingVertical: 7 },
	tableCell: { fontSize: 13, lineHeight: 18 },
	tableHeader: { fontWeight: "700" },
});
