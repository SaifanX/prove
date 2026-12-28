import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/themes";

/**
 * Clean native Markdown + basic math renderer for unboxed tutor prose.
 * Renders headings, fenced code blocks, display/inline LaTeX chips, bullet lists,
 * **bold**, *italic*, and `code`.
 */
export function MarkdownText({ content }: { content: string }) {
	const { theme } = useTheme();
	const blocks = content.split(/```/);

	return (
		<View style={styles.root}>
			{blocks.map((block, bi) => {
				if (bi % 2 === 1) {
					const lines = block.split("\n");
					const code = lines.length > 1 && /^[a-z0-9_-]+$/i.test(lines[0]!.trim()) ? lines.slice(1).join("\n") : block;
					return (
						<View key={bi} style={[styles.codeBlock, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Text style={[styles.codeText, { color: theme.code }]}>{code.trim()}</Text>
						</View>
					);
				}
				// Split out display math $$...$$ cleanly
				const mathSplit = block.split(/\$\$([\s\S]*?)\$\$/g);
				return (
					<View key={bi} style={{ gap: 6 }}>
						{mathSplit.map((segment, si) => {
							if (si % 2 === 1) {
								return (
									<View key={si} style={[styles.mathBlock, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
										<Text style={[styles.mathText, { color: theme.code }]}>{prettifyMath(segment.trim())}</Text>
									</View>
								);
							}
							const lines = segment.split("\n");
							return (
								<View key={si} style={{ gap: 4 }}>
									{lines.map((line, li) => {
										const trimmed = line.trim();
										if (!trimmed) return null;
										if (trimmed.startsWith("### ")) {
											return <Text key={li} style={[styles.h3, { color: theme.text }]}>{renderInline(trimmed.slice(4), theme)}</Text>;
										}
										if (trimmed.startsWith("## ")) {
											return <Text key={li} style={[styles.h2, { color: theme.text }]}>{renderInline(trimmed.slice(3), theme)}</Text>;
										}
										if (trimmed.startsWith("# ")) {
											return <Text key={li} style={[styles.h1, { color: theme.text }]}>{renderInline(trimmed.slice(2), theme)}</Text>;
										}
										if (/^[-*]\s+/.test(trimmed)) {
											return (
												<View key={li} style={styles.bulletRow}>
													<Text style={[styles.bulletDot, { color: theme.textMuted }]}>•</Text>
													<Text style={[styles.body, { color: theme.text, flex: 1 }]}>{renderInline(trimmed.replace(/^[-*]\s+/, ""), theme)}</Text>
												</View>
											);
										}
										return <Text key={li} style={[styles.body, { color: theme.text }]}>{renderInline(line, theme)}</Text>;
									})}
								</View>
							);
						})}
					</View>
				);
			})}
		</View>
	);
}

function prettifyMath(tex: string): string {
	return tex
		.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1)/($2)")
		.replace(/\\cdot/g, "·")
		.replace(/\\times/g, "×")
		.replace(/\\approx/g, "≈")
		.replace(/\\neq/g, "≠")
		.replace(/\\leq/g, "≤")
		.replace(/\\geq/g, "≥")
		.replace(/\\rightarrow|\\to/g, "→")
		.replace(/\\alpha/g, "α")
		.replace(/\\beta/g, "β")
		.replace(/\\theta/g, "θ")
		.replace(/\\pi/g, "π")
		.replace(/\\sum/g, "∑")
		.replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
		.replace(/[{}]/g, "");
}

function renderInline(text: string, theme: ReturnType<typeof useTheme>["theme"]): React.ReactNode[] {
	const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$|\*[^*]+\*)/g);
	return parts.map((part, i) => {
		if (part.startsWith("**") && part.endsWith("**")) {
			return <Text key={i} style={{ fontWeight: "700", color: theme.bold }}>{part.slice(2, -2)}</Text>;
		}
		if (part.startsWith("`") && part.endsWith("`")) {
			return <Text key={i} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>{` ${part.slice(1, -1)} `}</Text>;
		}
		if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
			return <Text key={i} style={[styles.inlineCode, { color: theme.code, backgroundColor: theme.surface }]}>{` ${prettifyMath(part.slice(1, -1))} `}</Text>;
		}
		if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
			return <Text key={i} style={{ fontStyle: "italic", color: theme.italic }}>{part.slice(1, -1)}</Text>;
		}
		return <Text key={i}>{part}</Text>;
	});
}

const styles = StyleSheet.create({
	root: { gap: 8 },
	h1: { fontSize: 19, fontWeight: "700", marginTop: 4 },
	h2: { fontSize: 17, fontWeight: "700", marginTop: 4 },
	h3: { fontSize: 15, fontWeight: "600", marginTop: 2 },
	body: { fontSize: 15, lineHeight: 23 },
	bulletRow: { flexDirection: "row", gap: 8, paddingLeft: 4 },
	bulletDot: { fontSize: 15, lineHeight: 23 },
	inlineCode: { fontFamily: "monospace", fontSize: 13 },
	codeBlock: { borderWidth: 1, borderRadius: 8, padding: 12 },
	codeText: { fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
	mathBlock: { borderWidth: 1, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: "center" },
	mathText: { fontFamily: "monospace", fontSize: 14 },
});
