import { NextResponse } from "next/server";
import { fetchMutation, fetchQuery } from "convex/nextjs";
import { convexAuthNextjsAccessToken } from "@/src/lib/convexAuth";
import {
	customAuthState,
	exportSyncBundle,
	keyValue,
	mergeSyncBundle,
	readSettingsRecord,
	saveKey,
} from "@/src/server";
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

		let keysSynced = false;
		try {
			const KEY_MAP = [
				["GEMINI_API_KEY", "geminiKey"],
				["OPENAI_API_KEY", "openaiKey"],
				["ANTHROPIC_API_KEY", "anthropicKey"],
				["TAVILY_API_KEY", "tavilyKey"],
				["GROQ_API_KEY", "groqKey"],
				["DEEPGRAM_API_KEY", "deepgramKey"],
			] as const;
			const remoteCfgRow = await fetchQuery(api.sync.loadCloudProviderConfig, {}, { token });
			const remoteCfg: Record<string, unknown> = remoteCfgRow?.configJson
				? (JSON.parse(remoteCfgRow.configJson) as Record<string, unknown>)
				: {};
			const mergedCfg: Record<string, unknown> = { ...remoteCfg };
			let shouldPushCloud = false;

			for (const [envVar, field] of KEY_MAP) {
				const localVal = keyValue(envVar)?.trim() || "";
				const remoteVal = typeof remoteCfg[field] === "string" ? (remoteCfg[field] as string).trim() : "";
				if (!localVal && remoteVal) {
					saveKey(envVar, remoteVal);
					keysSynced = true;
				} else if (localVal && localVal !== remoteVal) {
					mergedCfg[field] = localVal;
					shouldPushCloud = true;
				}
			}
			const localCustomKey = customAuthState(true).key?.trim() || "";
			const localCustomUrl = readSettingsRecord()?.customProvider?.baseUrl?.trim() || "";
			if (localCustomKey && localCustomKey !== remoteCfg.customKey) {
				mergedCfg.customKey = localCustomKey;
				shouldPushCloud = true;
			}
			if (localCustomUrl && localCustomUrl !== remoteCfg.customBaseUrl) {
				mergedCfg.customBaseUrl = localCustomUrl;
				shouldPushCloud = true;
			}
			if (shouldPushCloud) {
				const updatedAt = new Date().toISOString();
				mergedCfg.updatedAt = updatedAt;
				await fetchMutation(
					api.sync.saveCloudProviderConfig,
					{ configJson: JSON.stringify(mergedCfg), updatedAt },
					{ token },
				);
				keysSynced = true;
			}
		} catch {
			// Best-effort key sync; never block chat/graph sync
		}

		return NextResponse.json({
			ok: true,
			syncedAt: pushRes.syncedAt,
			keysSynced,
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
