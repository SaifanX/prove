import type { SyncFlashcard } from "../types";

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

const MS_MIN = 60 * 1000;
const MS_DAY = 24 * 60 * 60 * 1000;

export const LEECH_LAPSE_THRESHOLD = 5;

export function isLeech(card: SyncFlashcard): boolean {
	return (card.lapses || 0) >= LEECH_LAPSE_THRESHOLD;
}

/** Deterministic light fuzz (±5% for intervals >= 3d) to stop reviews from clumping on one day. */
function applyFuzz(days: number, seed: string): number {
	if (days < 3) return days;
	let hash = 0;
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) | 0;
	}
	const factor = 0.95 + ((Math.abs(hash) % 101) / 1000); // 0.95 .. 1.05
	return Math.max(1, Math.round(days * factor * 10) / 10);
}

/**
 * Upgraded FSRS-inspired offline scheduler:
 * - Graduated learning/relearning steps (1m / 10m / 12h / 1d / 3d)
 * - Overdue recall bonus (rewards remembering late cards instead of penalizing)
 * - Lapse ease penalty + gentle recovery on consecutive Good/Easy
 * - Anti-clump fuzz on multi-day intervals
 * - Ease bounds [1.3, 3.2] and max interval cap (365d)
 */
export function reviewFlashcard(
	card: SyncFlashcard,
	rating: Rating,
	now = new Date(),
	withFuzz = true,
): SyncFlashcard {
	let ease = Math.min(3.2, Math.max(1.3, card.ease || 2.5));
	let interval = Math.max(0, card.intervalDays || 0);
	let reps = card.reps || 0;
	let lapses = card.lapses || 0;

	// How many days overdue was this card (capped at 2x current interval for safety)
	const dueMs = Date.parse(card.dueAt);
	const overdueDays =
		!Number.isNaN(dueMs) && now.getTime() > dueMs && interval >= 1
			? Math.min(interval * 2, (now.getTime() - dueMs) / MS_DAY)
			: 0;
	const effectiveInterval = interval + overdueDays * 0.5;

	if (rating === 1) {
		// Again: relearn step (1m first lapse, 10m on subsequent lapses), preserve partial memory
		lapses += 1;
		reps = 0;
		interval = lapses === 1 ? 1 / (24 * 60) : 10 / (24 * 60);
		ease = Math.max(1.3, ease - 0.2);
	} else if (rating === 2) {
		// Hard: cautious bump, slight ease dip
		reps += 1;
		if (reps === 1) interval = 10 / (24 * 60); // 10 minutes
		else if (reps === 2) interval = 0.5; // 12 hours
		else interval = Math.max(1, Math.round(effectiveInterval * 1.2 * 10) / 10);
		ease = Math.max(1.3, ease - 0.14);
	} else if (rating === 3) {
		// Good: steady spaced progression + slight ease recovery on mature streaks
		reps += 1;
		if (reps === 1) interval = 1;
		else if (reps === 2) interval = 3;
		else interval = Math.max(1, Math.round(effectiveInterval * ease * 10) / 10);
		if (reps >= 4 && ease < 2.5) ease = Math.min(2.5, ease + 0.05);
	} else {
		// Easy: jump ahead + ease boost
		reps += 1;
		if (reps === 1) interval = 4;
		else if (reps === 2) interval = 7;
		else interval = Math.max(2, Math.round(effectiveInterval * ease * 1.35 * 10) / 10);
		ease = Math.min(3.2, ease + 0.15);
	}

	// Cap at 1 year and optionally apply light fuzz
	interval = Math.min(365, interval);
	if (withFuzz && interval >= 3) {
		interval = applyFuzz(interval, `${card.id}-${reps}-${rating}`);
	}

	const dueMsNext =
		interval < 1 / 24
			? now.getTime() + Math.max(1, Math.round(interval * 24 * 60)) * MS_MIN
			: now.getTime() + interval * MS_DAY;

	return {
		...card,
		ease: Math.round(ease * 100) / 100,
		intervalDays: interval,
		reps,
		lapses,
		dueAt: new Date(dueMsNext).toISOString(),
		updatedAt: now.toISOString(),
	};
}

export function formatInterval(days: number): string {
	if (days < 1 / 24) return `${Math.max(1, Math.round(days * 24 * 60))}m`;
	if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
	if (days >= 30) {
		const months = days / 30;
		return months >= 10 ? `${Math.round(months)}mo` : `${months.toFixed(1).replace(/\.0$/, "")}mo`;
	}
	return `${Math.round(days)}d`;
}
