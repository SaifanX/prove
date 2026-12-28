import type { SyncFlashcard } from "../types";

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

const MS_DAY = 24 * 60 * 60 * 1000;

/** Lightweight FSRS-inspired offline scheduler. */
export function reviewFlashcard(card: SyncFlashcard, rating: Rating, now = new Date()): SyncFlashcard {
	let ease = card.ease || 2.5;
	let interval = card.intervalDays || 0;
	let reps = card.reps || 0;
	let lapses = card.lapses || 0;

	if (rating === 1) {
		lapses += 1;
		reps = 0;
		interval = 10 / (24 * 60); // 10 minutes
		ease = Math.max(1.3, ease - 0.2);
	} else if (rating === 2) {
		reps += 1;
		interval = reps === 1 ? 0.5 : Math.max(1, interval * 1.2);
		ease = Math.max(1.3, ease - 0.15);
	} else if (rating === 3) {
		reps += 1;
		if (reps === 1) interval = 1;
		else if (reps === 2) interval = 4;
		else interval = Math.max(1, Math.round(interval * ease * 10) / 10);
	} else {
		reps += 1;
		if (reps === 1) interval = 4;
		else interval = Math.max(2, Math.round(interval * ease * 1.3 * 10) / 10);
		ease = Math.min(3.2, ease + 0.15);
	}

	const isoNow = now.toISOString();
	return {
		...card,
		ease: Math.round(ease * 100) / 100,
		intervalDays: interval,
		reps,
		lapses,
		dueAt: new Date(now.getTime() + interval * MS_DAY).toISOString(),
		updatedAt: isoNow,
	};
}

export function formatInterval(days: number): string {
	if (days < 1 / 24) return `${Math.max(1, Math.round(days * 24 * 60))}m`;
	if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
	return `${Math.round(days)}d`;
}
