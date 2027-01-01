import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeLearningAnalytics, localDateKeyForMs } from "../src/lib/learning-analytics";

describe("learning-analytics engine", () => {
	it("computes study velocity, peak time-of-day window, calibration overconfidence, and weak decks accurately", () => {
		const now = new Date(2027, 0, 1, 19, 30, 0).getTime(); // 7:30 PM local (Evening)
		const todayIso = new Date(now - 30 * 60_000).toISOString();
		const threeDaysAgoIso = new Date(2026, 11, 29, 18, 15, 0).toISOString();
		const tenDaysAgoIso = new Date(2026, 11, 22, 9, 0, 0).toISOString();

		const summary = computeLearningAnalytics(
			{
				studyEvents: [
					{ id: "e1", dateKey: localDateKeyForMs(now), kind: "focus", minutes: 25, createdAt: todayIso },
					{ id: "e2", dateKey: localDateKeyForMs(now), kind: "session_study", minutes: 15, createdAt: todayIso },
					{ id: "e3", dateKey: localDateKeyForMs(now), kind: "intercept", minutes: 0, createdAt: todayIso },
					{ id: "e4", dateKey: localDateKeyForMs(now), kind: "app_leave", minutes: 0, createdAt: todayIso },
					{ id: "e5", dateKey: localDateKeyForMs(Date.parse(threeDaysAgoIso)), kind: "review", minutes: 5, createdAt: threeDaysAgoIso },
					{ id: "e6", dateKey: localDateKeyForMs(Date.parse(tenDaysAgoIso)), kind: "focus", minutes: 20, createdAt: tenDaysAgoIso },
				],
				messages: [
					{ id: "m1", chatId: "c1", role: "user", createdAt: todayIso },
					{ id: "m2", chatId: "c2", role: "user", createdAt: threeDaysAgoIso },
				],
				chats: [
					{ id: "c1", title: "Gauss Law", kind: "teach", updatedAt: todayIso },
					{ id: "c2", title: "Thermo Drill", kind: "practice", updatedAt: threeDaysAgoIso },
				],
				calibrations: [
					{ confidence: 85, isCorrect: false, createdAt: todayIso },
					{ confidence: 90, isCorrect: false, createdAt: todayIso },
					{ confidence: 80, isCorrect: true, createdAt: threeDaysAgoIso },
					{ confidence: 50, isCorrect: true, createdAt: threeDaysAgoIso },
				],
				flashcards: [
					{
						id: "f1",
						deck: "Physics",
						front: "Gauss Law",
						dueAt: new Date(now - 1000).toISOString(),
						intervalDays: 1,
						ease: 1.8,
						reps: 2,
						lapses: 4,
					},
					{
						id: "f2",
						deck: "Calculus",
						front: "Chain Rule",
						dueAt: new Date(now + 10 * 86_400_000).toISOString(),
						intervalDays: 12,
						ease: 2.6,
						reps: 5,
						lapses: 0,
					},
				],
				nodes: [
					{ id: "n1", name: "Flux", sessionId: "c1" },
					{ id: "n2", name: "Enclosed Charge", sessionId: "c1" },
					{ id: "n3", name: "Isolated Node", sessionId: "c1" },
				],
				chains: [{ id: "ch1", premises: ["n1"], conclusion: "n2" }],
			},
			now,
		);

		assert.equal(summary.todayMinutes, 42); // 25 focus + 15 session + 2 est chat
		assert.equal(summary.weekMinutes, 49); // 42 + (5 review + 2 est chat)
		assert.equal(summary.prevWeekMinutes, 20);
		assert.equal(summary.weekDeltaPct, 145);
		assert.equal(summary.bestWindowLabel, "Evening (5–9p)");
		assert.equal(summary.modeMix.teachTurns, 1);
		assert.equal(summary.modeMix.practiceTurns, 1);
		assert.equal(summary.modeMix.focusBlocks, 2);
		assert.equal(summary.calibration.verdict, "Overconfident");
		assert.equal(summary.calibration.overconfidentMisses, 2);
		assert.equal(summary.retention.dueCount, 1);
		assert.equal(summary.retention.leechCount, 1);
		assert.equal(summary.retention.masteredCount, 1);
		assert.equal(summary.retention.weakestDecks[0]?.deck, "Physics");
		assert.equal(summary.graphHealth.connectedRatioPct, 67);
		assert.equal(summary.focusResilience.interceptsToday, 1);
		assert.equal(summary.focusResilience.appLeavesToday, 1);
		assert.equal(summary.dailyBuckets[localDateKeyForMs(now)]?.intercepts, 1);
		assert.equal(summary.insights[0]?.id, "overconfident");
	});
});
