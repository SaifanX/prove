import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isValidSyncBundle, mergeSyncChat, mergeSyncFlashcard, mergeSyncMessages, type SyncChat, type SyncFlashcard } from "../src/core/sync.ts";
import { toNativeMessage, toSyncChat } from "../src/server/sync.ts";

describe("LAN sync pure merge helpers", () => {
	it("merges messages by id without duplicates in chronological order", () => {
		const res = mergeSyncMessages(
			[
				{ id: "m1", role: "user", text: "Hi", createdAt: "2026-12-28T10:00:00.000Z" },
				{ id: "m2", role: "assistant", text: "Hello", createdAt: "2026-12-28T10:01:00.000Z" },
			],
			[
				{ id: "m2", role: "assistant", text: "Hello", createdAt: "2026-12-28T10:01:00.000Z" },
				{ id: "m3", role: "user", text: "Teach me Bayes", createdAt: "2026-12-28T10:02:00.000Z" },
			],
		);
		assert.equal(res.added, 1);
		assert.deepEqual(res.messages.map((m) => m.id), ["m1", "m2", "m3"]);
	});

	it("merges chats keeping newer title/updatedAt and union of messages", () => {
		const local: SyncChat = {
			id: "c1",
			title: "Old Title",
			kind: "teach",
			createdAt: "2026-12-28T09:00:00.000Z",
			updatedAt: "2026-12-28T09:10:00.000Z",
			messages: [{ id: "m1", role: "user", text: "A", createdAt: "2026-12-28T09:01:00.000Z" }],
		};
		const incoming: SyncChat = {
			id: "c1",
			title: "New Title",
			kind: "teach",
			createdAt: "2026-12-28T09:00:00.000Z",
			updatedAt: "2026-12-28T10:00:00.000Z",
			messages: [{ id: "m2", role: "assistant", text: "B", createdAt: "2026-12-28T09:50:00.000Z" }],
		};
		const merged = mergeSyncChat(local, incoming);
		assert.equal(merged.chat.title, "New Title");
		assert.equal(merged.added, 1);
		assert.equal(merged.chat.messages.length, 2);
	});

	it("merges flashcards by last-write-wins updatedAt", () => {
		const older: SyncFlashcard = {
			id: "fc1", deck: "Math", front: "Q", back: "A", dueAt: "2026-12-29T00:00:00.000Z",
			intervalDays: 1, ease: 2.5, reps: 1, lapses: 0, updatedAt: "2026-12-28T08:00:00.000Z",
		};
		const newer: SyncFlashcard = { ...older, reps: 2, intervalDays: 4, updatedAt: "2026-12-28T12:00:00.000Z" };
		assert.equal(mergeSyncFlashcard(older, newer).changed, true);
		assert.equal(mergeSyncFlashcard(newer, older).changed, false);
	});

	it("validates sync bundle shape", () => {
		assert.equal(isValidSyncBundle({ version: 1, exportedAt: "now", chats: [], nodes: [], chains: [], flashcards: [] }), true);
		assert.equal(isValidSyncBundle({ version: 2 }), false);
		assert.equal(isValidSyncBundle(null), false);
	});

	it("preserves plan_init, quiz tool calls, and toolResult answers across desktop <-> sync round-trip", () => {
		const record = {
			id: "chat_roundtrip_1",
			title: "Calculus Plan & Quiz",
			kind: "learn",
			createdAt: "2027-01-01T10:00:00.000Z",
			updatedAt: "2027-01-01T10:05:00.000Z",
			messages: [
				{
					id: "m_plan",
					role: "assistant",
					timestamp: 1798797600000,
					content: [
						{ type: "thinking", thinking: "Structuring the roadmap" },
						{ type: "text", text: "Here is your plan." },
						{
							type: "toolCall",
							id: "tc_plan_1",
							name: "plan_init",
							arguments: {
								title: "Derivatives",
								nodes: [
									{ id: "n1", label: "Limits", status: "done" },
									{ id: "n2", label: "Power Rule", status: "current", parents: ["n1"] },
								],
							},
						},
					],
				},
				{
					id: "m_quiz",
					role: "assistant",
					timestamp: 1798797610000,
					content: [
						{
							type: "toolCall",
							id: "tc_q_1",
							name: "quiz",
							arguments: {
								question: "What is d/dx (x^3)?",
								options: ["3x^2", "x^2", "3x"],
								correctIndex: 0,
								explanation: "Apply power rule.",
							},
						},
					],
				},
				{
					id: "m_ans",
					role: "toolResult",
					toolCallId: "tc_q_1",
					toolName: "quiz",
					timestamp: 1798797620000,
					content: [{ type: "text", text: "Answer: 3x^2 · Confidence: 90%" }],
					details: {
						pickedIndices: [0],
						confidence: 90,
						thinking: "n*x^(n-1)",
					},
				},
			],
		} as unknown as Parameters<typeof toSyncChat>[0];

		const synced = toSyncChat(record);
		assert.equal(synced.messages.length, 2);
		const planMsg = synced.messages[0]!;
		assert.ok(planMsg.planJson);
		assert.equal(JSON.parse(planMsg.planJson!).steps.length, 2);
		assert.equal(planMsg.thinking, "Structuring the roadmap");

		const quizMsg = synced.messages[1]!;
		assert.ok(quizMsg.questionJson);
		assert.ok(quizMsg.answerJson);
		assert.deepEqual(JSON.parse(quizMsg.answerJson!).pickedIndices, [0]);

		// Converting back to Desktop LhMessage emits toolCall blocks (not plain-text flattening)
		const nativePlan = toNativeMessage(planMsg) as unknown as { content: { type: string; name?: string }[] };
		assert.ok(nativePlan.content.some((b) => b.type === "toolCall" && b.name === "plan_init"));
		const nativeQuiz = toNativeMessage(quizMsg) as unknown as { content: { type: string; name?: string }[] };
		assert.ok(nativeQuiz.content.some((b) => b.type === "toolCall" && b.name === "quiz"));
	});
});
