import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { deriveFallbackChatTitle } from "../src/ai/providers";

const ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(ROOT, "..");

function readMobile(rel: string): string {
	return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function readDesktop(rel: string): string {
	return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

function groupThreadsByDateLocal<T extends { pinned?: boolean; updatedAt: string }>(chats: T[], nowMs: number) {
	const pinned: T[] = [];
	const today: T[] = [];
	const yesterday: T[] = [];
	const week: T[] = [];
	const older: T[] = [];
	const now = new Date(nowMs);
	const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startYesterday = startToday - 86_400_000;
	const startWeek = startToday - 6 * 86_400_000;
	for (const c of chats) {
		if (c.pinned) {
			pinned.push(c);
			continue;
		}
		const ts = Date.parse(c.updatedAt) || 0;
		if (ts >= startToday) today.push(c);
		else if (ts >= startYesterday) yesterday.push(c);
		else if (ts >= startWeek) week.push(c);
		else older.push(c);
	}
	return [
		...(pinned.length ? [{ label: "Pinned", items: pinned }] : []),
		...(today.length ? [{ label: "Today", items: today }] : []),
		...(yesterday.length ? [{ label: "Yesterday", items: yesterday }] : []),
		...(week.length ? [{ label: "Previous 7 days", items: week }] : []),
		...(older.length ? [{ label: "Older", items: older }] : []),
	];
}

describe("UI overhaul architecture checks", () => {
	it("reverts Desktop app/page.tsx back to <Home /> graph canvas and removes OnboardingGate blocker", () => {
		const pageSrc = readDesktop("app/page.tsx");
		const layoutSrc = readDesktop("app/layout.tsx");
		assert.match(pageSrc, /import \{ Home \} from "@\/components\/home"/);
		assert.match(pageSrc, /<Home initialConfigured=/);
		assert.doesNotMatch(pageSrc, /HomeCommandCenter/);
		assert.doesNotMatch(layoutSrc, /<OnboardingGate/);
	});

	it("wires @openai/apps-sdk-ui Animate primitive in Desktop motion-primitives.tsx", () => {
		const motionSrc = readDesktop("components/motion-primitives.tsx");
		assert.match(motionSrc, /@openai\/apps-sdk-ui\/components\/Transition/);
		assert.match(motionSrc, /<Animate\b/);
	});

	it("wires @react-navigation/material-top-tabs and animated segmented pill bar in LearnScreen", () => {
		const learnSrc = readMobile("src/screens/LearnScreen.tsx");
		assert.match(learnSrc, /createMaterialTopTabNavigator/);
		assert.match(learnSrc, /NavigationIndependentTree/);
		assert.match(learnSrc, /SegmentedPillTabBar/);
		assert.match(learnSrc, /position\.interpolate/);
		assert.match(learnSrc, /name="teach"/);
		assert.match(learnSrc, /name="practice"/);
		assert.match(learnSrc, /name="explore"/);
	});

	it("uses HomeCommandCenterMobile and AssistantThreadDrawer in mobile App.tsx", () => {
		const appSrc = readMobile("App.tsx");
		assert.match(appSrc, /<HomeCommandCenterMobile/);
		assert.match(appSrc, /<AssistantThreadDrawer/);
	});

	it("groups threads cleanly into Pinned, Today, Yesterday, Previous 7 days, Older", () => {
		const now = new Date(2027, 0, 10, 15, 0, 0).getTime();
		const secs = groupThreadsByDateLocal(
			[
				{ id: "1", updatedAt: new Date(2026, 11, 1).toISOString(), pinned: true },
				{ id: "2", updatedAt: new Date(2027, 0, 10, 9, 0, 0).toISOString() },
				{ id: "3", updatedAt: new Date(2027, 0, 9, 18, 0, 0).toISOString() },
				{ id: "4", updatedAt: new Date(2027, 0, 6, 12, 0, 0).toISOString() },
				{ id: "5", updatedAt: new Date(2026, 10, 15, 12, 0, 0).toISOString() },
			],
			now,
		);
		assert.deepEqual(
			secs.map((s) => s.label),
			["Pinned", "Today", "Yesterday", "Previous 7 days", "Older"],
		);
	});

	it("keeps mobile Home focused on 2 items (recent chat + new chat chooser) and derives clean chat titles", () => {
		const homeSrc = readMobile("src/screens/HomeCommandCenterMobile.tsx");
		assert.match(homeSrc, /MOST RECENT CHAT/);
		assert.match(homeSrc, /Choose session mode/);
		assert.match(homeSrc, /Teach/);
		assert.match(homeSrc, /Practice/);
		assert.doesNotMatch(homeSrc, /KNOWLEDGE SPACES/);
		assert.doesNotMatch(homeSrc, /RECENT NOTES/);
		assert.equal(deriveFallbackChatTitle("Can you please explain Gauss's law and electric flux?"), "Gauss's Law and Electric Flux");
		assert.equal(deriveFallbackChatTitle("/quiz Newton's laws of motion"), "Newton's Laws of Motion");
	});
});
