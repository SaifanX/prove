import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
	buildMobileThreadMessages,
	mapSyncMessageToThreadMessage,
} from "../src/runtime/message-mapper";
import type { SyncMessage } from "../src/types";

const MOBILE_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(MOBILE_ROOT, "..");

function readMobile(rel: string): string {
	return fs.readFileSync(path.join(MOBILE_ROOT, rel), "utf8");
}

function readDesktop(rel: string): string {
	return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

describe("Assistant-UI mobile message mapper", () => {
	it("maps user and assistant SyncMessage including reasoning, tool-calls, and stripped raw XML", () => {
		const userMsg: SyncMessage = {
			id: "u1",
			role: "user",
			text: "Explain Gauss's law",
			createdAt: "2026-12-01T10:00:00Z",
		};
		const mappedUser = mapSyncMessageToThreadMessage(userMsg);
		assert.equal(mappedUser.role, "user");
		assert.equal(mappedUser.content, "Explain Gauss's law");

		const assistantMsg: SyncMessage = {
			id: "a1",
			role: "assistant",
			createdAt: "2026-12-01T10:00:05Z",
			thinking: "Check student intuition about flux first.",
			agentStepsJson: JSON.stringify([
				{ label: "Graph lookup", detail: "2 nodes matched", status: "done" },
			]),
			text: "<thinking>leak</thinking>Electric flux equals enclosed charge over $\\varepsilon_0$.<lh_question>{}</lh_question>",
			questionJson: JSON.stringify({ type: "mcq", question: "Test?" }),
		};
		const mappedAssistant = mapSyncMessageToThreadMessage(assistantMsg);
		assert.equal(mappedAssistant.role, "assistant");
		assert.ok(Array.isArray(mappedAssistant.content));
		const parts = mappedAssistant.content as Array<{ type: string; text?: string; toolName?: string }>;
		assert.equal(parts[0]?.type, "reasoning");
		assert.equal(parts[0]?.text, "Check student intuition about flux first.");
		assert.equal(parts[1]?.type, "tool-call");
		assert.equal(parts[1]?.toolName, "Graph lookup");
		assert.equal(parts[2]?.type, "text");
		assert.equal(parts[2]?.text, "Electric flux equals enclosed charge over $\\varepsilon_0$.");
		assert.equal(mappedAssistant.metadata?.custom?.hasQuestion, true);
	});

	it("projects active streaming, stopped cancelled, and error tail messages deterministically", () => {
		const base: SyncMessage[] = [
			{ id: "u1", role: "user", text: "Hi", createdAt: "2026-12-01T10:00:00Z" },
		];

		const streaming = buildMobileThreadMessages(base, {
			chatId: "c1",
			sending: true,
			streamingText: "Step 1",
			streamingThinking: "Planning steps",
			liveSteps: [{ label: "Searching knowledge", status: "active" }],
			stoppedRun: null,
			lastError: null,
		});
		assert.equal(streaming.length, 2);
		assert.deepEqual(streaming[1]?.status, { type: "running" });

		const stopped = buildMobileThreadMessages(base, {
			chatId: "c1",
			sending: false,
			streamingText: "",
			streamingThinking: "",
			liveSteps: [],
			stoppedRun: {
				partialText: "Halfway explanation",
				partialThinking: "Checking prerequisites",
				steps: [{ label: "Preparing turn", status: "done" }],
				retryText: "Hi",
				stoppedAt: 1700000000000,
			},
			lastError: null,
		});
		assert.equal(stopped.length, 2);
		assert.deepEqual(stopped[1]?.status, { type: "incomplete", reason: "cancelled" });

		const errored = buildMobileThreadMessages(base, {
			chatId: "c1",
			sending: false,
			streamingText: "",
			streamingThinking: "",
			liveSteps: [],
			stoppedRun: null,
			lastError: { message: "401 Invalid API key", retryText: "Hi" },
		});
		assert.equal(errored.length, 2);
		assert.deepEqual(errored[1]?.status, {
			type: "incomplete",
			reason: "error",
			error: "401 Invalid API key",
		});
	});
});

describe("Assistant-UI cross-platform wiring & invariants", () => {
	it("wires real @assistant-ui/react-native primitives across App, Drawer, and ChatScreen without @assistant-ui/react", () => {
		const appSrc = readMobile("App.tsx");
		const drawerSrc = readMobile("src/components/AssistantThreadDrawer.tsx");
		const chatSrc = readMobile("src/screens/ChatScreen.tsx");
		const runtimeSrc = readMobile("src/runtime/useProveMobileRuntime.ts");

		assert.match(appSrc, /AssistantRuntimeProvider/);
		assert.match(appSrc, /useProveMobileRuntime/);
		assert.match(drawerSrc, /ThreadListPrimitive\.Root/);
		assert.match(drawerSrc, /ThreadListPrimitive\.New/);
		assert.match(chatSrc, /ThreadPrimitive\.Root/);
		assert.match(chatSrc, /ComposerPrimitive\.Root/);
		assert.match(chatSrc, /ComposerPrimitive\.Input/);
		assert.match(chatSrc, /ComposerPrimitive\.Send/);
		assert.match(chatSrc, /ComposerPrimitive\.Cancel/);
		assert.match(chatSrc, /MobileAgentStatus/);
		assert.match(chatSrc, /MobileStoppedRun/);
		assert.match(chatSrc, /MobileErrorState/);
		assert.match(chatSrc, /persistUserMessage:\s*false/);
		assert.match(runtimeSrc, /@assistant-ui\/react-native/);
		assert.doesNotMatch(runtimeSrc, /@assistant-ui\/react["']/);
	});

	it("wires @assistant-ui/react runtime + Prove elements into Desktop components/chat.tsx without regressing Home", () => {
		const desktopChat = readDesktop("components/chat.tsx");
		const desktopRuntime = readDesktop("components/assistant-ui/use-prove-desktop-runtime.ts");
		const desktopElements = readDesktop("components/assistant-ui/prove-elements.tsx");

		assert.match(desktopChat, /AssistantRuntimeProvider/);
		assert.match(desktopChat, /useProveDesktopRuntime/);
		assert.match(desktopChat, /ProveAgentStatus/);
		assert.match(desktopChat, /ProveStoppedRun/);
		assert.match(desktopChat, /ProveErrorState/);
		assert.match(desktopElements, /data-testid="retry-failed-turn"/);
		assert.match(desktopRuntime, /useExternalStoreRuntime/);
		assert.doesNotMatch(desktopRuntime, /@assistant-ui\/react-native/);
	});
});
