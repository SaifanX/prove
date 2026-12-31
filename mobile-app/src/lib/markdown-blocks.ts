export type CalloutTone = "IMPORTANT" | "NOTE" | "TIP" | "WARNING" | "CAUTION";

export type MarkdownBlock =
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

export interface RichSectionBlock {
	kind: "rich_latex";
	blocks: MarkdownBlock[];
}

export type CoalescedBlock = MarkdownBlock | RichSectionBlock;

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

export function normalizeLatexEscapes(input: string): string {
	return input
		.replace(/\\\\([a-zA-Z()[\]])/g, "\\$1")
		.replace(/\\×/g, "×")
		.replace(/\\·/g, "·")
		.replace(/\\÷/g, "÷")
		.replace(/\\±/g, "±");
}

export function hasLatex(text: string): boolean {
	if (!text) return false;
	if (!text.includes("$") && !text.includes("\\")) return false;
	return (
		/\$\$[\s\S]+?\$\$/.test(text) ||
		/\\\[[\s\S]+?\\\]/.test(text) ||
		/\\(?:frac|dfrac|tfrac|sqrt|sum|int|iint|oint|prod|lim|binom|begin\{|matrix|pmatrix|bmatrix|cases|overline|underline|stackrel|vec|hat|bar|cdot|times|div|approx|neq|leq|geq|alpha|beta|gamma|delta|theta|lambda|mu|sigma|pi|phi|omega|Omega|Delta)\b/.test(text) ||
		/(?:\^|_)\{[^}]{2,}\}/.test(text)
	);
}

export function formatLatex(input: string): string {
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

export function parseBlocks(content: string): MarkdownBlock[] {
	const blocks: MarkdownBlock[] = [];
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
						const rowCells = parseRow(lines[i]!);
						while (rowCells.length < headers.length) rowCells.push("");
						rows.push(rowCells.slice(0, Math.max(headers.length, rowCells.length)));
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

function isProseBlock(b: MarkdownBlock): b is Extract<MarkdownBlock, { kind: "p" | "heading" | "ul" | "ol" }> {
	return b.kind === "p" || b.kind === "heading" || b.kind === "ul" || b.kind === "ol";
}

/**
 * Coalesces consecutive LaTeX-rich prose blocks (`p`, `heading`, `ul`, `ol`) into a single
 * shared WebView block so derivations with 8-12 bullet points spawn 1 WebView instead of 10.
 */
export function coalesceLatexProse(blocks: MarkdownBlock[]): CoalescedBlock[] {
	const out: CoalescedBlock[] = [];
	let i = 0;
	while (i < blocks.length) {
		const cur = blocks[i]!;
		if (isProseBlock(cur) && hasLatex(cur.text)) {
			const group: MarkdownBlock[] = [cur];
			let j = i + 1;
			while (j < blocks.length) {
				const nxt = blocks[j]!;
				if (!isProseBlock(nxt)) break;
				// Include adjacent non-latex prose ONLY if followed by another latex prose block
				const nxtHasLatex = hasLatex(nxt.text);
				const afterHasLatex = j + 1 < blocks.length && isProseBlock(blocks[j + 1]!) && hasLatex((blocks[j + 1] as { text: string }).text);
				if (nxtHasLatex || afterHasLatex) {
					group.push(nxt);
					j++;
				} else {
					break;
				}
			}
			if (group.length > 1) {
				out.push({ kind: "rich_latex", blocks: group });
				i = j;
				continue;
			}
		}
		out.push(cur);
		i++;
	}
	return out;
}

export type CodeTokenKind = "plain" | "keyword" | "string" | "comment" | "number";
export interface CodeToken {
	kind: CodeTokenKind;
	text: string;
}

const CODE_KEYWORDS = new Set([
	"const", "let", "var", "function", "return", "if", "else", "for", "while", "async", "await",
	"import", "from", "export", "default", "type", "interface", "class", "extends", "new",
	"def", "in", "not", "and", "or", "True", "False", "None", "true", "false", "null", "undefined",
	"SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "DELETE",
]);

export function tokenizeCodeLine(line: string): CodeToken[] {
	const out: CodeToken[] = [];
	const re = /(\/\/.*$|#.*$|`[^`]*`|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
	let last = 0;
	let m: RegExpExecArray | null;
	while ((m = re.exec(line)) !== null) {
		if (m.index > last) out.push({ kind: "plain", text: line.slice(last, m.index) });
		const tok = m[0]!;
		if (tok.startsWith("//") || tok.startsWith("#")) {
			out.push({ kind: "comment", text: tok });
		} else if (tok.startsWith("\"") || tok.startsWith("'") || tok.startsWith("`")) {
			out.push({ kind: "string", text: tok });
		} else if (/^\d/.test(tok)) {
			out.push({ kind: "number", text: tok });
		} else if (CODE_KEYWORDS.has(tok)) {
			out.push({ kind: "keyword", text: tok });
		} else {
			out.push({ kind: "plain", text: tok });
		}
		last = re.lastIndex;
	}
	if (last < line.length) out.push({ kind: "plain", text: line.slice(last) });
	return out;
}
