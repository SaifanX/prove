/**
 * Pure learning-pattern analytics engine computed deterministically from SQLite snapshots.
 * Zero React Native or Expo imports so Node unit tests verify every metric directly.
 */

export interface AnalyticsRawInput {
	studyEvents: readonly {
		id: string;
		dateKey: string;
		kind: string;
		minutes: number;
		createdAt: string;
		metaJson?: string;
	}[];
	messages: readonly {
		id: string;
		chatId: string;
		role: string;
		createdAt: string;
	}[];
	chats: readonly {
		id: string;
		title: string;
		kind: "teach" | "practice";
		updatedAt: string;
	}[];
	calibrations: readonly {
		confidence: number;
		isCorrect: boolean;
		createdAt: string;
	}[];
	flashcards: readonly {
		id: string;
		deck: string;
		front: string;
		dueAt: string;
		intervalDays: number;
		ease: number;
		reps: number;
		lapses: number;
	}[];
	nodes: readonly {
		id: string;
		name: string;
		sessionId?: string;
	}[];
	chains: readonly {
		id: string;
		premises: readonly string[];
		conclusion: string;
	}[];
}

export interface PeakWindowStat {
	id: "morning" | "afternoon" | "evening" | "night";
	label: string;
	hoursRange: string;
	actions: number;
	minutes: number;
	accuracyPct: number | null;
}

export interface CalibrationBucketStat {
	label: string;
	total: number;
	correct: number;
	accuracyPct: number | null;
}

export interface DayBucketDetail {
	dateKey: string;
	actions: number;
	minutes: number;
	focusBlocks: number;
	reviews: number;
	intercepts: number;
	appLeaves: number;
}

export interface PatternInsight {
	id: string;
	title: string;
	detail: string;
	ctaKind?: "practice_weak" | "enable_shield" | "review_due" | "focus_sprint";
	ctaLabel?: string;
}

export interface LearningAnalyticsSummary {
	todayMinutes: number;
	weekMinutes: number;
	prevWeekMinutes: number;
	weekDeltaPct: number | null;
	peakWindows: PeakWindowStat[];
	bestWindowLabel: string | null;
	modeMix: {
		teachTurns: number;
		practiceTurns: number;
		reviewCount: number;
		focusBlocks: number;
		total: number;
	};
	calibration: {
		total: number;
		accuracyPct: number | null;
		overconfidentMisses: number;
		buckets: CalibrationBucketStat[];
		verdict: "Calibrated" | "Overconfident" | "Underconfident" | "Needs More Quizzes";
	};
	retention: {
		totalCards: number;
		masteredCount: number;
		dueCount: number;
		leechCount: number;
		avgEase: number;
		weakestDecks: { deck: string; dueCount: number; leechCount: number }[];
		weakestCards: { id: string; deck: string; front: string; lapses: number; ease: number }[];
	};
	graphHealth: {
		nodeCount: number;
		chainCount: number;
		connectedRatioPct: number;
	};
	focusResilience: {
		completedBlocks: number;
		sessionMinutesTotal: number;
		avgFocusMinutes: number;
		interceptsToday: number;
		interceptsTotal: number;
		appLeavesToday: number;
	};
	dailyBuckets: Record<string, DayBucketDetail>;
	insights: PatternInsight[];
}

export function localDateKeyForMs(ms: number): string {
	const d = new Date(ms);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function windowForHour(hour: number): PeakWindowStat["id"] {
	if (hour >= 5 && hour < 12) return "morning";
	if (hour >= 12 && hour < 17) return "afternoon";
	if (hour >= 17 && hour < 22) return "evening";
	return "night";
}

function ensureDay(map: Record<string, DayBucketDetail>, key: string): DayBucketDetail {
	let entry = map[key];
	if (!entry) {
		entry = {
			dateKey: key,
			actions: 0,
			minutes: 0,
			focusBlocks: 0,
			reviews: 0,
			intercepts: 0,
			appLeaves: 0,
		};
		map[key] = entry;
	}
	return entry;
}

export function computeLearningAnalytics(
	input: AnalyticsRawInput,
	nowMs = Date.now(),
): LearningAnalyticsSummary {
	const todayKey = localDateKeyForMs(nowMs);
	const oneDayMs = 86_400_000;
	const weekCutoff = nowMs - 7 * oneDayMs;
	const prevWeekCutoff = nowMs - 14 * oneDayMs;

	const chatKindById = new Map(input.chats.map((c) => [c.id, c.kind]));
	const dailyBuckets: Record<string, DayBucketDetail> = {};

	const winMap: Record<
		PeakWindowStat["id"],
		{ label: string; hoursRange: string; actions: number; minutes: number; calTotal: number; calCorrect: number }
	> = {
		morning: { label: "Morning", hoursRange: "5–11a", actions: 0, minutes: 0, calTotal: 0, calCorrect: 0 },
		afternoon: { label: "Afternoon", hoursRange: "12–4p", actions: 0, minutes: 0, calTotal: 0, calCorrect: 0 },
		evening: { label: "Evening", hoursRange: "5–9p", actions: 0, minutes: 0, calTotal: 0, calCorrect: 0 },
		night: { label: "Night", hoursRange: "10p–4a", actions: 0, minutes: 0, calTotal: 0, calCorrect: 0 },
	};

	let todayMinutes = 0;
	let weekMinutes = 0;
	let prevWeekMinutes = 0;

	let completedBlocks = 0;
	let focusMinutesSum = 0;
	let sessionMinutesTotal = 0;
	let reviewCount = 0;
	let interceptsToday = 0;
	let interceptsTotal = 0;
	let appLeavesToday = 0;

	for (const ev of input.studyEvents) {
		const ts = Date.parse(ev.createdAt);
		const dKey = ev.dateKey || (!Number.isNaN(ts) ? localDateKeyForMs(ts) : todayKey);
		const bucket = ensureDay(dailyBuckets, dKey);

		if (ev.kind === "intercept") {
			interceptsTotal += 1;
			bucket.intercepts += 1;
			if (dKey === todayKey) interceptsToday += 1;
			continue;
		}
		if (ev.kind === "app_leave") {
			bucket.appLeaves += 1;
			if (dKey === todayKey) appLeavesToday += 1;
			continue;
		}

		const mins = Math.max(0, Number(ev.minutes || 0));
		bucket.actions += 1;
		bucket.minutes += mins;
		if (ev.kind === "focus") {
			completedBlocks += 1;
			focusMinutesSum += mins;
			bucket.focusBlocks += 1;
		} else if (ev.kind === "review") {
			reviewCount += 1;
			bucket.reviews += 1;
		} else if (ev.kind === "session_study") {
			sessionMinutesTotal += mins;
		}

		if (dKey === todayKey) todayMinutes += mins;
		if (!Number.isNaN(ts)) {
			if (ts >= weekCutoff) weekMinutes += mins;
			else if (ts >= prevWeekCutoff) prevWeekMinutes += mins;

			const wId = windowForHour(new Date(ts).getHours());
			winMap[wId].actions += 1;
			winMap[wId].minutes += mins;
		}
	}

	let teachTurns = 0;
	let practiceTurns = 0;
	for (const m of input.messages) {
		if (m.role !== "user") continue;
		const ts = Date.parse(m.createdAt);
		const dKey = !Number.isNaN(ts) ? localDateKeyForMs(ts) : todayKey;
		const bucket = ensureDay(dailyBuckets, dKey);
		bucket.actions += 1;
		// Estimate ~2 active study minutes per learner turn when explicit focus/session timer wasn't running
		const estMins = 2;
		bucket.minutes += estMins;
		if (dKey === todayKey) todayMinutes += estMins;
		if (!Number.isNaN(ts)) {
			if (ts >= weekCutoff) weekMinutes += estMins;
			else if (ts >= prevWeekCutoff) prevWeekMinutes += estMins;

			const wId = windowForHour(new Date(ts).getHours());
			winMap[wId].actions += 1;
			winMap[wId].minutes += estMins;
		}

		const kind = chatKindById.get(m.chatId) ?? "teach";
		if (kind === "practice") practiceTurns += 1;
		else teachTurns += 1;
	}

	let calCorrect = 0;
	let overconfidentMisses = 0;
	const bucketDefs = [
		{ label: "Low (0–25%)", min: 0, max: 25, total: 0, correct: 0 },
		{ label: "Mid (50%)", min: 26, max: 74, total: 0, correct: 0 },
		{ label: "High (75–100%)", min: 75, max: 100, total: 0, correct: 0 },
	];

	for (const c of input.calibrations) {
		if (c.isCorrect) calCorrect += 1;
		else if (c.confidence >= 75) overconfidentMisses += 1;

		for (const b of bucketDefs) {
			if (c.confidence >= b.min && c.confidence <= b.max) {
				b.total += 1;
				if (c.isCorrect) b.correct += 1;
				break;
			}
		}

		const ts = Date.parse(c.createdAt);
		if (!Number.isNaN(ts)) {
			const wId = windowForHour(new Date(ts).getHours());
			winMap[wId].calTotal += 1;
			if (c.isCorrect) winMap[wId].calCorrect += 1;
		}
	}

	const calTotal = input.calibrations.length;
	const accuracyPct = calTotal > 0 ? Math.round((calCorrect / calTotal) * 100) : null;
	const highBucket = bucketDefs[2]!;
	const lowBucket = bucketDefs[0]!;
	const highAcc = highBucket.total >= 2 ? (highBucket.correct / highBucket.total) * 100 : null;
	const lowAcc = lowBucket.total >= 2 ? (lowBucket.correct / lowBucket.total) * 100 : null;

	let verdict: LearningAnalyticsSummary["calibration"]["verdict"] = "Needs More Quizzes";
	if (calTotal >= 4) {
		if (overconfidentMisses >= 2 || (highAcc !== null && highAcc < 65)) {
			verdict = "Overconfident";
		} else if (lowAcc !== null && lowAcc >= 75) {
			verdict = "Underconfident";
		} else {
			verdict = "Calibrated";
		}
	}

	const peakWindows: PeakWindowStat[] = (Object.keys(winMap) as PeakWindowStat["id"][]).map((id) => {
		const w = winMap[id];
		return {
			id,
			label: w.label,
			hoursRange: w.hoursRange,
			actions: w.actions,
			minutes: w.minutes,
			accuracyPct: w.calTotal > 0 ? Math.round((w.calCorrect / w.calTotal) * 100) : null,
		};
	});

	const bestWindow = [...peakWindows].sort(
		(a, b) => b.minutes + b.actions * 2 - (a.minutes + a.actions * 2),
	)[0];
	const bestWindowLabel =
		bestWindow && (bestWindow.actions > 0 || bestWindow.minutes > 0)
			? `${bestWindow.label} (${bestWindow.hoursRange})`
			: null;

	let masteredCount = 0;
	let dueCount = 0;
	let leechCount = 0;
	let easeSum = 0;
	const deckAgg = new Map<string, { dueCount: number; leechCount: number }>();

	for (const card of input.flashcards) {
		easeSum += card.ease;
		const isDue = Date.parse(card.dueAt) <= nowMs;
		const isLeech = card.lapses >= 3;
		if (isDue) dueCount += 1;
		if (isLeech) leechCount += 1;
		if (card.reps >= 2 && card.intervalDays >= 6 && !isLeech) masteredCount += 1;

		const dEntry = deckAgg.get(card.deck) ?? { dueCount: 0, leechCount: 0 };
		if (isDue) dEntry.dueCount += 1;
		if (isLeech) dEntry.leechCount += 1;
		deckAgg.set(card.deck, dEntry);
	}

	const weakestDecks = [...deckAgg.entries()]
		.filter(([, v]) => v.dueCount > 0 || v.leechCount > 0)
		.sort((a, b) => b[1].leechCount - a[1].leechCount || b[1].dueCount - a[1].dueCount)
		.slice(0, 3)
		.map(([deck, v]) => ({ deck, dueCount: v.dueCount, leechCount: v.leechCount }));

	const weakestCards = [...input.flashcards]
		.filter((c) => c.lapses > 0 || c.ease < 2.15)
		.sort((a, b) => b.lapses - a.lapses || a.ease - b.ease)
		.slice(0, 4)
		.map((c) => ({ id: c.id, deck: c.deck, front: c.front, lapses: c.lapses, ease: c.ease }));

	const connectedIds = new Set<string>();
	const validNodeIds = new Set(input.nodes.map((n) => n.id));
	for (const ch of input.chains) {
		if (validNodeIds.has(ch.conclusion)) connectedIds.add(ch.conclusion);
		for (const p of ch.premises) {
			if (validNodeIds.has(p)) connectedIds.add(p);
		}
	}
	const connectedRatioPct =
		input.nodes.length > 0 ? Math.round((connectedIds.size / input.nodes.length) * 100) : 0;

	const weekDeltaPct =
		prevWeekMinutes > 0 ? Math.round(((weekMinutes - prevWeekMinutes) / prevWeekMinutes) * 100) : null;

	const insights: PatternInsight[] = [];
	if (verdict === "Overconfident") {
		insights.push({
			id: "overconfident",
			title: `${overconfidentMisses} high-confidence miss${overconfidentMisses === 1 ? "" : "es"} detected`,
			detail: "You rated >=75% confidence on answers that missed. Run a targeted practice drill to tighten recall.",
			ctaKind: "practice_weak",
			ctaLabel: "Practice weak spots",
		});
	} else if (dueCount >= 5) {
		insights.push({
			id: "due_cards",
			title: `${dueCount} flashcards waiting for review`,
			detail:
				weakestDecks[0]
					? `Top backlog is "${weakestDecks[0].deck}" (${weakestDecks[0].dueCount} due). Clearing them takes ~${Math.max(2, Math.round(dueCount * 0.4))}m.`
					: "Clearing due spaced-repetition cards prevents forgetting curve decay.",
			ctaKind: "review_due",
			ctaLabel: "Review due cards",
		});
	}

	if (appLeavesToday >= 3 || interceptsToday >= 2) {
		insights.push({
			id: "distraction_pattern",
			title: `${appLeavesToday + interceptsToday} distraction break${appLeavesToday + interceptsToday === 1 ? "" : "s"} today`,
			detail: "Lock distracting apps & Reels/Shorts with Focus Shield during your next block to protect deep work.",
			ctaKind: "enable_shield",
			ctaLabel: "Configure Shield",
		});
	} else if (bestWindowLabel && teachTurns + practiceTurns >= 4) {
		const modeSkew =
			teachTurns > practiceTurns * 2 && teachTurns >= 4
				? "You spend most turns in Teach mode — try testing recall in Practice."
				: `Most consistent study activity happens in the ${bestWindowLabel}.`;
		insights.push({
			id: "peak_habit",
			title: `Peak focus: ${bestWindowLabel}`,
			detail: modeSkew,
			ctaKind: teachTurns > practiceTurns * 2 ? "practice_weak" : "focus_sprint",
			ctaLabel: teachTurns > practiceTurns * 2 ? "Switch to Practice" : "Start 5m sprint",
		});
	}

	const totalMix = teachTurns + practiceTurns + reviewCount + completedBlocks;

	return {
		todayMinutes,
		weekMinutes,
		prevWeekMinutes,
		weekDeltaPct,
		peakWindows,
		bestWindowLabel,
		modeMix: {
			teachTurns,
			practiceTurns,
			reviewCount,
			focusBlocks: completedBlocks,
			total: totalMix,
		},
		calibration: {
			total: calTotal,
			accuracyPct,
			overconfidentMisses,
			buckets: bucketDefs.map((b) => ({
				label: b.label,
				total: b.total,
				correct: b.correct,
				accuracyPct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : null,
			})),
			verdict,
		},
		retention: {
			totalCards: input.flashcards.length,
			masteredCount,
			dueCount,
			leechCount,
			avgEase: input.flashcards.length > 0 ? Number((easeSum / input.flashcards.length).toFixed(2)) : 2.5,
			weakestDecks,
			weakestCards,
		},
		graphHealth: {
			nodeCount: input.nodes.length,
			chainCount: input.chains.length,
			connectedRatioPct,
		},
		focusResilience: {
			completedBlocks,
			sessionMinutesTotal: sessionMinutesTotal + focusMinutesSum,
			avgFocusMinutes: completedBlocks > 0 ? Math.round(focusMinutesSum / completedBlocks) : 0,
			interceptsToday,
			interceptsTotal,
			appLeavesToday,
		},
		dailyBuckets,
		insights: insights.slice(0, 2),
	};
}
