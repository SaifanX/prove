import { internalMutation, mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

/** Pull all active & deleted records belonging strictly to the signed-in user. */
export const pullBundle = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");

		const [chats, messages, nodes, chains, flashcards, studyEvents, studyPref] = await Promise.all([
			ctx.db.query("chats").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("messages").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("graphNodes").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("graphChains").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("flashcards").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("studyEvents").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("studyPreferences").withIndex("by_user", (q) => q.eq("userId", userId)).first(),
		]);

		const msgsByChat = new Map<string, typeof messages>();
		for (const m of messages) {
			const list = msgsByChat.get(m.chatId) ?? [];
			list.push(m);
			msgsByChat.set(m.chatId, list);
		}

		return {
			version: 1 as const,
			exportedAt: new Date().toISOString(),
			chats: chats
				.filter((c) => !c.deleted)
				.map((c) => ({
					id: c.chatId,
					title: c.title,
					kind: c.kind,
					createdAt: c.createdAt,
					updatedAt: c.updatedAt,
					version: c.version ?? 1,
					messages: (msgsByChat.get(c.chatId) ?? [])
						.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
						.map((m) => ({
							id: m.messageId,
							role: m.role,
							text: m.text,
							questionJson: m.questionJson,
							answerJson: m.answerJson,
							planJson: m.planJson,
							thinking: m.thinking,
							attachmentJson: m.attachmentJson,
							confidence: m.confidence,
							createdAt: m.createdAt,
						})),
				})),
			nodes: nodes
				.filter((n) => !n.deleted)
				.map((n) => ({
					id: n.nodeId,
					name: n.name,
					statement: n.statement,
					sessionId: n.sessionId,
					createdAt: n.createdAt,
					updatedAt: n.updatedAt ?? n.createdAt,
					version: n.version ?? 1,
				})),
			chains: chains.map((ch) => ({
				id: ch.chainId,
				premises: ch.premises,
				conclusion: ch.conclusion,
				sessionId: ch.sessionId,
				createdAt: ch.createdAt,
			})),
			flashcards: flashcards.map((f) => ({
				id: f.cardId,
				deck: f.deck,
				front: f.front,
				back: f.back,
				dueAt: f.dueAt,
				intervalDays: f.intervalDays,
				ease: f.ease,
				reps: f.reps,
				lapses: f.lapses,
				updatedAt: f.updatedAt,
				version: f.version ?? 1,
				deleted: f.deleted,
			})),
			studyEvents: studyEvents.map((e) => ({
				id: e.eventId,
				kind: e.kind,
				createdAt: e.createdAt,
			})),
			restDays: studyPref?.restDays ?? [],
			restDaysUpdatedAt: studyPref?.updatedAt,
			deletedChatIds: chats.filter((c) => c.deleted).map((c) => c.chatId),
			deletedNodeIds: nodes.filter((n) => n.deleted).map((n) => n.nodeId),
		};
	},
});

/** Idempotent upsert/merge scoped strictly to the signed-in user. */
export const pushBundle = mutation({
	args: {
		opIds: v.optional(v.array(v.string())),
		chats: v.array(
			v.object({
				id: v.string(),
				title: v.string(),
				kind: v.union(v.literal("teach"), v.literal("practice")),
				createdAt: v.string(),
				updatedAt: v.string(),
				version: v.optional(v.number()),
				messages: v.array(
					v.object({
						id: v.string(),
						role: v.union(v.literal("user"), v.literal("assistant")),
						text: v.string(),
						questionJson: v.optional(v.string()),
						answerJson: v.optional(v.string()),
						planJson: v.optional(v.string()),
						thinking: v.optional(v.string()),
						attachmentJson: v.optional(v.string()),
						confidence: v.optional(v.number()),
						createdAt: v.string(),
					}),
				),
			}),
		),
		nodes: v.array(
			v.object({
				id: v.string(),
				name: v.string(),
				statement: v.string(),
				sessionId: v.optional(v.string()),
				createdAt: v.string(),
				updatedAt: v.optional(v.string()),
				version: v.optional(v.number()),
				deleted: v.optional(v.boolean()),
			}),
		),
		chains: v.array(
			v.object({
				id: v.string(),
				premises: v.array(v.string()),
				conclusion: v.string(),
				sessionId: v.optional(v.string()),
				createdAt: v.string(),
			}),
		),
		flashcards: v.array(
			v.object({
				id: v.string(),
				deck: v.string(),
				front: v.string(),
				back: v.string(),
				dueAt: v.string(),
				intervalDays: v.number(),
				ease: v.number(),
				reps: v.number(),
				lapses: v.number(),
				updatedAt: v.string(),
				version: v.optional(v.number()),
				deleted: v.optional(v.boolean()),
			}),
		),
		studyEvents: v.optional(
			v.array(
				v.object({
					id: v.string(),
					kind: v.union(v.literal("focus"), v.literal("review"), v.literal("chat")),
					createdAt: v.string(),
				}),
			),
		),
		restDays: v.optional(v.array(v.string())),
		restDaysUpdatedAt: v.optional(v.string()),
		deletedChatIds: v.optional(v.array(v.string())),
		deletedNodeIds: v.optional(v.array(v.string())),
	},
	handler: async (ctx, args) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");

		const nowIso = new Date().toISOString();
		const acknowledgedOpIds: string[] = [];
		for (const opId of args.opIds ?? []) {
			const seen = await ctx.db
				.query("syncOps")
				.withIndex("by_user_opId", (q) => q.eq("userId", userId).eq("opId", opId))
				.unique();
			if (!seen) {
				await ctx.db.insert("syncOps", { userId, opId, processedAt: nowIso });
			}
			acknowledgedOpIds.push(opId);
		}

		const delChats = new Set(args.deletedChatIds ?? []);
		const delNodes = new Set(args.deletedNodeIds ?? []);

		for (const id of delChats) {
			const row = await ctx.db
				.query("chats")
				.withIndex("by_user_chatId", (q) => q.eq("userId", userId).eq("chatId", id))
				.unique();
			if (row) await ctx.db.patch(row._id, { deleted: true });
		}
		for (const id of delNodes) {
			const row = await ctx.db
				.query("graphNodes")
				.withIndex("by_user_nodeId", (q) => q.eq("userId", userId).eq("nodeId", id))
				.unique();
			if (row) await ctx.db.patch(row._id, { deleted: true, updatedAt: nowIso });
		}

		let chatsMerged = 0;
		for (const chat of args.chats) {
			if (delChats.has(chat.id) || chat.messages.length === 0) continue;
			const existing = await ctx.db
				.query("chats")
				.withIndex("by_user_chatId", (q) => q.eq("userId", userId).eq("chatId", chat.id))
				.unique();
			if (!existing) {
				await ctx.db.insert("chats", {
					userId,
					chatId: chat.id,
					title: chat.title,
					kind: chat.kind,
					createdAt: chat.createdAt,
					updatedAt: chat.updatedAt,
					version: chat.version ?? 1,
					deleted: false,
				});
				chatsMerged += 1;
			} else if (!existing.deleted && Date.parse(chat.updatedAt) > Date.parse(existing.updatedAt)) {
				await ctx.db.patch(existing._id, {
					title: chat.title,
					updatedAt: chat.updatedAt,
					version: Math.max(existing.version ?? 1, chat.version ?? 1),
				});
			}
			for (const msg of chat.messages) {
				const found = await ctx.db
					.query("messages")
					.withIndex("by_user_messageId", (q) => q.eq("userId", userId).eq("messageId", msg.id))
					.unique();
				if (!found) {
					await ctx.db.insert("messages", {
						userId,
						messageId: msg.id,
						chatId: chat.id,
						role: msg.role,
						text: msg.text,
						questionJson: msg.questionJson,
						answerJson: msg.answerJson,
						planJson: msg.planJson,
						thinking: msg.thinking,
						attachmentJson: msg.attachmentJson,
						confidence: msg.confidence,
						createdAt: msg.createdAt,
					});
				} else {
					const patch: { planJson?: string; answerJson?: string; attachmentJson?: string } = {};
					if (msg.planJson && !found.planJson) patch.planJson = msg.planJson;
					if (msg.answerJson && !found.answerJson) patch.answerJson = msg.answerJson;
					if (msg.attachmentJson && (!found.attachmentJson || (msg.attachmentJson.includes("storageId") && !found.attachmentJson.includes("storageId")))) {
						patch.attachmentJson = msg.attachmentJson;
					}
					if (patch.planJson || patch.answerJson || patch.attachmentJson) {
						await ctx.db.patch(found._id, patch);
					}
				}
			}
		}

		let nodesMerged = 0;
		for (const node of args.nodes) {
			if (node.deleted || delNodes.has(node.id)) continue;
			const existing = await ctx.db
				.query("graphNodes")
				.withIndex("by_user_nodeId", (q) => q.eq("userId", userId).eq("nodeId", node.id))
				.unique();
			const incomingTs = Date.parse(node.updatedAt ?? node.createdAt) || 0;
			if (!existing) {
				await ctx.db.insert("graphNodes", {
					userId,
					nodeId: node.id,
					name: node.name,
					statement: node.statement,
					sessionId: node.sessionId,
					createdAt: node.createdAt,
					updatedAt: node.updatedAt ?? node.createdAt,
					version: node.version ?? 1,
					deleted: false,
				});
				nodesMerged += 1;
			} else if (!existing.deleted) {
				const existingTs = Date.parse(existing.updatedAt ?? existing.createdAt) || 0;
				const incomingVer = node.version ?? 1;
				const existingVer = existing.version ?? 1;
				if (
					(incomingVer > existingVer || incomingTs > existingTs) &&
					(existing.name !== node.name || existing.statement !== node.statement)
				) {
					await ctx.db.patch(existing._id, {
						name: node.name,
						statement: node.statement,
						updatedAt: node.updatedAt ?? node.createdAt,
						version: Math.max(existingVer, incomingVer),
					});
					nodesMerged += 1;
				}
			}
		}

		for (const ch of args.chains) {
			const existing = await ctx.db
				.query("graphChains")
				.withIndex("by_user_chainId", (q) => q.eq("userId", userId).eq("chainId", ch.id))
				.unique();
			if (!existing) {
				await ctx.db.insert("graphChains", {
					userId,
					chainId: ch.id,
					premises: ch.premises,
					conclusion: ch.conclusion,
					sessionId: ch.sessionId,
					createdAt: ch.createdAt,
				});
			}
		}

		let flashcardsMerged = 0;
		for (const card of args.flashcards) {
			const existing = await ctx.db
				.query("flashcards")
				.withIndex("by_user_cardId", (q) => q.eq("userId", userId).eq("cardId", card.id))
				.unique();
			if (!existing) {
				await ctx.db.insert("flashcards", {
					userId,
					cardId: card.id,
					deck: card.deck,
					front: card.front,
					back: card.back,
					dueAt: card.dueAt,
					intervalDays: card.intervalDays,
					ease: card.ease,
					reps: card.reps,
					lapses: card.lapses,
					updatedAt: card.updatedAt,
					version: card.version ?? 1,
					deleted: card.deleted === true,
				});
				flashcardsMerged += 1;
			} else if (Date.parse(card.updatedAt) > Date.parse(existing.updatedAt) || (card.version ?? 1) > (existing.version ?? 1)) {
				await ctx.db.patch(existing._id, {
					deck: card.deck,
					front: card.front,
					back: card.back,
					dueAt: card.dueAt,
					intervalDays: card.intervalDays,
					ease: card.ease,
					reps: card.reps,
					lapses: card.lapses,
					updatedAt: card.updatedAt,
					version: Math.max(existing.version ?? 1, card.version ?? 1),
					deleted: card.deleted === true,
				});
				flashcardsMerged += 1;
			}
		}

		for (const ev of args.studyEvents ?? []) {
			const existingEv = await ctx.db
				.query("studyEvents")
				.withIndex("by_user_eventId", (q) => q.eq("userId", userId).eq("eventId", ev.id))
				.unique();
			if (!existingEv) {
				await ctx.db.insert("studyEvents", {
					userId,
					eventId: ev.id,
					kind: ev.kind,
					createdAt: ev.createdAt,
				});
			}
		}

		if (args.restDays !== undefined) {
			const pref = await ctx.db.query("studyPreferences").withIndex("by_user", (q) => q.eq("userId", userId)).first();
			if (!pref) {
				await ctx.db.insert("studyPreferences", {
					userId,
					restDays: [...new Set(args.restDays)],
					updatedAt: args.restDaysUpdatedAt ?? nowIso,
				});
			} else {
				const incomingPrefTs = Date.parse(args.restDaysUpdatedAt ?? "") || 0;
				const existingPrefTs = Date.parse(pref.updatedAt) || 0;
				const mergedRest = incomingPrefTs >= existingPrefTs
					? [...new Set(args.restDays)]
					: [...new Set([...pref.restDays, ...args.restDays])];
				await ctx.db.patch(pref._id, {
					restDays: mergedRest,
					updatedAt: incomingPrefTs >= existingPrefTs ? (args.restDaysUpdatedAt ?? nowIso) : pref.updatedAt,
				});
			}
		}

		return {
			ok: true,
			syncedAt: nowIso,
			acknowledgedOpIds,
			chatsMerged,
			nodesMerged,
			flashcardsMerged,
		};
	},
});

/** Generate a short-lived Convex File Storage upload URL for the authenticated user. */
export const generateUploadUrl = mutation({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");
		return await ctx.storage.generateUploadUrl();
	},
});

/** Resolve a Convex File Storage ID to a temporary download URL for the authenticated user. */
export const getStorageUrl = query({
	args: { storageId: v.id("_storage") },
	handler: async (ctx, args) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");
		return await ctx.storage.getUrl(args.storageId);
	},
});

/** Wipe all test data across all accounts and tables (for resetting dev environment). */
export const wipeAllTestData = internalMutation({
	args: {},
	handler: async (ctx) => {
		const tables = [
			"chats",
			"messages",
			"graphNodes",
			"graphChains",
			"flashcards",
			"studyEvents",
			"studyPreferences",
			"syncOps",
			"users",
			"authSessions",
			"authAccounts",
			"authRefreshTokens",
			"authVerificationCodes",
			"authRateLimits",
		] as const;
		const counts: Record<string, number> = {};
		for (const table of tables) {
			try {
				const rows = await (ctx.db.query(table as "chats") as any).collect();
				for (const row of rows) {
					await ctx.db.delete(row._id);
				}
				counts[table] = rows.length;
			} catch {
				counts[table] = 0;
			}
		}
		return { ok: true, deleted: counts };
	},
});

/** Clear all chats, messages, graphs, flashcards, study events, and sync ops while keeping auth accounts intact. */
export const clearAllAppData = internalMutation({
	args: {},
	handler: async (ctx) => {
		const tables = [
			"chats",
			"messages",
			"graphNodes",
			"graphChains",
			"flashcards",
			"studyEvents",
			"studyPreferences",
			"syncOps",
		] as const;
		const deleted: Record<string, number> = {};
		for (const table of tables) {
			const rows = await ctx.db.query(table).collect();
			for (const row of rows) {
				await ctx.db.delete(row._id);
			}
			deleted[table] = rows.length;
		}
		return { ok: true, deleted };
	},
});

/** Seed a single chat + its messages into a specific user account. */
export const seedUserChat = internalMutation({
	args: {
		userId: v.id("users"),
		chat: v.object({
			id: v.string(),
			title: v.string(),
			kind: v.union(v.literal("teach"), v.literal("practice")),
			createdAt: v.string(),
			updatedAt: v.string(),
			messages: v.array(
				v.object({
					id: v.string(),
					role: v.union(v.literal("user"), v.literal("assistant")),
					text: v.string(),
					questionJson: v.optional(v.string()),
					answerJson: v.optional(v.string()),
					planJson: v.optional(v.string()),
					thinking: v.optional(v.string()),
					attachmentJson: v.optional(v.string()),
					confidence: v.optional(v.number()),
					createdAt: v.string(),
				}),
			),
		}),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("chats")
			.withIndex("by_user_chatId", (q) => q.eq("userId", args.userId).eq("chatId", args.chat.id))
			.unique();
		if (!existing) {
			await ctx.db.insert("chats", {
				userId: args.userId,
				chatId: args.chat.id,
				title: args.chat.title,
				kind: args.chat.kind,
				createdAt: args.chat.createdAt,
				updatedAt: args.chat.updatedAt,
				version: 1,
				deleted: false,
			});
		}
		for (const msg of args.chat.messages) {
			await ctx.db.insert("messages", {
				userId: args.userId,
				messageId: msg.id,
				chatId: args.chat.id,
				role: msg.role,
				text: msg.text,
				questionJson: msg.questionJson,
				answerJson: msg.answerJson,
				planJson: msg.planJson,
				thinking: msg.thinking,
				attachmentJson: msg.attachmentJson,
				confidence: msg.confidence,
				createdAt: msg.createdAt,
			});
		}
		return { ok: true, chatId: args.chat.id, messages: args.chat.messages.length };
	},
});

/** Seed graph nodes, chains, and flashcards into a specific user account. */
export const seedUserGraphAndCards = internalMutation({
	args: {
		userId: v.id("users"),
		nodes: v.array(
			v.object({
				id: v.string(),
				name: v.string(),
				statement: v.string(),
				sessionId: v.optional(v.string()),
				createdAt: v.string(),
				updatedAt: v.optional(v.string()),
			}),
		),
		chains: v.array(
			v.object({
				id: v.string(),
				premises: v.array(v.string()),
				conclusion: v.string(),
				sessionId: v.optional(v.string()),
				createdAt: v.string(),
			}),
		),
		flashcards: v.array(
			v.object({
				id: v.string(),
				deck: v.string(),
				front: v.string(),
				back: v.string(),
				dueAt: v.string(),
				intervalDays: v.number(),
				ease: v.number(),
				reps: v.number(),
				lapses: v.number(),
				updatedAt: v.string(),
			}),
		),
	},
	handler: async (ctx, args) => {
		for (const n of args.nodes) {
			await ctx.db.insert("graphNodes", {
				userId: args.userId,
				nodeId: n.id,
				name: n.name,
				statement: n.statement,
				sessionId: n.sessionId,
				createdAt: n.createdAt,
				updatedAt: n.updatedAt ?? n.createdAt,
				version: 1,
				deleted: false,
			});
		}
		for (const ch of args.chains) {
			await ctx.db.insert("graphChains", {
				userId: args.userId,
				chainId: ch.id,
				premises: ch.premises,
				conclusion: ch.conclusion,
				sessionId: ch.sessionId,
				createdAt: ch.createdAt,
			});
		}
		for (const f of args.flashcards) {
			await ctx.db.insert("flashcards", {
				userId: args.userId,
				cardId: f.id,
				deck: f.deck,
				front: f.front,
				back: f.back,
				dueAt: f.dueAt,
				intervalDays: f.intervalDays,
				ease: f.ease,
				reps: f.reps,
				lapses: f.lapses,
				updatedAt: f.updatedAt,
				version: 1,
				deleted: false,
			});
		}
		return {
			ok: true,
			nodes: args.nodes.length,
			chains: args.chains.length,
			flashcards: args.flashcards.length,
		};
	},
});
