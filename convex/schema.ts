import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
	users: defineTable({}),

	chats: defineTable({
		userId: v.id("users"),
		chatId: v.string(),
		title: v.string(),
		kind: v.union(v.literal("teach"), v.literal("practice")),
		mode: v.optional(v.union(v.literal("teach"), v.literal("practice"), v.literal("explore"))),
		topicId: v.optional(v.string()),
		archived: v.optional(v.boolean()),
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
		agentStepsJson: v.optional(v.string()),
		focusJson: v.optional(v.string()),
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
		topicId: v.optional(v.string()),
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
		topicId: v.optional(v.string()),
		sourceNoteId: v.optional(v.string()),
		sourceNodeId: v.optional(v.string()),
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
		kind: v.union(
			v.literal("focus"),
			v.literal("review"),
			v.literal("chat"),
			v.literal("session_study"),
			v.literal("intercept"),
			v.literal("app_leave"),
		),
		dateKey: v.optional(v.string()),
		minutes: v.optional(v.number()),
		metaJson: v.optional(v.string()),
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

	topics: defineTable({
		userId: v.id("users"),
		topicId: v.string(),
		name: v.string(),
		description: v.optional(v.string()),
		color: v.optional(v.string()),
		createdAt: v.string(),
		updatedAt: v.string(),
		version: v.optional(v.number()),
		deleted: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_user_topicId", ["userId", "topicId"]),

	notes: defineTable({
		userId: v.id("users"),
		noteId: v.string(),
		topicId: v.optional(v.string()),
		title: v.string(),
		content: v.string(),
		linkedNodeIds: v.optional(v.array(v.string())),
		linkedChatIds: v.optional(v.array(v.string())),
		createdAt: v.string(),
		updatedAt: v.string(),
		version: v.optional(v.number()),
		deleted: v.boolean(),
	})
		.index("by_user", ["userId"])
		.index("by_user_noteId", ["userId", "noteId"]),

	onboardingState: defineTable({
		userId: v.id("users"),
		completed: v.boolean(),
		currentStep: v.number(),
		goals: v.array(v.string()),
		firstTopicId: v.optional(v.string()),
		updatedAt: v.string(),
	}).index("by_user", ["userId"]),

	providerConfigs: defineTable({
		userId: v.id("users"),
		configJson: v.string(),
		updatedAt: v.string(),
	}).index("by_user", ["userId"]),
});
