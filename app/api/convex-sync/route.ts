import { NextResponse } from "next/server";
import { fetchMutation, fetchQuery } from "convex/nextjs";
import { convexAuthNextjsAccessToken } from "@/src/lib/convexAuth";
import { exportSyncBundle, mergeSyncBundle } from "@/src/server";
import type { SyncBundle } from "@/src/core";
import { api } from "../../../convex/_generated/api.js";

export async function GET() {
	try {
		const token = await convexAuthNextjsAccessToken();
		if (!token) {
			return NextResponse.json({ authenticated: false, viewer: null });
		}
		const viewer = await fetchQuery(api.users.getViewer, {}, { token });
		return NextResponse.json({ authenticated: Boolean(viewer), viewer });
	} catch {
		return NextResponse.json({ authenticated: false, viewer: null });
	}
}

export async function POST() {
	const token = await convexAuthNextjsAccessToken();
	if (!token) {
		return NextResponse.json({ error: "Not signed in" }, { status: 401 });
	}

	try {
		const local = exportSyncBundle();
		const payload = {
			chats: local.chats.map((c) => ({
				id: c.id,
				title: c.title,
				kind: c.kind,
				createdAt: c.createdAt,
				updatedAt: c.updatedAt,
				messages: c.messages.map((m) => ({
					id: m.id,
					role: m.role,
					text: m.text,
					...(m.questionJson !== undefined ? { questionJson: m.questionJson } : {}),
					...(m.answerJson !== undefined ? { answerJson: m.answerJson } : {}),
					...(m.planJson !== undefined ? { planJson: m.planJson } : {}),
					...(m.thinking !== undefined ? { thinking: m.thinking } : {}),
					...(m.attachmentJson !== undefined ? { attachmentJson: m.attachmentJson } : {}),
					...(m.confidence !== undefined ? { confidence: m.confidence } : {}),
					createdAt: m.createdAt,
				})),
			})),
			nodes: local.nodes.map((n) => ({
				id: n.id,
				name: n.name,
				statement: n.statement,
				...(n.sessionId !== undefined ? { sessionId: n.sessionId } : {}),
				createdAt: n.createdAt,
				...(n.updatedAt !== undefined ? { updatedAt: n.updatedAt } : {}),
				...(n.version !== undefined ? { version: n.version } : {}),
				...(n.deleted !== undefined ? { deleted: n.deleted } : {}),
			})),
			chains: local.chains.map((ch) => ({
				id: ch.id,
				premises: ch.premises,
				conclusion: ch.conclusion,
				...(ch.sessionId !== undefined ? { sessionId: ch.sessionId } : {}),
				createdAt: ch.createdAt,
			})),
			flashcards: local.flashcards.map((f) => ({
				id: f.id,
				deck: f.deck,
				front: f.front,
				back: f.back,
				dueAt: f.dueAt,
				intervalDays: f.intervalDays,
				ease: f.ease,
				reps: f.reps,
				lapses: f.lapses,
				updatedAt: f.updatedAt,
				...(f.version !== undefined ? { version: f.version } : {}),
				...(f.deleted !== undefined ? { deleted: f.deleted } : {}),
			})),
			...(local.studyEvents ? { studyEvents: local.studyEvents } : {}),
			...(local.restDays ? { restDays: local.restDays } : {}),
			...(local.restDaysUpdatedAt ? { restDaysUpdatedAt: local.restDaysUpdatedAt } : {}),
			...(local.topics ? { topics: local.topics } : {}),
			...(local.notes ? { notes: local.notes } : {}),
			...(local.onboardingState ? { onboardingState: local.onboardingState } : {}),
			deletedChatIds: local.deletedChatIds ?? [],
			deletedNodeIds: local.deletedNodeIds ?? [],
			deletedTopicIds: local.deletedTopicIds ?? [],
			deletedNoteIds: local.deletedNoteIds ?? [],
		};

		const pushRes = await fetchMutation(api.sync.pushBundle, payload, { token });
		const remote = await fetchQuery(api.sync.pullBundle, {}, { token });
		const merged = mergeSyncBundle(remote as SyncBundle);

		return NextResponse.json({
			ok: true,
			syncedAt: pushRes.syncedAt,
			pushed: {
				chats: pushRes.chatsMerged,
				nodes: pushRes.nodesMerged,
				flashcards: pushRes.flashcardsMerged,
			},
			pulled: {
				chats: merged.chatsMerged,
				messages: merged.messagesAdded,
				nodes: merged.nodesMerged,
				flashcards: merged.flashcardsMerged,
			},
		});
	} catch (err) {
		return NextResponse.json(
			{ error: err instanceof Error ? err.message : "Cloud sync failed" },
			{ status: 500 },
		);
	}
}
