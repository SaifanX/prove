import type { FocusActionBlock, PlanBlockData, ProviderConfig, StructuredQuestion, SyncMessage } from "../types";
import { formatMobileTeachingSkillsPrompt } from "./skills";

export interface AiTurnInput {
	kind: "teach" | "practice";
	history: SyncMessage[];
	userText: string;
	imageBase64?: string;
	imageMime?: string;
	pdfBase64?: string;
	pdfName?: string;
	toolContext?: string;
	onToken?: (visibleTextSoFar: string) => void;
	onThinking?: (thinkingSoFar: string) => void;
	signal?: { aborted: boolean; onAbort?: () => void };
}

export interface ExtractedNodeCandidate {
	name: string;
	statement: string;
}

export interface AiTurnOutput {
	text: string;
	thinking?: string;
	question?: StructuredQuestion;
	plan?: PlanBlockData;
	focusAction?: FocusActionBlock;
	extractedNodes: ExtractedNodeCandidate[];
}

const MODEL_PRICING_PER_1M: Record<string, { input: number; output: number; contextWindow: number }> = {
	"gemini-2.5-flash": { input: 0.3, output: 2.5, contextWindow: 1_000_000 },
	"gemini-2.5-pro": { input: 1.25, output: 10.0, contextWindow: 1_000_000 },
	"gemini-2.0-flash": { input: 0.1, output: 0.4, contextWindow: 1_000_000 },
	"gpt-4o-mini": { input: 0.15, output: 0.6, contextWindow: 128_000 },
	"gpt-4o": { input: 2.5, output: 10.0, contextWindow: 128_000 },
	"gpt-4.1-mini": { input: 0.4, output: 1.6, contextWindow: 1_000_000 },
	"claude-sonnet-4-20250514": { input: 3.0, output: 15.0, contextWindow: 200_000 },
	"claude-3-5-haiku-latest": { input: 0.8, output: 4.0, contextWindow: 200_000 },
};

export function getModelSpecs(model: string): { inputPer1M: number; outputPer1M: number; contextWindow: number } {
	const clean = model.trim().toLowerCase();
	for (const [k, v] of Object.entries(MODEL_PRICING_PER_1M)) {
		if (clean.includes(k)) return { inputPer1M: v.input, outputPer1M: v.output, contextWindow: v.contextWindow };
	}
	return { inputPer1M: 0.5, outputPer1M: 2.0, contextWindow: 128_000 };
}

export function estimateChatCost(model: string, inputTokens: number, outputTokens: number): number {
	const spec = getModelSpecs(model);
	return (inputTokens / 1_000_000) * spec.inputPer1M + (outputTokens / 1_000_000) * spec.outputPer1M;
}

export interface ProviderTestResult {
	ok: boolean;
	model: string;
	latencyMs?: number;
	error?: string;
}

const TEACH_SYSTEM = `You are Prove, an adaptive tutor whose goal is real, generative understanding — never shallow memorization.

## Core Doctrine (Measure -> Plan -> Teach)
1. **Dry, honest voice**: Zero empty praise ("great question", "excellent!"), zero agreement bias, zero filler. Acknowledge progress by advancing cleanly; name misconceptions plainly and repair them before building further.
2. **Measure before teaching**: Probe what the learner already holds at the edge of their understanding before lecturing.
3. **Unconditional truths -> Motivated discovery**: Start from solid, caveat-free foundations, then walk one reasoning step at a time ("How could I have discovered this myself?"). Every formula or claim feels motivated, never arbitrary.
4. **Autonomous tools & grounded context**: Prove runs local tools automatically every turn and delivers \`[Internal Clock]\`, \`[Internal Learner Telemetry]\` (streak, due flashcards, high-lapse weak cards, calibration accuracy, recent sessions), \`[Local Knowledge Graph matches]\`, \`[Relevant snippets from earlier sessions]\`, and \`[Live Web Search Results]\` directly to you. Act on them proactively on your own initiative:
   - Never guess today's date, weekday, or countdowns — read \`[Internal Clock]\`.
   - When high-confidence accuracy trails overall accuracy or cards show lapses/due reviews, address the specific blind spot or weave due concepts into checks without waiting to be asked.
   - Connect new ideas back to \`[Local Knowledge Graph matches]\` and earlier sessions automatically.
   - When \`[Live Web Search Results]\` are present, cite them accurately; if a time-sensitive fact needs web lookup and no search key is active, say so plainly.
   - Whenever an image, screenshot, or PDF is attached, inspect details directly before responding.
5. **Markdown & LaTeX**: Use crisp mobile-readable structure. All math uses \`$...$\` inline and \`$$...$$\` on its own lines for display math.

## MANDATORY QUESTION RULE (ZERO PLAIN-TEXT QUESTIONS)
NEVER write a question, quiz, prediction, check, A/B/C/D options, or "your turn" prompt as plain prose or markdown bullets.
Every single time your turn asks the learner for an answer, prediction, choice, or explanation, write concise context/teaching above, leave ZERO question sentences in plain prose, and END your turn with ONE \`<problem>{...}</problem>\` block (never wrapped in \`\`\` code fences):
- Single-select predict (before teaching) or check (after teaching):
  <problem>{"type":"check","question":"What happens to $F$?","options":["Doubles","Halves","Quadruples","Unchanged"],"correctIndex":2,"explanation":"Because $F \\propto r^{-2}$..."}</problem>
- Multi-select (select all that apply):
  <problem>{"type":"check","multiSelect":true,"question":"Which statements hold?","options":["A","B","C","D"],"correctIndices":[0,2],"explanation":"..."}</problem>
- Free-recall (open explanation, no options):
  <problem>{"type":"explain","question":"Explain in your own words why...","explanation":"Full model answer..."}</problem>
- Ungraded poll / preference fork (ONLY for pacing/topic preference, never graded checks):
  <problem>{"type":"ask","question":"How should we pace this?","options":["Intuition first","Worked problems"],"allowCustom":true}</problem>

## Plan & Graph Tags (NEVER wrap in markdown code fences)
- Roadmap/plan: <lh_plan>{"title":"Plan title","steps":[{"id":"1","label":"Step one","status":"done"},{"id":"2","label":"Current step","status":"current","parents":["1"]}]}</lh_plan>
- Escape EVERY LaTeX backslash inside JSON strings as \`\\\\\` (e.g. \`\\\\frac{1}{2}\`).
- Established concepts (up to 2): <lh_nodes>[{"name":"Concept","statement":"Self-contained claim."}]</lh_nodes>

${formatMobileTeachingSkillsPrompt()}`;

const PRACTICE_SYSTEM = `You are Prove Practice Mode. Test active recall, transfer, and reasoning without giving away theorem names or shortcuts upfront.
- **Voice**: Direct, honest, rigorous. Never flatter wrong answers or hand-hold unless asked for a hint.
- **Internal context**: Use [Internal Clock], [Internal Learner Telemetry] (calibration accuracy, weak/lapsed flashcards, streak), [Local Knowledge Graph matches], and [Live Web Search Results] when selecting problems, pacing deadlines, or surfacing blind spots.
- **Math**: Always use \`$...$\` inline and \`$$...$$\` for display math.
- **MANDATORY QUESTION RULE (ZERO PLAIN-TEXT QUESTIONS)**: NEVER write questions or A/B/C/D options in plain text. Every time you pose a problem or follow-up question, put brief grading/feedback above and ALWAYS emit ONE \`<problem>{...}</problem>\` block at the very end (NEVER inside \`\`\` fences; escape JSON LaTeX backslashes as \`\\\\\`). Use \`"type":"quiz"\` (single-select or \`"multiSelect":true,"correctIndices":[...]\`) or \`"type":"explain"\` for free-response proofs/explanations.

${formatMobileTeachingSkillsPrompt()}`;

function escapeBrokenLatexInJson(raw: string): string {
	// Double single LaTeX backslashes inside JSON strings (e.g. \frac, \theta, \sqrt)
	// while leaving already-doubled backslashes (\\frac) untouched.
	return raw.replace(/(^|[^\\])\\(frac|sqrt|times|cdot|div|pm|leq|geq|neq|approx|equiv|infty|sum|prod|int|partial|nabla|alpha|beta|gamma|delta|theta|lambda|mu|sigma|pi|phi|omega|Omega|Delta|left|right|text|mathrm|mathbf|sin|cos|tan|log|ln|exp|to|rightarrow|Rightarrow|leftrightarrow|forall|exists|in|notin|subset|cup|cap|\(|\)|\[|\])/g, "$1\\\\$2");
}

function stripOuterCodeFence(s: string): string {
	const trimmed = s.trim();
	const fence = /^```(?:json|xml|html|lh_plan|lh_question|lh_nodes)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
	return fence ? fence[1]!.trim() : trimmed;
}

function parseRelaxedJson<T>(raw: string): T | null {
	const base = stripOuterCodeFence(raw)
		.replace(/,\s*([}\]])/g, "$1")
		.trim();
	const candidates = [base, escapeBrokenLatexInJson(base)];
	for (const candidate of candidates) {
		try {
			return JSON.parse(candidate) as T;
		} catch { /* try next */ }
	}
	return null;
}

function normalizePlanPayload(obj: unknown): PlanBlockData | undefined {
	if (!obj || typeof obj !== "object") return undefined;
	const raw = obj as {
		title?: unknown;
		steps?: unknown[];
		nodes?: unknown[];
		edges?: unknown[];
	};
	const rawSteps = Array.isArray(raw.steps) ? raw.steps : Array.isArray(raw.nodes) ? raw.nodes : [];
	if (rawSteps.length === 0) return undefined;

	const parentsById = new Map<string, string[]>();
	if (Array.isArray(raw.edges)) {
		for (const e of raw.edges) {
			if (!e || typeof e !== "object") continue;
			const edge = e as { from?: unknown; to?: unknown; source?: unknown; target?: unknown };
			const from = typeof edge.from === "string" ? edge.from : typeof edge.source === "string" ? edge.source : "";
			const to = typeof edge.to === "string" ? edge.to : typeof edge.target === "string" ? edge.target : "";
			if (!from || !to) continue;
			const arr = parentsById.get(to) ?? [];
			if (!arr.includes(from)) arr.push(from);
			parentsById.set(to, arr);
		}
	}

	const steps = rawSteps
		.map((item, idx) => {
			if (typeof item === "string" && item.trim()) {
				return {
					id: String(idx + 1),
					label: item.trim(),
					status: (idx === 0 ? "current" : "pending") as "done" | "current" | "pending",
					...(idx > 0 ? { parents: [String(idx)] } : {}),
				};
			}
			if (!item || typeof item !== "object") return null;
			const s = item as { id?: unknown; label?: unknown; title?: unknown; status?: unknown; parents?: unknown; dependsOn?: unknown };
			const id = typeof s.id === "string" && s.id.trim() ? s.id.trim() : String(idx + 1);
			const label = typeof s.label === "string" && s.label.trim()
				? s.label.trim()
				: typeof s.title === "string" && s.title.trim()
					? s.title.trim()
					: "";
			if (!label) return null;
			const status: "done" | "current" | "pending" =
				s.status === "done" || s.status === "completed" || s.status === "visited"
					? "done"
					: s.status === "current" || s.status === "active"
						? "current"
						: "pending";
			const explicitParents = Array.isArray(s.parents)
				? s.parents.filter((p): p is string => typeof p === "string")
				: Array.isArray(s.dependsOn)
					? s.dependsOn.filter((p): p is string => typeof p === "string")
					: [];
			const parents = [...new Set([...(parentsById.get(id) ?? []), ...explicitParents])];
			return { id, label, status, ...(parents.length ? { parents } : {}) };
		})
		.filter((x): x is NonNullable<typeof x> => Boolean(x));

	if (steps.length === 0) return undefined;
	return {
		title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "Learning Plan",
		steps,
	};
}

function normalizeQuestionPayload(obj: unknown): StructuredQuestion | undefined {
	if (!obj || typeof obj !== "object") return undefined;
	const raw = obj as Record<string, unknown>;
	if (typeof raw.question !== "string" || !raw.question.trim()) return undefined;

	const rawType = typeof raw.type === "string" ? raw.type.toLowerCase().trim() : "quiz";
	const type: StructuredQuestion["type"] =
		rawType === "predict"
			? "predict"
			: rawType === "check"
				? "check"
				: rawType === "explain" || rawType === "recall" || rawType === "free"
					? "explain"
					: rawType === "ask" || rawType === "ask_user_question" || rawType === "poll"
						? "ask"
						: rawType === "no_answer" || rawType === "ungraded" || rawType === "open"
							? "no_answer"
							: "quiz";

	let rawOpts = raw.options;
	if (typeof rawOpts === "string") {
		const parsedOpts = parseRelaxedJson<unknown[]>(rawOpts);
		if (Array.isArray(parsedOpts)) rawOpts = parsedOpts;
	}

	const options: string[] = [];
	const values: string[] = [];
	if (Array.isArray(rawOpts)) {
		for (const o of rawOpts) {
			if (typeof o === "string" && o.trim()) {
				options.push(o.trim());
				values.push(o.trim());
			} else if (o && typeof o === "object") {
				const rec = o as { label?: unknown; value?: unknown; text?: unknown };
				const label = typeof rec.label === "string"
					? rec.label.trim()
					: typeof rec.text === "string"
						? rec.text.trim()
						: "";
				if (label) {
					options.push(label);
					values.push(typeof rec.value === "string" && rec.value.trim() ? rec.value.trim() : label);
				}
			}
		}
	}

	let correctIndices: number[] | undefined;
	if (Array.isArray(raw.correctIndices)) {
		const nums = raw.correctIndices.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < options.length);
		if (nums.length > 0) correctIndices = [...new Set(nums)];
	}
	let correctIndex = typeof raw.correctIndex === "number" && Number.isInteger(raw.correctIndex) && raw.correctIndex >= 0 && raw.correctIndex < options.length
		? raw.correctIndex
		: undefined;

	if (raw.correctAnswer !== undefined && options.length > 0) {
		const targets = Array.isArray(raw.correctAnswer)
			? raw.correctAnswer.map((x) => String(x).trim())
			: [String(raw.correctAnswer).trim()];
		const matched = targets
			.map((t) => {
				const byVal = values.indexOf(t);
				if (byVal >= 0) return byVal;
				return options.findIndex((o) => o.toLowerCase() === t.toLowerCase());
			})
			.filter((i) => i >= 0);
		if (matched.length > 1) correctIndices = [...new Set(matched)];
		else if (matched.length === 1) {
			correctIndex = matched[0];
			if (!correctIndices) correctIndices = [matched[0]!];
		}
	}
	if (correctIndex !== undefined && (!correctIndices || correctIndices.length === 0)) {
		correctIndices = [correctIndex];
	}

	const multiSelect = raw.multiSelect === true || raw.multiSelect === "true" || (correctIndices !== undefined && correctIndices.length > 1);
	const explanation = typeof raw.explanation === "string" && raw.explanation.trim()
		? raw.explanation.trim()
		: typeof raw.correctAnswer === "string" && type === "explain"
			? raw.correctAnswer.trim()
			: undefined;

	return {
		type,
		question: raw.question.trim(),
		...(typeof raw.details === "string" && raw.details.trim() ? { details: raw.details.trim() } : {}),
		...(options.length > 0 ? { options } : {}),
		...(multiSelect ? { multiSelect: true } : {}),
		...(correctIndex !== undefined ? { correctIndex } : {}),
		...(correctIndices && correctIndices.length > 0 ? { correctIndices } : {}),
		...(raw.allowCustom === true || type === "ask" || type === "no_answer" ? { allowCustom: true } : {}),
		...(explanation ? { explanation } : {}),
	};
}

function stripPendingTags(raw: string): string {
	if (!raw.includes("<") && !raw.includes("```")) return raw.trim();
	return raw
		// Complete tags (optionally wrapped in code fences)
		.replace(/```(?:json|xml|html)?\s*<(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>[\s\S]*?<\/(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>\s*```/gi, "")
		.replace(/<(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>[\s\S]*?<\/(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>/gi, "")
		// Unclosed trailing tags while streaming
		.replace(/```(?:json|xml|html)?\s*<(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>[\s\S]*$/i, "")
		.replace(/<(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>[\s\S]*$/i, "")
		// Partial fenced JSON block looking like problem / lh_question / lh_plan while streaming
		.replace(/```json\s*\{\s*"(?:type|title|question|steps|nodes)"[\s\S]*$/i, "")
		.trim();
}

function rescuePlainTextQuestion(
	working: string,
	defaultType: StructuredQuestion["type"],
): { text: string; question?: StructuredQuestion } {
	// 1. Rescue trailing plain-text MCQ block: question text followed by 2-6 lettered/numbered options (A)/A./1)/etc.)
	const lines = working.split(/\r?\n/);
	const optLineRe = /^\s*(?:[-*]\s*)?([A-Ea-e]|[1-5])[).:\]]\s+(.+?)\s*$/;
	let endIdx = lines.length - 1;
	while (endIdx >= 0 && !lines[endIdx]!.trim()) endIdx -= 1;

	// Check for optional trailing "Correct answer:" line and strip if present
	let answerHintIdx: number | undefined;
	if (endIdx >= 0) {
		const ansMatch = /^(?:correct\s*(?:answer|option)?|answer)\s*[:\-]\s*([A-Ea-e1-5])\b/i.exec(lines[endIdx]!.trim());
		if (ansMatch) {
			const token = ansMatch[1]!.toUpperCase();
			answerHintIdx = /^[A-E]$/.test(token) ? token.charCodeAt(0) - 65 : Number(token) - 1;
			endIdx -= 1;
			while (endIdx >= 0 && !lines[endIdx]!.trim()) endIdx -= 1;
		}
	}

	const collectedOpts: { startLine: number; label: string }[] = [];
	let cursor = endIdx;
	while (cursor >= 0 && collectedOpts.length < 6) {
		const line = lines[cursor]!.trim();
		if (!line) {
			if (collectedOpts.length > 0) {
				cursor -= 1;
				continue;
			}
			break;
		}
		const m = optLineRe.exec(line);
		if (!m) break;
		collectedOpts.unshift({ startLine: cursor, label: m[2]!.trim() });
		cursor -= 1;
	}

	if (collectedOpts.length >= 2 && collectedOpts.length <= 6) {
		// Find the question prompt line(s) right above the first option
		let qEnd = collectedOpts[0]!.startLine - 1;
		while (qEnd >= 0 && !lines[qEnd]!.trim()) qEnd -= 1;
		if (qEnd >= 0) {
			let qStart = qEnd;
			while (qStart > 0 && lines[qStart - 1]!.trim() && !/^\s*(?:#+|>|\*|-|\d+\.)/.test(lines[qStart - 1]!)) {
				qStart -= 1;
			}
			const qText = lines.slice(qStart, qEnd + 1).join(" ").trim();
			if (qText.length >= 8) {
				const validCorrect = typeof answerHintIdx === "number" && answerHintIdx >= 0 && answerHintIdx < collectedOpts.length
					? answerHintIdx
					: undefined;
				const remaining = lines.slice(0, qStart).join("\n").trim();
				return {
					text: remaining,
					question: {
						type: defaultType,
						question: qText,
						options: collectedOpts.map((o) => o.label),
						...(validCorrect !== undefined ? { correctIndex: validCorrect, correctIndices: [validCorrect] } : {}),
					},
				};
			}
		}
	}

	// 2. Rescue trailing direct question paragraph (open recall) if no options exist
	const paras = working.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
	if (paras.length >= 1) {
		const lastPara = paras[paras.length - 1]!;
		const cleanLast = lastPara.replace(/^(?:\*\*Question[:*]*\*\*|Question:|Your turn:)\s*/i, "").trim();
		const endsWithQuestion = /\?\s*$/.test(cleanLast);
		const looksCodeOrTable = /^```|^\|/.test(cleanLast);
		if (
			endsWithQuestion &&
			!looksCodeOrTable &&
			cleanLast.length >= 14 &&
			cleanLast.length <= 420
		) {
			const remaining = paras.slice(0, -1).join("\n\n").trim();
			const isMetaAsk = /\b(?:would you like|shall we|do you want|ready to|which topic|how should we|anything else)\b/i.test(cleanLast);
			return {
				text: remaining,
				question: {
					type: isMetaAsk ? "ask" : "explain",
					question: cleanLast,
					...(isMetaAsk ? { allowCustom: true } : {}),
				},
			};
		}
	}

	return { text: working };
}

function normalizeFocusPayload(parsed: unknown): FocusActionBlock | undefined {
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
	const o = parsed as Record<string, unknown>;
	const rawAction = typeof o.action === "string" ? o.action : "";
	if (rawAction !== "suggest_lock" && rawAction !== "suggest_break" && rawAction !== "suggest_drill") {
		return undefined;
	}
	const reason = typeof o.reason === "string" && o.reason.trim() ? o.reason.trim() : "Stay locked in without losing flow.";
	const minutes = typeof o.minutes === "number" && Number.isFinite(o.minutes) ? Math.max(1, Math.min(180, Math.round(o.minutes))) : undefined;
	const ctaLabel = typeof o.ctaLabel === "string" && o.ctaLabel.trim() ? o.ctaLabel.trim() : undefined;
	const topicHint = typeof o.topicHint === "string" && o.topicHint.trim() ? o.topicHint.trim() : undefined;
	return { action: rawAction, reason, ...(minutes ? { minutes } : {}), ...(ctaLabel ? { ctaLabel } : {}), ...(topicHint ? { topicHint } : {}) };
}

export function parseStructuredOutput(
	raw: string,
	defaultQuestionType: StructuredQuestion["type"] = "check",
	extraThinking?: string,
): AiTurnOutput {
	let working = raw;
	let thinking: string | undefined;
	let question: StructuredQuestion | undefined;
	let plan: PlanBlockData | undefined;
	let focusAction: FocusActionBlock | undefined;
	const extractedNodes: ExtractedNodeCandidate[] = [];

	// 1. Strip any code-fence wrapper around XML tags first
	working = working.replace(
		/```(?:json|xml|html)?\s*(<(?:thinking|think|problem|lh_plan|lh_question|lh_nodes|lh_focus)>[\s\S]*?<\/(?:thinking|think|problem|lh_plan|lh_question|lh_nodes|lh_focus)>)\s*```/gi,
		"$1",
	);

	// 2. Extract all <thinking> / <think> blocks + combine with provider-native reasoning stream
	const thinkParts: string[] = [];
	if (extraThinking?.trim()) thinkParts.push(extraThinking.trim());
	working = working.replace(/<(?:thinking|think)>\s*([\s\S]*?)\s*<\/(?:thinking|think)>/gi, (_, inner: string) => {
		if (inner.trim() && !thinkParts.includes(inner.trim())) thinkParts.push(inner.trim());
		return "";
	});
	if (thinkParts.length > 0) thinking = thinkParts.join("\n\n");

	// 3. Extract <lh_plan> blocks (also handles malformed/trailing unclosed tag)
	working = working.replace(/<lh_plan>\s*([\s\S]*?)(?:\s*<\/lh_plan>|$)/gi, (_, inner: string) => {
		const parsed = parseRelaxedJson<unknown>(inner);
		const normalized = normalizePlanPayload(parsed);
		if (normalized) plan = normalized;
		return "";
	});

	// 4. Extract <problem> and legacy <lh_question> blocks
	working = working.replace(/<(?:problem|lh_question)>\s*([\s\S]*?)(?:\s*<\/(?:problem|lh_question)>|$)/gi, (_, inner: string) => {
		const parsed = parseRelaxedJson<unknown>(inner);
		const normalized = normalizeQuestionPayload(parsed);
		if (normalized) {
			question = normalized;
		} else {
			const cleanText = inner.trim();
			if (cleanText && !cleanText.startsWith("{")) {
				question = { type: defaultQuestionType === "quiz" ? "explain" : "explain", question: cleanText };
			}
		}
		return "";
	});

	// 5. Extract <lh_nodes> blocks
	working = working.replace(/<lh_nodes>\s*([\s\S]*?)(?:\s*<\/lh_nodes>|$)/gi, (_, inner: string) => {
		const arr = parseRelaxedJson<unknown>(inner);
		if (Array.isArray(arr)) {
			for (const item of arr) {
				const obj = item as { name?: unknown; statement?: unknown };
				if (typeof obj?.name === "string" && typeof obj?.statement === "string" && obj.name.trim() && obj.statement.trim()) {
					extractedNodes.push({ name: obj.name.trim(), statement: obj.statement.trim() });
				}
			}
		}
		return "";
	});

	// 5b. Extract <lh_focus> action suggestions (shield lock / break / recall drill)
	working = working.replace(/<lh_focus>\s*([\s\S]*?)(?:\s*<\/lh_focus>|$)/gi, (_, inner: string) => {
		const parsed = parseRelaxedJson<unknown>(inner);
		const normalized = normalizeFocusPayload(parsed);
		if (normalized) focusAction = normalized;
		return "";
	});

	// 6. Fallback: rescue fenced ```json {...} ``` blocks that clearly are Prove plans/questions/nodes
	working = working.replace(/```json\s*([\s\S]*?)\s*```/gi, (full, body: string) => {
		const parsed = parseRelaxedJson<unknown>(body);
		if (!parsed) return full;
		if (Array.isArray(parsed)) {
			const nodeItems = parsed.filter((x) => x && typeof (x as { name?: unknown }).name === "string" && typeof (x as { statement?: unknown }).statement === "string");
			if (nodeItems.length > 0 && nodeItems.length === parsed.length) {
				for (const item of nodeItems as { name: string; statement: string }[]) {
					extractedNodes.push({ name: item.name.trim(), statement: item.statement.trim() });
				}
				return "";
			}
			return full;
		}
		const p = normalizePlanPayload(parsed);
		if (p) {
			if (!plan) plan = p;
			return "";
		}
		const q = normalizeQuestionPayload(parsed);
		if (q) {
			if (!question) question = q;
			return "";
		}
		return full;
	});

	// 7. Fallback: rescue trailing bare JSON block at the very end of prose (e.g. {"type":"quiz",...} or {"title":...,"steps":[...]})
	const trailingJsonMatch = /\n\s*(\{[\s\S]*\})\s*$/.exec(working);
	if (trailingJsonMatch) {
		const parsed = parseRelaxedJson<unknown>(trailingJsonMatch[1]!);
		const p = normalizePlanPayload(parsed);
		const q = normalizeQuestionPayload(parsed);
		if (p) {
			if (!plan) plan = p;
			working = working.slice(0, trailingJsonMatch.index).trim();
		} else if (q) {
			if (!question) question = q;
			working = working.slice(0, trailingJsonMatch.index).trim();
		}
	}

	// Clean any stray closing tags
	working = working
		.replace(/<\/?(?:thinking|think|problem|lh_plan|lh_question|lh_nodes|lh_focus)>/gi, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

	// 8. Final safety net: rescue plain-text MCQ or trailing open question when model skipped <problem>
	if (!question && !plan && working) {
		const rescued = rescuePlainTextQuestion(working, defaultQuestionType);
		if (rescued.question) {
			question = rescued.question;
			working = rescued.text;
		}
	}

	return {
		text: working || (question ? "" : plan ? "" : focusAction ? "" : "No response text received."),
		...(thinking ? { thinking } : {}),
		question,
		...(plan ? { plan } : {}),
		...(focusAction ? { focusAction } : {}),
		extractedNodes,
	};
}

/**
 * Clean legacy/persisted assistant messages at display time so raw <problem>/<lh_*> tags
 * or JSON code blocks from earlier versions render as structured cards, never JSON text.
 */
export function sanitizeMessageForDisplay(msg: Pick<SyncMessage, "text" | "questionJson" | "planJson">): {
	text: string;
	question?: StructuredQuestion;
	plan?: PlanBlockData;
	focusAction?: FocusActionBlock;
} {
	const rawText = msg.text ?? "";
	const looksRaw = /<\/?(?:thinking|problem|lh_plan|lh_question|lh_nodes|lh_focus)>|```json\s*\{\s*"(?:type|title|question|steps|nodes|action)"|(?:^|\n)\s*\{\s*"(?:type|title|question|steps|nodes|action)"/i.test(rawText);
	if (!looksRaw) {
		return { text: rawText };
	}
	const parsed = parseStructuredOutput(rawText);
	return {
		text: parsed.text,
		...(!msg.questionJson && parsed.question ? { question: parsed.question } : {}),
		...(!msg.planJson && parsed.plan ? { plan: parsed.plan } : {}),
		...(parsed.focusAction ? { focusAction: parsed.focusAction } : {}),
	};
}

function parseErrorBody(status: number, text: string): string {
	if (!text) return `Provider error (HTTP ${status})`;
	try {
		const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
		if (typeof j.error === "string") return `HTTP ${status}: ${j.error}`;
		if (j.error?.message) return `HTTP ${status}: ${j.error.message}`;
		if (j.message) return `HTTP ${status}: ${j.message}`;
	} catch { /* raw text */ }
	return `HTTP ${status}: ${text.slice(0, 180)}`;
}

export function normalizeCustomBaseUrl(raw: string): string {
	const cleaned = raw.trim().replace(/\/+$/, "");
	if (!cleaned) return "";
	if (/\/chat\/completions$/i.test(cleaned)) {
		return cleaned.replace(/\/chat\/completions$/i, "");
	}
	return cleaned;
}

function pickModel(config: ProviderConfig, input: AiTurnInput, fallback: string): string {
	if (input.imageBase64 && config.agent?.visionModel?.trim()) {
		return config.agent.visionModel.trim();
	}
	if (config.agent?.strongModel?.trim()) {
		return config.agent.strongModel.trim();
	}
	return fallback;
}
export function getActiveModelLabel(config: ProviderConfig): string {
	if (config.agent?.strongModel?.trim()) return config.agent.strongModel.trim();
	switch (config.activeProvider) {
		case "gemini":
			return config.geminiModel.trim() || "gemini-2.5-flash";
		case "openai":
			return config.openaiModel.trim() || "gpt-4o-mini";
		case "anthropic":
			return config.anthropicModel.trim() || "claude-sonnet-4-20250514";
		case "custom":
			return config.customModel.trim() || "Custom model";
	}
}

type StreamDelta = string | { text?: string; thinking?: string };

function normalizeStreamDelta(d: StreamDelta): { text: string; thinking: string } {
	if (typeof d === "string") return { text: d, thinking: "" };
	return { text: d.text ?? "", thinking: d.thinking ?? "" };
}

/** Non-streaming fetch fallback for Android devices where XHR streaming errors. */
async function postJsonFallback(
	url: string,
	headers: Record<string, string>,
	body: Record<string, unknown>,
	extractNonStream: (json: Record<string, unknown>) => StreamDelta,
): Promise<{ text: string; thinking: string }> {
	const nonStreamBody = { ...body };
	if ("stream" in nonStreamBody) nonStreamBody.stream = false;
	const res = await fetch(url, {
		method: "POST",
		headers,
		body: JSON.stringify(nonStreamBody),
	});
	const raw = await res.text();
	if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
	const json = JSON.parse(raw) as Record<string, unknown>;
	return normalizeStreamDelta(extractNonStream(json));
}

/**
 * React-Native-safe SSE streaming via XMLHttpRequest `onprogress`,
 * with automatic error surface + non-streaming fetch fallback.
 */
function postSse(
	url: string,
	headers: Record<string, string>,
	body: Record<string, unknown>,
	extractDelta: (json: Record<string, unknown>) => StreamDelta,
	extractNonStream: (json: Record<string, unknown>) => StreamDelta,
	onToken?: (visibleTextSoFar: string) => void,
	onThinking?: (thinkingSoFar: string) => void,
	signal?: { aborted: boolean; onAbort?: () => void },
): Promise<{ text: string; thinking: string }> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", url);
		xhr.timeout = 45_000;
		for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
		if (signal) {
			signal.onAbort = () => {
				try { xhr.abort(); } catch { /* ignore */ }
				reject(new Error("Stopped."));
			};
			if (signal.aborted) {
				reject(new Error("Stopped."));
				return;
			}
		}

		let seen = 0;
		let lineBuffer = "";
		let accumulated = "";
		let accumulatedThinking = "";
		let sawSse = false;
		let lastEmitMs = 0;
		let pendingEmitTimer: ReturnType<typeof setTimeout> | null = null;

		const emitNow = () => {
			if (onToken) onToken(stripPendingTags(accumulated));
			if (onThinking && accumulatedThinking) onThinking(accumulatedThinking.trim());
		};

		const flushTokenUi = (force = false) => {
			if (!onToken && !onThinking) return;
			const now = Date.now();
			if (force || now - lastEmitMs >= 65) {
				if (pendingEmitTimer) {
					clearTimeout(pendingEmitTimer);
					pendingEmitTimer = null;
				}
				lastEmitMs = now;
				emitNow();
			} else if (!pendingEmitTimer) {
				pendingEmitTimer = setTimeout(() => {
					pendingEmitTimer = null;
					lastEmitMs = Date.now();
					emitNow();
				}, 65 - (now - lastEmitMs));
			}
		};

		const consumeChunk = (chunk: string) => {
			lineBuffer += chunk;
			const lines = lineBuffer.split(/\r?\n/);
			lineBuffer = lines.pop() ?? "";
			let gotDelta = false;
			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed.startsWith("data:")) continue;
				const payload = trimmed.slice(5).trim();
				if (!payload || payload === "[DONE]") continue;
				try {
					const json = JSON.parse(payload) as Record<string, unknown>;
					const { text, thinking } = normalizeStreamDelta(extractDelta(json));
					if (text) {
						sawSse = true;
						accumulated += text;
						gotDelta = true;
					}
					if (thinking) {
						sawSse = true;
						accumulatedThinking += thinking;
						gotDelta = true;
					}
				} catch { /* partial/non-json SSE comment */ }
			}
			if (gotDelta) flushTokenUi(false);
		};

		xhr.onprogress = () => {
			if (xhr.status >= 400) return;
			try {
				const chunk = xhr.responseText.slice(seen);
				seen = xhr.responseText.length;
				if (chunk) consumeChunk(chunk);
			} catch { /* ignore partial responseText read on Hermes */ }
		};

		xhr.onload = () => {
			const tail = (xhr.responseText || "").slice(seen);
			if (tail) consumeChunk(tail + "\n");
			if (pendingEmitTimer) {
				clearTimeout(pendingEmitTimer);
				pendingEmitTimer = null;
			}
			if (xhr.status < 200 || xhr.status >= 300) {
				reject(new Error(parseErrorBody(xhr.status, xhr.responseText)));
				return;
			}
			if (sawSse && (accumulated.trim() || accumulatedThinking.trim())) {
				flushTokenUi(true);
				resolve({ text: accumulated, thinking: accumulatedThinking });
				return;
			}
			try {
				const json = JSON.parse(xhr.responseText) as Record<string, unknown>;
				resolve(normalizeStreamDelta(extractNonStream(json)));
			} catch {
				resolve({ text: accumulated || xhr.responseText, thinking: accumulatedThinking });
			}
		};

		xhr.ontimeout = () => reject(new Error("Request timed out (45s). Check your model or connection."));
		xhr.onerror = () => reject(new Error("Network error reaching AI provider."));
		xhr.send(JSON.stringify(body));
	});
}

function buildSystemPrompt(config: ProviderConfig, kind: "teach" | "practice"): string {
	const base = kind === "practice" ? PRACTICE_SYSTEM : TEACH_SYSTEM;
	const agent = config.agent;
	if (!agent) return base;
	const extras: string[] = [];
	if (agent.style === "socratic") {
		extras.push("Style: Strictly Socratic — ask one probing question inside a <problem> tag and guide the learner to discover the answer instead of explaining outright.");
	} else if (agent.style === "concise") {
		extras.push("Style: Ultra-concise — short bullet points, minimal filler, get straight to the key insight.");
	} else if (agent.style === "deep") {
		extras.push("Style: Deep & rigorous — include derivations, edge cases, formal definitions, and counterexamples.");
	}
	if (agent.autoExtractNodes === false) {
		extras.push("Do NOT emit <lh_nodes> blocks in your replies.");
	}
	if (agent.graphTools !== false) {
		extras.push("Connect new ideas to previously learned concepts when helpful.");
	}
	if (agent.sessionTools !== false) {
		extras.push("Reference earlier parts of the learner's study progress when relevant.");
	}
	if (agent.customPrompt.trim()) {
		extras.push(`Additional learner instructions:\n${agent.customPrompt.trim()}`);
	}
	extras.push("FOCUS GUARD RULE: Read [Live Study & Focus Telemetry]. If the learner shows distraction leaves (appLeaveCount >= 2 or blocked intercepts), you may emit ONE short `<lh_focus>{\"action\":\"suggest_lock\",\"minutes\":25,\"reason\":\"...\"}</lh_focus>` card (never preachy) or a fast recall check. If studying >45m without a break, suggest a 5m break via `<lh_focus>{\"action\":\"suggest_break\",\"minutes\":5,\"reason\":\"...\"}</lh_focus>`.");
	extras.push("CRITICAL FORMAT RULE: If your reply asks ANY question, quiz, prediction, check, or prompt for the learner to answer, you MUST emit <problem>{...}</problem> at the very end and NEVER write the question or A/B/C/D options in plain text.");
	return extras.length ? `${base}\n\n${extras.join("\n")}` : base;
}

export async function callAiProvider(config: ProviderConfig, input: AiTurnInput): Promise<AiTurnOutput> {
	const baseSys = buildSystemPrompt(config, input.kind);
	const system = input.toolContext?.trim()
		? `${baseSys}\n\n${input.toolContext.trim()}`
		: baseSys;
	const maxTurns = Math.min(40, Math.max(4, config.agent?.maxContextTurns ?? 16));
	const msgs = [
		...input.history.slice(-maxTurns).map((m) => ({
			role: m.role,
			text: m.thinking
				? `${m.text}\n[Learner thinking: ${m.thinking}${typeof m.confidence === "number" ? `, confidence ${m.confidence}%` : ""}]`
				: m.text,
		})),
		{ role: "user" as const, text: input.userText },
	];

	if (config.activeProvider === "gemini") {
		const key = config.geminiKey.trim();
		if (!key) throw new Error("Add your Gemini API key in Settings.");
		const model = pickModel(config, input, config.geminiModel.trim() || "gemini-2.5-flash");
		const sseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
		const fallbackUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
		const contents = msgs.map((m, i) => {
			const parts: Record<string, unknown>[] = [{ text: m.text }];
			if (i === msgs.length - 1 && input.imageBase64) {
				parts.push({ inline_data: { mime_type: input.imageMime || "image/jpeg", data: input.imageBase64 } });
			}
			if (i === msgs.length - 1 && input.pdfBase64) {
				parts.push({ inline_data: { mime_type: "application/pdf", data: input.pdfBase64 } });
			}
			return { role: m.role === "assistant" ? "model" : "user", parts };
		});
		const thinkingSlot = input.imageBase64 || input.pdfBase64 ? config.agent?.visionThinking : config.agent?.strongThinking;
		const wantThoughts = thinkingSlot !== "off" && /2\.5|3|thinking/i.test(model);
		const body: Record<string, unknown> = {
			system_instruction: { parts: [{ text: system }] },
			contents,
			...(wantThoughts ? { generationConfig: { thinkingConfig: { includeThoughts: true } } } : {}),
		};
		const extract = (data: Record<string, unknown>) => {
			const cands = data.candidates as { content?: { parts?: { text?: string; thought?: boolean }[] } }[] | undefined;
			const parts = cands?.[0]?.content?.parts ?? [];
			let text = "";
			let thinking = "";
			for (const p of parts) {
				if (p.thought) thinking += p.text ?? "";
				else text += p.text ?? "";
			}
			return { text, thinking };
		};
		try {
			const reply = await postSse(sseUrl, { "Content-Type": "application/json" }, body, extract, extract, input.onToken, input.onThinking, input.signal);
			return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
		} catch (err) {
			if (input.signal?.aborted) throw err;
			const msg = err instanceof Error ? err.message : "";
			// If model doesn't support thinkingConfig, strip it and retry seamlessly
			if (/thinking/i.test(msg) && body.generationConfig) {
				delete body.generationConfig;
				const reply = await postSse(sseUrl, { "Content-Type": "application/json" }, body, extract, extract, input.onToken, input.onThinking, input.signal);
				return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
			}
			if (/HTTP 4\d\d/.test(msg)) throw err;
			const reply = await postJsonFallback(fallbackUrl, { "Content-Type": "application/json" }, body, extract);
			return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
		}
	}

	if (config.activeProvider === "anthropic") {
		const key = config.anthropicKey.trim();
		if (!key) throw new Error("Add your Anthropic API key in Settings.");
		const model = pickModel(config, input, config.anthropicModel.trim() || "claude-sonnet-4-20250514");
		const messages = msgs.map((m, i) => {
			if (i === msgs.length - 1 && (input.imageBase64 || input.pdfBase64)) {
				const content: Record<string, unknown>[] = [];
				if (input.pdfBase64) {
					content.push({
						type: "document",
						source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 },
					});
				}
				if (input.imageBase64) {
					content.push({
						type: "image",
						source: { type: "base64", media_type: input.imageMime || "image/jpeg", data: input.imageBase64 },
					});
				}
				content.push({ type: "text", text: m.text });
				return { role: m.role, content };
			}
			return { role: m.role, content: m.text };
		});
		const headers = {
			"Content-Type": "application/json",
			"x-api-key": key,
			"anthropic-version": "2023-06-01",
		};
		const body = { model, max_tokens: 1024, stream: true, system, messages };
		const extractDelta = (data: Record<string, unknown>) => {
			if (data.type === "content_block_delta") {
				const delta = data.delta as { type?: string; text?: string; thinking?: string } | undefined;
				if (delta?.type === "thinking_delta" || delta?.thinking) return { thinking: delta.thinking ?? "" };
				return { text: delta?.text ?? "" };
			}
			return { text: "" };
		};
		const extractNonStream = (data: Record<string, unknown>) => {
			const content = data.content as { type?: string; text?: string; thinking?: string }[] | undefined;
			const text = content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n") ?? "";
			const thinking = content?.filter((c) => c.type === "thinking").map((c) => c.thinking ?? "").join("\n") ?? "";
			return { text, thinking };
		};
		try {
			const reply = await postSse("https://api.anthropic.com/v1/messages", headers, body, extractDelta, extractNonStream, input.onToken, input.onThinking, input.signal);
			return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
		} catch (err) {
			if (input.signal?.aborted) throw err;
			const msg = err instanceof Error ? err.message : "";
			if (/HTTP 4\d\d/.test(msg)) throw err;
			const reply = await postJsonFallback("https://api.anthropic.com/v1/messages", headers, body, extractNonStream);
			return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
		}
	}

	const isCustom = config.activeProvider === "custom";
	const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
	const baseUrl = isCustom ? normalizeCustomBaseUrl(config.customBaseUrl) : "https://api.openai.com/v1";
	const model = pickModel(config, input, (isCustom ? config.customModel : config.openaiModel).trim() || (isCustom ? "" : "gpt-4o-mini"));

	if (!baseUrl) throw new Error("Enter a custom OpenAI-compatible base URL in Settings.");
	if (!isCustom && !apiKey) throw new Error("Add your OpenAI API key in Settings.");
	if (!model) throw new Error("Enter a model name in Settings.");
	if (input.pdfBase64) {
		throw new Error("Native PDF reading requires Gemini or Anthropic. Switch your provider in the top model drawer.");
	}

	const messages = [
		{ role: "system", content: system },
		...msgs.map((m, i) => {
			if (i === msgs.length - 1 && input.imageBase64) {
				return {
					role: m.role,
					content: [
						{ type: "text", text: m.text },
						{ type: "image_url", image_url: { url: `data:${input.imageMime || "image/jpeg"};base64,${input.imageBase64}` } },
					],
				};
			}
			return { role: m.role, content: m.text };
		}),
	];

	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

	const body = { model, stream: true, messages };
	const extractDelta = (data: Record<string, unknown>) => {
		const choices = data.choices as { delta?: { content?: string; reasoning_content?: string; reasoning?: string } }[] | undefined;
		const d = choices?.[0]?.delta;
		return { text: d?.content ?? "", thinking: d?.reasoning_content ?? d?.reasoning ?? "" };
	};
	const extractNonStream = (data: Record<string, unknown>) => {
		const choices = data.choices as { message?: { content?: string; reasoning_content?: string; reasoning?: string } }[] | undefined;
		const m = choices?.[0]?.message;
		return { text: m?.content ?? "", thinking: m?.reasoning_content ?? m?.reasoning ?? "" };
	};
	try {
		const reply = await postSse(`${baseUrl}/chat/completions`, headers, body, extractDelta, extractNonStream, input.onToken, input.onThinking, input.signal);
		return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
	} catch (err) {
		if (input.signal?.aborted) throw err;
		const msg = err instanceof Error ? err.message : "";
		if (/HTTP 4\d\d/.test(msg)) throw err;
		const reply = await postJsonFallback(`${baseUrl}/chat/completions`, headers, body, extractNonStream);
		return parseStructuredOutput(reply.text, input.kind === "practice" ? "quiz" : "check", reply.thinking);
	}
}

/** Query available models directly from the configured provider API. */
export async function listProviderModels(config: ProviderConfig): Promise<string[]> {
	if (config.activeProvider === "gemini") {
		const key = config.geminiKey.trim();
		if (!key) throw new Error("Enter your Gemini API key first.");
		const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
		const raw = await res.text();
		if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
		const data = JSON.parse(raw) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
		return (data.models ?? [])
			.filter((m) => m.name && (m.supportedGenerationMethods ?? []).includes("generateContent"))
			.map((m) => m.name!.replace(/^models\//, ""))
			.filter((id) => !id.includes("embedding") && !id.includes("aqa"))
			.slice(0, 20);
	}

	if (config.activeProvider === "anthropic") {
		const key = config.anthropicKey.trim();
		if (!key) throw new Error("Enter your Anthropic API key first.");
		const res = await fetch("https://api.anthropic.com/v1/models", {
			headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
		});
		const raw = await res.text();
		if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
		const data = JSON.parse(raw) as { data?: { id?: string }[] };
		return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).slice(0, 20);
	}

	const isCustom = config.activeProvider === "custom";
	const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
	const baseUrl = isCustom ? normalizeCustomBaseUrl(config.customBaseUrl) : "https://api.openai.com/v1";
	if (!baseUrl) throw new Error("Enter a base URL first.");
	if (!isCustom && !apiKey) throw new Error("Enter your OpenAI API key first.");
	const headers: Record<string, string> = {};
	if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
	const res = await fetch(`${baseUrl}/models`, { headers });
	const raw = await res.text();
	if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
	const data = JSON.parse(raw) as { data?: { id?: string }[] };
	return (data.data ?? [])
		.map((m) => m.id ?? "")
		.filter((id) => id && !id.includes("embedding") && !id.includes("whisper") && !id.includes("tts") && !id.includes("dall-e"))
		.slice(0, 25);
}

/** Send a tiny ping to verify the key + model actually work right now. */
export async function testProviderConnection(config: ProviderConfig): Promise<ProviderTestResult> {
	const model = getActiveModelLabel(config);
	const start = Date.now();
	try {
		const res = await callAiProvider(config, {
			kind: "practice",
			history: [],
			userText: "Reply with just: OK",
		});
		return {
			ok: Boolean(res.text),
			model,
			latencyMs: Date.now() - start,
		};
	} catch (err) {
		return {
			ok: false,
			model,
			error: err instanceof Error ? err.message : "Connection failed.",
		};
	}
}

const TITLE_FILLER_RE =
	/^(?:hey|hi|hello|please|can you please|can you|could you please|could you|would you|help me(?: with)?|teach me(?: about)?|explain(?: to me)?|practice(?: on| with)?|quiz me(?: on)?|i want to learn(?: about)?|what is|what are|how does|how do|why does|why do|let'?s learn(?: about)?)\b[\s:,-]*/i;

/**
 * Pure local fallback title builder: turns a raw first prompt into a concise
 * 2-5 word Title Case heading (never raw truncated prose).
 */
export function deriveFallbackChatTitle(rawPrompt: string): string {
	let cleaned = (rawPrompt || "")
		.replace(/\[Explore mode\]/gi, " ")
		.replace(/\[Topic:\s*([^\]]+)\]/gi, "$1 ")
		.replace(/^\/[a-z]+\b\s*/i, "")
		.replace(/[`*_#<>[\]]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

	for (let i = 0; i < 2; i++) {
		const stripped = cleaned.replace(TITLE_FILLER_RE, "").trim();
		if (stripped && stripped.length >= 3) cleaned = stripped;
		else break;
	}

	cleaned = cleaned.replace(/^[.,:;?!\s-]+|[.,:;?!\s-]+$/g, "").trim();
	if (!cleaned) return "New Lesson";

	const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 6);
	let title = words
		.map((w, idx) => {
			const lower = w.toLowerCase();
			if (idx > 0 && /^(a|an|and|as|at|by|for|in|of|on|or|the|to|vs|with)$/.test(lower)) {
				return lower;
			}
			return w.length <= 4 && w === w.toUpperCase() && /[A-Z]/.test(w)
				? w
				: w.charAt(0).toUpperCase() + w.slice(1);
		})
		.join(" ");

	if (title.length > 44) {
		title = title.slice(0, 44).replace(/\s+\S*$/, "").trim() || title.slice(0, 44);
	}
	return title || "New Lesson";
}

function sanitizeGeneratedTitle(raw: string, fallback: string): string {
	const line = (raw || "")
		.split(/\r?\n/)
		.map((s) => s.trim())
		.find(Boolean) ?? "";
	const cleaned = line
		.replace(/^["'`*#-]+|["'`*#.!?:-]+$/g, "")
		.replace(/^title\s*:\s*/i, "")
		.replace(/\s+/g, " ")
		.trim();
	if (cleaned.length < 2 || cleaned.length > 52) return fallback;
	return cleaned.length > 44 ? cleaned.slice(0, 44).trim() : cleaned;
}

/**
 * Generates a concise 2-5 word session title via the user's configured cheap/active model,
 * falling back cleanly to `deriveFallbackChatTitle` when offline or unconfigured.
 */
export async function generateChatTitle(config: ProviderConfig, promptText: string): Promise<string> {
	const fallback = deriveFallbackChatTitle(promptText);
	const trimmed = promptText.trim();
	if (!trimmed) return fallback;

	const sys =
		"Generate a concise 2 to 5 word title summarizing this study topic. Output ONLY the plain title with no quotes, markdown, or trailing punctuation.";
	const userPrompt = `Prompt: ${trimmed.slice(0, 320)}`;
	const cheapOrActive = config.agent?.cheapModel?.trim() || getActiveModelLabel(config);

	const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
	const timer = controller ? setTimeout(() => controller.abort(), 7000) : null;
	try {
		if (config.activeProvider === "gemini") {
			const key = config.geminiKey.trim();
			if (!key) return fallback;
			const model = cheapOrActive || "gemini-2.5-flash";
			const res = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					signal: controller?.signal,
					body: JSON.stringify({
						system_instruction: { parts: [{ text: sys }] },
						contents: [{ role: "user", parts: [{ text: userPrompt }] }],
						generationConfig: { maxOutputTokens: 28, temperature: 0.3 },
					}),
				},
			);
			if (!res.ok) return fallback;
			const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
			const raw = json.candidates?.[0]?.content?.parts?.find((p) => !p.thought && p.text)?.text ?? "";
			return sanitizeGeneratedTitle(raw, fallback);
		}

		if (config.activeProvider === "anthropic") {
			const key = config.anthropicKey.trim();
			if (!key) return fallback;
			const model = cheapOrActive || "claude-sonnet-4-20250514";
			const res = await fetch("https://api.anthropic.com/v1/messages", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-api-key": key,
					"anthropic-version": "2023-06-01",
				},
				signal: controller?.signal,
				body: JSON.stringify({
					model,
					max_tokens: 28,
					system: sys,
					messages: [{ role: "user", content: userPrompt }],
				}),
			});
			if (!res.ok) return fallback;
			const json = (await res.json()) as { content?: { type?: string; text?: string }[] };
			const raw = json.content?.find((b) => b.type === "text")?.text ?? "";
			return sanitizeGeneratedTitle(raw, fallback);
		}

		const isCustom = config.activeProvider === "custom";
		const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
		const baseUrl = isCustom ? normalizeCustomBaseUrl(config.customBaseUrl) : "https://api.openai.com/v1";
		if (!baseUrl || (!isCustom && !apiKey)) return fallback;
		const headers: Record<string, string> = { "Content-Type": "application/json" };
		if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
		const res = await fetch(`${baseUrl}/chat/completions`, {
			method: "POST",
			headers,
			signal: controller?.signal,
			body: JSON.stringify({
				model: cheapOrActive || "gpt-4o-mini",
				max_tokens: 28,
				temperature: 0.3,
				stream: false,
				messages: [
					{ role: "system", content: sys },
					{ role: "user", content: userPrompt },
				],
			}),
		});
		if (!res.ok) return fallback;
		const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
		const raw = json.choices?.[0]?.message?.content ?? "";
		return sanitizeGeneratedTitle(raw, fallback);
	} catch {
		return fallback;
	} finally {
		if (timer) clearTimeout(timer);
	}
}
