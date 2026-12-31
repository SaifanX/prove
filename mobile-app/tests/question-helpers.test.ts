import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	nearestConfidenceStop,
	normalizeQuestionOptions,
	parseSavedAnswer,
	resolveCorrectIndices,
} from "../src/chat/question-helpers.ts";

describe("question-helpers", () => {
	it("normalizes string and object options cleanly", () => {
		const out = normalizeQuestionOptions([
			"First law",
			{ label: "Second law", value: "f=ma", description: "Net force = mass * accel" },
			{ label: "   " },
		]);
		assert.equal(out.length, 2);
		assert.equal(out[0]?.value, "First law");
		assert.equal(out[1]?.value, "f=ma");
		assert.equal(out[1]?.description, "Net force = mass * accel");
	});

	it("resolves multi-select and fallback string answers accurately", () => {
		const opts = normalizeQuestionOptions(["2", "3", "4", "5"]);
		const primes = resolveCorrectIndices(
			{ type: "quiz", question: "Primes?", multiSelect: true, correctIndices: [0, 1, 3] },
			opts,
		);
		assert.deepEqual(primes, [0, 1, 3]);

		const byAnswer = resolveCorrectIndices(
			{ type: "quiz", question: "Even?", correctAnswer: "4" },
			opts,
		);
		assert.deepEqual(byAnswer, [2]);
	});

	it("snaps confidence to discrete calibration stops and guards corrupt saved answers", () => {
		assert.equal(nearestConfidenceStop(68), 70);
		assert.equal(nearestConfidenceStop(12), 0);
		assert.equal(parseSavedAnswer("{bad json"), null);
		const parsed = parseSavedAnswer(JSON.stringify({ pickedIndices: [1], confidence: 70 }));
		assert.deepEqual(parsed?.pickedIndices, [1]);
		assert.equal(parsed?.confidence, 70);
	});
});
