import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mergeFlashcardThreeWay, threeWayMergeFields } from "../src/lib/sync-conflict.ts";

describe("threeWayMergeFields", () => {
	it("cleanly takes remote changes when local did not modify fields", () => {
		const base = { id: "n1", name: "Newton 1", statement: "Old statement" };
		const local = { id: "n1", name: "Newton 1", statement: "Old statement" };
		const remote = { id: "n1", name: "Newton 1", statement: "Updated remotely" };

		const res = threeWayMergeFields(base, local, remote, ["name", "statement"], false);
		assert.equal(res.kind, "clean");
		assert.equal(res.merged.statement, "Updated remotely");
		assert.deepEqual(res.conflictFields, []);
	});

	it("auto-merges non-overlapping edits on different fields without conflict", () => {
		const base = { id: "n1", name: "Kinematics", statement: "Initial def" };
		const local = { id: "n1", name: "Kinematics & Motion", statement: "Initial def" };
		const remote = { id: "n1", name: "Kinematics", statement: "Study of motion without forces" };

		const res = threeWayMergeFields(base, local, remote, ["name", "statement"], false);
		assert.equal(res.kind, "clean");
		assert.equal(res.merged.name, "Kinematics & Motion");
		assert.equal(res.merged.statement, "Study of motion without forces");
	});

	it("flags conflict and preserves local edit when both sides change the same field differently", () => {
		const base = { id: "n1", name: "Energy", statement: "Base def" };
		const local = { id: "n1", name: "Energy", statement: "Local definition" };
		const remote = { id: "n1", name: "Energy", statement: "Remote definition" };

		const res = threeWayMergeFields(base, local, remote, ["name", "statement"], true);
		assert.equal(res.kind, "conflict");
		assert.deepEqual(res.conflictFields, ["statement"]);
		assert.equal(res.merged.statement, "Local definition");
	});

	it("flags conflict without baseline when fallbackNewerRemote is disabled (pending local op)", () => {
		const local = { id: "n1", name: "A", statement: "Pending local" };
		const remote = { id: "n1", name: "A", statement: "Newer remote" };

		const res = threeWayMergeFields(null, local, remote, ["name", "statement"], false);
		assert.equal(res.kind, "conflict");
		assert.deepEqual(res.conflictFields, ["statement"]);
		assert.equal(res.merged.statement, "Pending local");
	});
});

describe("mergeFlashcardThreeWay", () => {
	it("advances spaced repetition progress monotonically while merging independent text edits", () => {
		const base = {
			deck: "Physics",
			front: "Formula for kinetic energy?",
			back: "$\\frac{1}{2}mv^2$",
			dueAt: "2026-01-01T00:00:00Z",
			intervalDays: 1,
			ease: 2.5,
			reps: 1,
			lapses: 0,
			updatedAt: "2026-01-01T00:00:00Z",
		};
		const local = {
			...base,
			front: "Formula for translational kinetic energy?",
			updatedAt: "2026-01-02T10:00:00Z",
		};
		const remote = {
			...base,
			back: "$$K = \\frac{1}{2}mv^2$$ (joules)",
			dueAt: "2026-01-10T00:00:00Z",
			intervalDays: 6,
			reps: 3,
			updatedAt: "2026-01-02T12:00:00Z",
		};

		const res = mergeFlashcardThreeWay(base, local, remote);
		assert.equal(res.kind, "clean");
		assert.equal(res.merged.front, "Formula for translational kinetic energy?");
		assert.equal(res.merged.back, "$$K = \\frac{1}{2}mv^2$$ (joules)");
		assert.equal(res.merged.reps, 3);
		assert.equal(res.merged.intervalDays, 6);
		assert.equal(res.merged.dueAt, "2026-01-10T00:00:00Z");
	});
});
