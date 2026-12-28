import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isValidSyncBundle, mergeSyncChat, mergeSyncFlashcard, mergeSyncMessages, type SyncChat, type SyncFlashcard } from "../src/core/sync.ts";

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
});
