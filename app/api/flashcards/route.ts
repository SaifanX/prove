import { NextResponse } from "next/server";
import { exportSyncBundle, mergeSyncBundle } from "@/src/server";
import type { SyncFlashcard, SyncStudyEvent } from "@/src/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
	const bundle = exportSyncBundle();
	return NextResponse.json({
		flashcards: bundle.flashcards.filter((c) => !c.deleted),
		studyEvents: bundle.studyEvents ?? [],
		restDays: bundle.restDays ?? [],
		chats: bundle.chats.map((c) => ({
			id: c.id,
			title: c.title,
			kind: c.kind,
			updatedAt: c.updatedAt,
			messageCount: c.messages.length,
		})),
		nodesCount: bundle.nodes.length,
		notesCount: bundle.notes?.length ?? 0,
		topicsCount: bundle.topics?.length ?? 0,
	});
}

export async function POST(req: Request) {
	const body = (await req.json().catch(() => ({}))) as {
		action?: "toggle_rest_day" | "log_focus";
		dateKey?: string;
		minutes?: number;
		card?: Partial<SyncFlashcard> & { front: string; back: string };
		rating?: 1 | 2 | 3 | 4;
		studyEventKind?: SyncStudyEvent["kind"];
	};
	const now = new Date().toISOString();
	const todayKey = body.dateKey || now.slice(0, 10);

	if (body.action === "toggle_rest_day") {
		const bundle = exportSyncBundle();
		const current = new Set(bundle.restDays ?? []);
		const added = !current.has(todayKey);
		if (added) current.add(todayKey);
		else current.delete(todayKey);
		const restDays = [...current].sort();
		mergeSyncBundle({
			version: 1,
			exportedAt: now,
			chats: [],
			nodes: [],
			chains: [],
			flashcards: [],
			restDays,
			restDaysUpdatedAt: now,
		});
		return NextResponse.json({ ok: true, restDays, added });
	}

	if (body.action === "log_focus") {
		const mins = Math.max(1, Math.min(240, Math.round(body.minutes ?? 25)));
		const ev: SyncStudyEvent = {
			id: `ev_focus_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
			kind: "focus",
			dateKey: todayKey,
			minutes: mins,
			createdAt: now,
		};
		mergeSyncBundle({
			version: 1,
			exportedAt: now,
			chats: [],
			nodes: [],
			chains: [],
			flashcards: [],
			studyEvents: [ev],
		});
		return NextResponse.json({ ok: true, event: ev });
	}

	const cardsToMerge: SyncFlashcard[] = [];
	if (body.card) {
		const c = body.card;
		const existingCard: SyncFlashcard = {
			id: c.id || `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
			deck: (c.deck ?? "General").trim() || "General",
			front: c.front.trim(),
			back: c.back.trim(),
			dueAt: c.dueAt || now,
			intervalDays: typeof c.intervalDays === "number" ? c.intervalDays : 0,
			ease: typeof c.ease === "number" ? c.ease : 2.5,
			reps: typeof c.reps === "number" ? c.reps : 0,
			lapses: typeof c.lapses === "number" ? c.lapses : 0,
			updatedAt: now,
			version: (c.version ?? 0) + 1,
			...(c.topicId ? { topicId: c.topicId } : {}),
			...(c.sourceNoteId ? { sourceNoteId: c.sourceNoteId } : {}),
			...(c.sourceNodeId ? { sourceNodeId: c.sourceNodeId } : {}),
			deleted: false,
		};
		if (body.rating) {
			const r = body.rating;
			const lapses = r === 1 ? existingCard.lapses + 1 : existingCard.lapses;
			const reps = r === 1 ? 0 : existingCard.reps + 1;
			const ease = Math.max(1.3, existingCard.ease + (r === 4 ? 0.15 : r === 2 ? -0.15 : r === 1 ? -0.2 : 0));
			const intervalDays =
				r === 1 ? 0.01 : reps <= 1 ? (r === 4 ? 4 : 1) : Math.max(1, Math.round((existingCard.intervalDays || 1) * ease));
			const dueAt = new Date(Date.now() + intervalDays * 86_400_000).toISOString();
			cardsToMerge.push({
				...existingCard,
				lapses,
				reps,
				ease,
				intervalDays,
				dueAt,
			});
		} else {
			cardsToMerge.push(existingCard);
		}
	}

	const studyEvents: SyncStudyEvent[] | undefined = body.studyEventKind
		? [{
			id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
			kind: body.studyEventKind,
			dateKey: todayKey,
			minutes: body.studyEventKind === "review" ? 1 : 0,
			createdAt: now,
		}]
		: undefined;

	mergeSyncBundle({
		version: 1,
		exportedAt: now,
		chats: [],
		nodes: [],
		chains: [],
		flashcards: cardsToMerge,
		studyEvents,
	});
	return NextResponse.json({ ok: true, card: cardsToMerge[0] ?? null });
}

export async function DELETE(req: Request) {
	const url = new URL(req.url);
	const id = url.searchParams.get("id")?.trim();
	if (!id) {
		return NextResponse.json({ error: "Missing card id" }, { status: 400 });
	}
	const bundle = exportSyncBundle();
	const target = bundle.flashcards.find((c) => c.id === id);
	if (!target) {
		return NextResponse.json({ error: "Card not found" }, { status: 404 });
	}
	const now = new Date().toISOString();
	mergeSyncBundle({
		version: 1,
		exportedAt: now,
		chats: [],
		nodes: [],
		chains: [],
		flashcards: [
			{
				...target,
				deleted: true,
				updatedAt: now,
				version: (target.version ?? 1) + 1,
			},
		],
	});
	return NextResponse.json({ ok: true, id });
}
