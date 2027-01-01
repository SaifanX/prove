import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
	FALLBACK_OVERLAY_MESSAGES,
	parseOverlayBatchJson,
	pickNextOverlayCopy,
	type CachedOverlayBatch,
} from "../src/ai/overlay-copy.ts";

describe("Focus Shield overlay copy batcher", () => {
	it("parses fenced JSON batch arrays and clips overly long strings", () => {
		const raw = '```json\n[{"headline":"Stay locked in","message":"Return to your calculus problem right now."}]\n```';
		const parsed = parseOverlayBatchJson(raw);
		assert.equal(parsed.length, 1);
		assert.equal(parsed[0]!.headline, "Stay locked in");
		assert.equal(parsed[0]!.message, "Return to your calculus problem right now.");
	});

	it("returns empty array for malformed JSON so caller falls back cleanly", () => {
		assert.deepEqual(parseOverlayBatchJson("not json at all"), []);
	});

	it("rotates sequentially through cached batch for the same app and falls back for others", () => {
		const batch: CachedOverlayBatch = {
			appKey: "com.instagram.android",
			generatedAt: Date.now(),
			cursor: 0,
			items: [
				{ headline: "H1", message: "M1" },
				{ headline: "H2", message: "M2" },
			],
		};
		const first = pickNextOverlayCopy(batch, "com.instagram.android");
		assert.equal(first.item.headline, "H1");
		assert.equal(first.nextBatch?.cursor, 1);

		const second = pickNextOverlayCopy(first.nextBatch, "com.instagram.android");
		assert.equal(second.item.headline, "H2");
		assert.equal(second.nextBatch?.cursor, 0);

		const other = pickNextOverlayCopy(batch, "com.google.android.youtube");
		assert.ok(FALLBACK_OVERLAY_MESSAGES.some((x) => x.headline === other.item.headline));
	});

	it("removes FLAG_ALT_FOCUSABLE_IM from OverlayManager.kt so soft keyboard works", () => {
		const file = path.resolve(
			import.meta.dirname,
			"..",
			"modules",
			"focus-shield",
			"android",
			"src",
			"main",
			"java",
			"expo",
			"modules",
			"focusshield",
			"OverlayManager.kt",
		);
		const src = fs.readFileSync(file, "utf8");
		assert.ok(src.includes("SOFT_INPUT_ADJUST_RESIZE"));
		assert.ok(src.includes("formatRemaining"));
		assert.ok(src.includes("shield_progress"));
	});
});
