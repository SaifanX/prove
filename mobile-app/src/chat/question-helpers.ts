import type { QuestionOptionItem, StructuredQuestion } from "../types";

export const CONFIDENCE_STOPS = [0, 30, 50, 70, 90, 100] as const;
export const CONFIDENCE_COLORS = ["#ef4444", "#f97316", "#eab308", "#84cc16", "#22c55e", "#10b981"] as const;
export const OPTION_LETTERS = "ABCDEFGHIJ";

export interface PersistedAnswerState {
	pickedIndices?: number[];
	dontKnow?: boolean;
	customText?: string;
	thinking?: string;
	confidence?: number;
	dismissed?: boolean;
}

export function nearestConfidenceStop(pct: number): number {
	const clamped = Math.max(0, Math.min(100, pct));
	let best: number = CONFIDENCE_STOPS[0];
	let bestDist = Math.abs(best - clamped);
	for (let i = 1; i < CONFIDENCE_STOPS.length; i++) {
		const stop = CONFIDENCE_STOPS[i]!;
		const d = Math.abs(stop - clamped);
		if (d < bestDist) {
			best = stop;
			bestDist = d;
		}
	}
	return best;
}

export function confidenceColorFor(value: number): string {
	const nearest = nearestConfidenceStop(value);
	const idx = CONFIDENCE_STOPS.indexOf(nearest as (typeof CONFIDENCE_STOPS)[number]);
	return CONFIDENCE_COLORS[idx >= 0 ? idx : 2]!;
}

export function parseSavedAnswer(raw?: string): PersistedAnswerState | null {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as PersistedAnswerState;
	} catch {
		return null;
	}
}

export function normalizeQuestionOptions(opts?: StructuredQuestion["options"]): QuestionOptionItem[] {
	if (!Array.isArray(opts)) return [];
	const out: QuestionOptionItem[] = [];
	for (const o of opts) {
		if (typeof o === "string") {
			const clean = o.trim();
			if (clean) out.push({ label: clean, value: clean });
		} else if (o && typeof o === "object") {
			const label = typeof o.label === "string" ? o.label.trim() : "";
			if (label) {
				out.push({
					label,
					value: typeof o.value === "string" && o.value.trim() ? o.value.trim() : label,
					description: typeof o.description === "string" ? o.description.trim() : undefined,
				});
			}
		}
	}
	return out;
}

export function resolveCorrectIndices(q: StructuredQuestion, options: QuestionOptionItem[]): number[] {
	const out = new Set<number>();
	if (Array.isArray(q.correctIndices)) {
		for (const i of q.correctIndices) {
			if (Number.isInteger(i) && i >= 0 && i < options.length) out.add(i);
		}
	}
	if (typeof q.correctIndex === "number" && Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < options.length) {
		out.add(q.correctIndex);
	}
	if (out.size === 0 && q.correctAnswer !== undefined && options.length > 0) {
		const targets = Array.isArray(q.correctAnswer)
			? q.correctAnswer.map((x) => String(x).trim())
			: [String(q.correctAnswer).trim()];
		for (const t of targets) {
			const idx = options.findIndex((o) => o.value === t || o.label.toLowerCase() === t.toLowerCase());
			if (idx >= 0) out.add(idx);
		}
	}
	return [...out].sort((a, b) => a - b);
}
