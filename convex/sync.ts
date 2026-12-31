import { mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

/** Pull all active & deleted records belonging strictly to the signed-in user. */
export const pullBundle = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");

		const [chats, messages, nodes, chains, flashcards] = await Promise.all([
			ctx.db.query("chats").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("messages").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("graphNodes").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("graphChains").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("flashcards").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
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
				deleted: f.deleted,
			})),
			deletedChatIds: chats.filter((c) => c.deleted).map((c) => c.chatId),
			deletedNodeIds: nodes.filter((n) => n.deleted).map((n) => n.nodeId),
		};
	},
});

/** Idempotent upsert/merge scoped strictly to the signed-in user. */
export const pushBundle = mutation({
	args: {
		chats: v.array(
			v.object({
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
				deleted: v.optional(v.boolean()),
			}),
		),
		deletedChatIds: v.optional(v.array(v.string())),
		deletedNodeIds: v.optional(v.array(v.string())),
	},
	handler: async (ctx, args) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");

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
			if (row) await ctx.db.patch(row._id, { deleted: true });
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
					deleted: false,
				});
				chatsMerged += 1;
			} else if (!existing.deleted && Date.parse(chat.updatedAt) > Date.parse(existing.updatedAt)) {
				await ctx.db.patch(existing._id, { title: chat.title, updatedAt: chat.updatedAt });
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
						confidence: msg.confidence,
						createdAt: msg.createdAt,
					});
				} else {
					const patch: { planJson?: string; answerJson?: string } = {};
					if (msg.planJson && !found.planJson) patch.planJson = msg.planJson;
					if (msg.answerJson && !found.answerJson) patch.answerJson = msg.answerJson;
					if (patch.planJson || patch.answerJson) {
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
					deleted: false,
				});
				nodesMerged += 1;
			} else if (!existing.deleted) {
				const existingTs = Date.parse(existing.updatedAt ?? existing.createdAt) || 0;
				if (incomingTs > existingTs && (existing.name !== node.name || existing.statement !== node.statement)) {
					await ctx.db.patch(existing._id, {
						name: node.name,
						statement: node.statement,
						updatedAt: node.updatedAt ?? node.createdAt,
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
					deleted: card.deleted === true,
				});
				flashcardsMerged += 1;
			} else if (Date.parse(card.updatedAt) > Date.parse(existing.updatedAt)) {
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
					deleted: card.deleted === true,
				});
				flashcardsMerged += 1;
			}
		}

		return { ok: true, syncedAt: new Date().toISOString(), chatsMerged, nodesMerged, flashcardsMerged };
	},
});
