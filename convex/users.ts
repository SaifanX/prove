import { components } from "./_generated/api";
import { internalMutation, query } from "./_generated/server";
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
