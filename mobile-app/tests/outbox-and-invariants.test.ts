import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(rel: string): string {
	return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Phase 2-3 mobile architectural invariants", () => {
	it("never inserts a duplicate user message on Retry or Regenerate in ChatScreen", () => {
		const chatSrc = readRel("src/screens/ChatScreen.tsx");
		// Regenerate & Retry must pass persistUserMessage: false
		assert.match(chatSrc, /persistUserMessage:\s*false/);
		// Active generationManager exposes startChatRun respecting persistUserMessage
		const gmSrc = readRel("src/ai/generationManager.ts");
		assert.match(gmSrc, /if\s*\(params\.persistUserMessage\)/);
		assert.match(gmSrc, /attachmentJson:\s*params\.attachment/);
	});

	it("keeps durable outbox acknowledgements scoped strictly to pushed opIds", () => {
		const storeSrc = readRel("src/db/store.ts");
		const authSrc = readRel("src/lib/convex-auth.ts");
		assert.match(storeSrc, /CREATE TABLE IF NOT EXISTS sync_outbox/);
		assert.match(storeSrc, /CREATE TABLE IF NOT EXISTS sync_baselines/);
		assert.match(storeSrc, /CREATE TABLE IF NOT EXISTS sync_conflicts/);
		assert.match(storeSrc, /DELETE FROM sync_outbox WHERE op_id = \?/);
		// Sync only ACKs after pushRes.ok succeeds
		assert.match(authSrc, /if\s*\(!pushRes\?\.ok\)/);
		assert.match(authSrc, /await acknowledgeSyncOps\(pushRes\.acknowledgedOpIds \?\? opIds, local\)/);
		// Never claims Synced when pending ops or conflicts exist
		assert.match(authSrc, /if\s*\(nextConflict > 0\)/);
		assert.match(authSrc, /else if\s*\(nextState === "synced" && nextPending > 0\)/);
	});

	it("preserves primary tab screens and active chat across bottom tab navigation", () => {
		const appSrc = readRel("App.tsx");
		assert.match(appSrc, /mountedTabs\.graph/);
		assert.match(appSrc, /mountedTabs\.cards/);
		assert.match(appSrc, /mountedTabs\.study/);
		assert.match(appSrc, /route === "chat" \? styles\.tabVisible : styles\.tabHidden/);
		assert.match(appSrc, /subscribeStoreChanges/);
	});

	it("uses wall-clock persistence & idempotent completion on Study timer", () => {
		const studySrc = readRel("src/screens/StudyScreen.tsx");
		assert.match(studySrc, /lastCompletedEndAtMsRef\.current === completedEndAtMs/);
		assert.match(studySrc, /persistRestDays/);
		assert.match(studySrc, /subscribeStoreChanges/);
	});

	it("runs Learn home prompt directly through startChatRun once without double-posting", () => {
		const appSrc = readRel("App.tsx");
		assert.match(appSrc, /startChatRun\(\{\s*chatId: created\.id/);
		assert.match(appSrc, /flushPendingSyncIfDue/);
	});

	it("keeps mobile design tokens aligned with desktop src/core/design-tokens.ts", async () => {
		const desktopTokens = await import("../../src/core/design-tokens.ts");
		const mobileTokens = await import("../src/theme/tokens.ts");
		assert.deepEqual(mobileTokens.SEMANTIC_PALETTES, desktopTokens.PROVE_SEMANTIC_PALETTES);
		assert.deepEqual(mobileTokens.RADII, desktopTokens.PROVE_RADII);
		assert.deepEqual(mobileTokens.TYPE_SCALE, desktopTokens.PROVE_TYPE_SCALE);
		assert.deepEqual(mobileTokens.MOTION_MS, desktopTokens.PROVE_MOTION_MS);
	});
});
