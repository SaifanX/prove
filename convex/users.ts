import { components } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

export const createUser = internalMutation({
	args: {
		method: v.object({
			name: v.literal("usernamePassword"),
			profile: v.object({}),
		}),
	},
	returns: v.id("users"),
	handler: async (ctx) => {
		return await ctx.db.insert("users", {});
	},
});

/** Return the signed-in user's username and synced record counts for the Desktop User page. */
export const getViewer = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) return null;
		const userDoc = await ctx.db.get(userId);
		if (!userDoc) return null;
		const [username, chats, nodes, flashcards] = await Promise.all([
			ctx.runQuery(components.authUsername.public.getUsername, { userId }),
			ctx.db.query("chats").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("graphNodes").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
			ctx.db.query("flashcards").withIndex("by_user", (q) => q.eq("userId", userId)).collect(),
		]);
		return {
			username: username ?? "User",
			counts: {
				chats: chats.filter((c) => !c.deleted).length,
				nodes: nodes.filter((n) => !n.deleted).length,
				flashcards: flashcards.filter((f) => !f.deleted).length,
			},
		};
	},
});

/** Immediately and permanently delete the signed-in user and ALL of their data. */
export const deleteMyAccount = mutation({
	args: {},
	returns: v.object({ ok: v.boolean(), deletedCount: v.number() }),
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw new Error("Unauthenticated");

		const tablesByUser = [
			"chats",
			"messages",
			"graphNodes",
			"graphChains",
			"flashcards",
			"studyEvents",
			"studyPreferences",
			"topics",
			"notes",
			"onboardingState",
			"providerConfigs",
		] as const;

		let deletedCount = 0;
		for (const table of tablesByUser) {
			const rows = await ctx.db
				.query(table)
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.collect();
			for (const row of rows) {
				try {
					if (await ctx.db.get(row._id)) {
						await ctx.db.delete(row._id);
						deletedCount += 1;
					}
				} catch {
					// Already deleted in this or a concurrent request
				}
			}
		}

		// Delete syncOps (indexed by_user_opId)
		const syncRows = await ctx.db
			.query("syncOps")
			.withIndex("by_user_opId", (q) => q.eq("userId", userId))
			.collect();
		for (const row of syncRows) {
			try {
				if (await ctx.db.get(row._id)) {
					await ctx.db.delete(row._id);
					deletedCount += 1;
				}
			} catch {
				// Already deleted
			}
		}

		try {
			if (await ctx.db.get(userId)) {
				await ctx.db.delete(userId);
				deletedCount += 1;
			}
		} catch {
			// Already deleted
		}

		return { ok: true, deletedCount };
	},
});
