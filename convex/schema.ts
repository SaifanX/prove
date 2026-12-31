import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
	users: defineTable({}),

	chats: defineTable({
		userId: v.id("users"),
		chatId: v.string(),
		title: v.string(),
		kind: v.union(v.literal("teach"), v.literal("practice")),
		createdAt: v.string(),
		updatedAt: v.string(),
		version: v.optional(v.number()),
		deleted: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_user_chatId", ["userId", "chatId"]),

	messages: defineTable({
		userId: v.id("users"),
		messageId: v.string(),
		chatId: v.string(),
		role: v.union(v.literal("user"), v.literal("assistant")),
		text: v.string(),
		questionJson: v.optional(v.string()),
		planJson: v.optional(v.string()),
		answerJson: v.optional(v.string()),
		thinking: v.optional(v.string()),
		attachmentJson: v.optional(v.string()),
		confidence: v.optional(v.number()),
		createdAt: v.string(),
	})
		.index("by_user", ["userId"])
		.index("by_user_messageId", ["userId", "messageId"])
		.index("by_user_chatId", ["userId", "chatId"]),

	graphNodes: defineTable({
		userId: v.id("users"),
		nodeId: v.string(),
		name: v.string(),
		statement: v.string(),
		sessionId: v.optional(v.string()),
		createdAt: v.string(),
		updatedAt: v.optional(v.string()),
		version: v.optional(v.number()),
		deleted: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_user_nodeId", ["userId", "nodeId"]),

	graphChains: defineTable({
		userId: v.id("users"),
		chainId: v.string(),
		premises: v.array(v.string()),
		conclusion: v.string(),
		sessionId: v.optional(v.string()),
		createdAt: v.string(),
	})
		.index("by_user", ["userId"])
		.index("by_user_chainId", ["userId", "chainId"]),

	flashcards: defineTable({
		userId: v.id("users"),
		cardId: v.string(),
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
		deleted: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_user_cardId", ["userId", "cardId"]),

	studyEvents: defineTable({
		userId: v.id("users"),
		eventId: v.string(),
		kind: v.union(v.literal("focus"), v.literal("review"), v.literal("chat")),
		createdAt: v.string(),
	})
		.index("by_user", ["userId"])
		.index("by_user_eventId", ["userId", "eventId"]),

	studyPreferences: defineTable({
		userId: v.id("users"),
		restDays: v.array(v.string()),
		updatedAt: v.string(),
	}).index("by_user", ["userId"]),

	syncOps: defineTable({
		userId: v.id("users"),
		opId: v.string(),
		processedAt: v.string(),
	})
		.index("by_user_opId", ["userId", "opId"]),
});
