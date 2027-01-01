import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseStructuredOutput, sanitizeMessageForDisplay } from "../src/ai/providers";
import {
	DEFAULT_SHIELD_CONFIG,
	isNativeFocusShieldAvailable,
	isShieldCurrentlyLocked,
	normalizeUrlRule,
	serializeShieldConfig,
} from "../src/native/focusShield";

const MOBILE_ROOT = path.resolve(import.meta.dirname, "..");

function existsMobile(rel: string): boolean {
	return fs.existsSync(path.join(MOBILE_ROOT, rel));
}

describe("Focus Shield & In-Session AI Guard", () => {
	it("degrades safely outside EAS native runtime and normalizes URL/shield rules", () => {
		assert.equal(isNativeFocusShieldAvailable(), false);
		assert.equal(normalizeUrlRule("HTTPS://www.Youtube.com/Shorts/"), "youtube.com/shorts");
		const json = serializeShieldConfig({
			...DEFAULT_SHIELD_CONFIG,
			blockedUrls: ["https://www.reddit.com/", "tiktok.com"],
			activeUntilMs: Date.now() + 60_000,
		});
		const parsed = JSON.parse(json) as { blockedUrls: string[]; blockShortsReels: boolean };
		assert.deepEqual(parsed.blockedUrls, ["reddit.com", "tiktok.com"]);
		assert.equal(parsed.blockShortsReels, true);
		assert.equal(isShieldCurrentlyLocked({ ...DEFAULT_SHIELD_CONFIG, enabled: true }), true);
		assert.equal(isShieldCurrentlyLocked({ ...DEFAULT_SHIELD_CONFIG, enabled: false, activeUntilMs: null }), false);
	});

	it("parses <lh_focus> in-chat action tags cleanly and strips raw markup", () => {
		const raw =
			'Notice you left the session briefly. Let us lock in on magnetism.\n\n<lh_focus>{"action":"suggest_lock","minutes":25,"reason":"Block Reels & social apps for 25m."}</lh_focus>';
		const parsed = parseStructuredOutput(raw);
		assert.equal(parsed.text, "Notice you left the session briefly. Let us lock in on magnetism.");
		assert.equal(parsed.focusAction?.action, "suggest_lock");
		assert.equal(parsed.focusAction?.minutes, 25);

		const disp = sanitizeMessageForDisplay({ text: raw });
		assert.equal(disp.text, "Notice you left the session briefly. Let us lock in on magnetism.");
		assert.equal(disp.focusAction?.action, "suggest_lock");
	});

	it("ships native Kotlin Focus Shield module, config plugin, and live study telemetry wiring", () => {
		assert.ok(existsMobile("modules/focus-shield/expo-module.config.json"));
		assert.ok(existsMobile("modules/focus-shield/android/build.gradle"));
		assert.ok(existsMobile("modules/focus-shield/android/src/main/AndroidManifest.xml"));
		assert.ok(existsMobile("modules/focus-shield/android/src/main/java/expo/modules/focusshield/FocusAccessibilityService.kt"));
		assert.ok(existsMobile("modules/focus-shield/android/src/main/java/expo/modules/focusshield/OverlayManager.kt"));
		assert.ok(existsMobile("modules/focus-shield/android/src/main/java/expo/modules/focusshield/FocusShieldModule.kt"));
		assert.ok(existsMobile("modules/focus-shield/android/src/main/java/expo/modules/focusshield/ShieldStore.kt"));
		assert.ok(existsMobile("plugins/withFocusShield.js"));

		const appJson = fs.readFileSync(path.join(MOBILE_ROOT, "app.json"), "utf8");
		assert.match(appJson, /\.\/plugins\/withFocusShield/);

		const toolsSrc = fs.readFileSync(path.join(MOBILE_ROOT, "src/ai/tools.ts"), "utf8");
		assert.match(toolsSrc, /buildLiveStudyGuardContext/);
		assert.match(toolsSrc, /\[Live Study & Focus Telemetry\]/);
	});
});
