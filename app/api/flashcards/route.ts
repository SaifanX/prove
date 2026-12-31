import { NextResponse } from "next/server";
import { exportSyncBundle, mergeSyncBundle } from "@/src/server";
import type { SyncFlashcard } from "@/src/core";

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
		card?: SyncFlashcard;
		rating?: 1 | 2 | 3 | 4;
		studyEventKind?: "focus" | "review" | "chat";
	};
	const now = new Date().toISOString();
	const cardsToMerge: SyncFlashcard[] = [];
	if (body.card) {
		const c = body.card;
		if (body.rating) {
			const r = body.rating;
			const lapses = r === 1 ? (c.lapses || 0) + 1 : c.lapses || 0;
			const reps = r === 1 ? 0 : (c.reps || 0) + 1;
			const ease = Math.max(1.3, (c.ease || 2.5) + (r === 4 ? 0.15 : r === 2 ? -0.15 : r === 1 ? -0.2 : 0));
			const intervalDays =
				r === 1 ? 0.01 : reps <= 1 ? (r === 4 ? 4 : 1) : Math.max(1, Math.round((c.intervalDays || 1) * ease));
			const dueAt = new Date(Date.now() + intervalDays * 86_400_000).toISOString();
			cardsToMerge.push({
				...c,
				lapses,
				reps,
				ease,
				intervalDays,
				dueAt,
				updatedAt: now,
				version: (c.version ?? 1) + 1,
			});
		} else {
			cardsToMerge.push({
				...c,
				updatedAt: now,
				version: (c.version ?? 1) + 1,
			});
		}
	}
	const studyEvents = body.studyEventKind
		? [{ id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, kind: body.studyEventKind, createdAt: now }]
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
