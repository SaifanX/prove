import type { ProviderConfig } from "../types";

export interface OverlayCopyItem {
	headline: string;
	message: string;
}

export interface CachedOverlayBatch {
	appKey: string;
	generatedAt: number;
	cursor: number;
	items: OverlayCopyItem[];
}

export const FALLBACK_OVERLAY_MESSAGES: readonly OverlayCopyItem[] = [
	{ headline: "Back to the problem.", message: "You set this block for a reason. Return to Prove." },
	{ headline: "Hold the thread.", message: "One scroll breaks momentum faster than a hard problem." },
	{ headline: "Stay in the room.", message: "Finish the block first. The feed will still be there." },
	{ headline: "Not now.", message: "Your future self thanked you for closing this tab." },
	{ headline: "Deep work active.", message: "A few more focused minutes beats an hour of switching." },
	{ headline: "Keep going.", message: "Confusion fades when you stay with the material." },
	{ headline: "Focus Shield", message: "Distraction intercepted. Return to your active session." },
	{ headline: "Small sacrifice.", message: "Protect the next few minutes and earn the break." },
];

export const OVERLAY_BATCH_SIZE = 15;

export function pickNextOverlayCopy(
	batch: CachedOverlayBatch | null | undefined,
	appKey: string,
): { item: OverlayCopyItem; nextBatch: CachedOverlayBatch | null } {
	if (!batch || batch.appKey !== appKey || !Array.isArray(batch.items) || batch.items.length === 0) {
		return {
			item: FALLBACK_OVERLAY_MESSAGES[Math.floor(Math.random() * FALLBACK_OVERLAY_MESSAGES.length)]!,
			nextBatch: batch ?? null,
		};
	}
	const idx = batch.cursor % batch.items.length;
	const item = batch.items[idx] ?? FALLBACK_OVERLAY_MESSAGES[0]!;
	return {
		item,
		nextBatch: { ...batch, cursor: (idx + 1) % batch.items.length },
	};
}

export function parseOverlayBatchJson(raw: string): OverlayCopyItem[] {
	const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
	try {
		const parsed = JSON.parse(cleaned) as unknown;
		const arr = Array.isArray(parsed)
			? parsed
			: parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items)
				? (parsed as { items: unknown[] }).items
				: [];
		const out: OverlayCopyItem[] = [];
		for (const entry of arr) {
			if (!entry || typeof entry !== "object") continue;
			const h = typeof (entry as { headline?: unknown }).headline === "string" ? (entry as { headline: string }).headline.trim() : "";
			const m = typeof (entry as { message?: unknown }).message === "string" ? (entry as { message: string }).message.trim() : "";
			if (h && m) {
				out.push({ headline: h.slice(0, 48), message: m.slice(0, 120) });
			}
			if (out.length >= OVERLAY_BATCH_SIZE) break;
		}
		return out;
	} catch {
		return [];
	}
}

/**
 * Generates ONE batch of ~15 distinct short block-overlay messages using the
 * user's configured cheap model. Returns a cached fallback batch on failure
 * or when no API key is configured, so intercepts never block or spam calls.
 */
export async function generateOverlayCopyBatch(
	cfg: ProviderConfig,
	appKey: string,
	topicHint?: string,
): Promise<CachedOverlayBatch> {
	const fallback: CachedOverlayBatch = {
		appKey,
		generatedAt: Date.now(),
		cursor: 0,
		items: [...FALLBACK_OVERLAY_MESSAGES],
	};

	const model =
		cfg.agent?.cheapModel?.trim() ||
		(cfg.activeProvider === "gemini"
			? cfg.geminiModel
			: cfg.activeProvider === "openai"
				? cfg.openaiModel
				: cfg.activeProvider === "anthropic"
					? cfg.anthropicModel
					: cfg.customModel);

	const apiKey =
		cfg.activeProvider === "gemini"
			? cfg.geminiKey
			: cfg.activeProvider === "openai"
				? cfg.openaiKey
				: cfg.activeProvider === "anthropic"
					? cfg.anthropicKey
					: cfg.customKey;

	if (!apiKey?.trim() || !model?.trim()) {
		return fallback;
	}

	const prompt = [
		`Generate ${OVERLAY_BATCH_SIZE} distinct, direct, monochrome-toned distraction-blocker overlay messages for a student trying to avoid "${appKey}"${topicHint ? ` while studying "${topicHint}"` : ""}.`,
		`Return ONLY a JSON array of objects: [{"headline":"3-5 words","message":"1 short sentence under 100 chars"}].`,
		`No fluff, no emojis, no clichés, no hashtags.`,
	].join("\n");

	try {
		let raw = "";
		if (cfg.activeProvider === "gemini") {
			const res = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						contents: [{ role: "user", parts: [{ text: prompt }] }],
						generationConfig: { temperature: 0.7, maxOutputTokens: 700 },
					}),
				},
			);
			if (!res.ok) return fallback;
			const data = (await res.json()) as {
				candidates?: { content?: { parts?: { text?: string }[] } }[];
			};
			raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
		} else if (cfg.activeProvider === "openai" || cfg.activeProvider === "custom") {
			const base =
				cfg.activeProvider === "custom"
					? (cfg.customBaseUrl || "").replace(/\/+$/, "")
					: "https://api.openai.com/v1";
			if (!base) return fallback;
			const res = await fetch(`${base}/chat/completions`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${apiKey.trim()}`,
				},
				body: JSON.stringify({
					model,
					messages: [{ role: "user", content: prompt }],
					temperature: 0.7,
					max_tokens: 700,
				}),
			});
			if (!res.ok) return fallback;
			const data = (await res.json()) as {
				choices?: { message?: { content?: string } }[];
			};
			raw = data.choices?.[0]?.message?.content ?? "";
		} else if (cfg.activeProvider === "anthropic") {
			const res = await fetch("https://api.anthropic.com/v1/messages", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-api-key": apiKey.trim(),
					"anthropic-version": "2023-06-01",
				},
				body: JSON.stringify({
					model,
					max_tokens: 700,
					messages: [{ role: "user", content: prompt }],
				}),
			});
			if (!res.ok) return fallback;
			const data = (await res.json()) as {
				content?: { type?: string; text?: string }[];
			};
			raw = data.content?.find((b) => b.type === "text")?.text ?? "";
		}

		const items = parseOverlayBatchJson(raw);
		if (items.length === 0) return fallback;
		return {
			appKey,
			generatedAt: Date.now(),
			cursor: 0,
			items,
		};
	} catch {
		return fallback;
	}
}
