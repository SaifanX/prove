import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { mergeProviderConfigs } from "../src/lib/provider-config-merge.ts";
import type { ProviderConfig } from "../src/types.ts";

const BASE_CONFIG: ProviderConfig = {
	activeProvider: "gemini",
	geminiKey: "",
	geminiModel: "gemini-2.5-flash",
	openaiKey: "",
	openaiModel: "gpt-4o",
	anthropicKey: "",
	anthropicModel: "claude-sonnet-4-20250514",
	customBaseUrl: "",
	customKey: "",
	customModel: "",
	tavilyKey: "",
	sttProvider: "groq",
	groqKey: "",
	deepgramKey: "",
};

describe("Prove Android identity & cloud key merge", () => {
	it("configures Android package com.prove.mobile while preserving EAS projectId", () => {
		const appJsonPath = path.resolve(import.meta.dirname, "..", "app.json");
		const parsed = JSON.parse(fs.readFileSync(appJsonPath, "utf8")) as {
			expo: { android?: { package?: string }; extra?: { eas?: { projectId?: string } } };
		};
		assert.equal(parsed.expo.android?.package, "com.prove.mobile");
		assert.equal(parsed.expo.extra?.eas?.projectId, "ad496d6a-a5af-4f3a-ac4f-7140c0e94e5f");
	});

	it("preserves non-empty keys from both local and cloud during merge", () => {
		const local: ProviderConfig = {
			...BASE_CONFIG,
			geminiKey: "AIza-local-key",
			updatedAt: "2027-01-01T10:00:00.000Z",
		};
		const remote: Partial<ProviderConfig> = {
			activeProvider: "openai",
			openaiKey: "sk-cloud-key",
			tavilyKey: "tvly-cloud-key",
			updatedAt: "2027-01-01T12:00:00.000Z",
		};
		const merged = mergeProviderConfigs(local, remote, BASE_CONFIG);
		assert.equal(merged.activeProvider, "openai");
		assert.equal(merged.geminiKey, "AIza-local-key");
		assert.equal(merged.openaiKey, "sk-cloud-key");
		assert.equal(merged.tavilyKey, "tvly-cloud-key");
	});

	it("prefers newer key when both local and cloud set the same provider key", () => {
		const local: ProviderConfig = {
			...BASE_CONFIG,
			geminiKey: "AIza-new-local",
			updatedAt: "2027-01-01T14:00:00.000Z",
		};
		const remote: Partial<ProviderConfig> = {
			geminiKey: "AIza-old-cloud",
			updatedAt: "2027-01-01T12:00:00.000Z",
		};
		const merged = mergeProviderConfigs(local, remote, BASE_CONFIG);
		assert.equal(merged.geminiKey, "AIza-new-local");
	});
});
