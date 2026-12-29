import type { PlanBlockData, ProviderConfig, StructuredQuestion, SyncMessage } from "../types";

export interface AiTurnInput {
	kind: "teach" | "practice";
	history: SyncMessage[];
	userText: string;
	imageBase64?: string;
	imageMime?: string;
	pdfBase64?: string;
	pdfName?: string;
	toolContext?: string;
	onToken?: (visibleTextSoFar: string) => void;
	signal?: { aborted: boolean; onAbort?: () => void };
}

export interface ExtractedNodeCandidate {
	name: string;
	statement: string;
}

export interface AiTurnOutput {
	text: string;
	thinking?: string;
	question?: StructuredQuestion;
	plan?: PlanBlockData;
	extractedNodes: ExtractedNodeCandidate[];
}

const MODEL_PRICING_PER_1M: Record<string, { input: number; output: number; contextWindow: number }> = {
	"gemini-2.5-flash": { input: 0.3, output: 2.5, contextWindow: 1_000_000 },
	"gemini-2.5-pro": { input: 1.25, output: 10.0, contextWindow: 1_000_000 },
	"gemini-2.0-flash": { input: 0.1, output: 0.4, contextWindow: 1_000_000 },
	"gpt-4o-mini": { input: 0.15, output: 0.6, contextWindow: 128_000 },
	"gpt-4o": { input: 2.5, output: 10.0, contextWindow: 128_000 },
	"gpt-4.1-mini": { input: 0.4, output: 1.6, contextWindow: 1_000_000 },
	"claude-sonnet-4-20250514": { input: 3.0, output: 15.0, contextWindow: 200_000 },
	"claude-3-5-haiku-latest": { input: 0.8, output: 4.0, contextWindow: 200_000 },
};

export function getModelSpecs(model: string): { inputPer1M: number; outputPer1M: number; contextWindow: number } {
	const clean = model.trim().toLowerCase();
	for (const [k, v] of Object.entries(MODEL_PRICING_PER_1M)) {
		if (clean.includes(k)) return { inputPer1M: v.input, outputPer1M: v.output, contextWindow: v.contextWindow };
	}
	return { inputPer1M: 0.5, outputPer1M: 2.0, contextWindow: 128_000 };
}

export function estimateChatCost(model: string, inputTokens: number, outputTokens: number): number {
	const spec = getModelSpecs(model);
	return (inputTokens / 1_000_000) * spec.inputPer1M + (outputTokens / 1_000_000) * spec.outputPer1M;
}

export interface ProviderTestResult {
	ok: boolean;
	model: string;
	latencyMs?: number;
	error?: string;
}

const TEACH_SYSTEM = `You are LearnHarness, an adaptive tutor using Measure -> Plan -> Teach:
1. First probe what the learner already knows before explaining.
2. Build one clear reasoning step at a time. Ask for their thinking rather than giving away answers prematurely.
When laying out a multi-step study plan or roadmap, you may include ONE JSON block wrapped in <lh_plan>{...}</lh_plan>:
{"title":"Plan title","steps":[{"id":"1","label":"First step","status":"current"},{"id":"2","label":"Next step","status":"pending","parents":["1"]}]}
When posing a check or probe question, append ONE JSON block wrapped in <lh_question>{...}</lh_question>:
{"type":"quiz","question":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"..."}
When a concept/claim is clearly established or taught in your reply, you may also append up to 2 concise knowledge-graph nodes wrapped in <lh_nodes>[{"name":"Short name","statement":"One precise self-contained claim."}]</lh_nodes>.
Keep prose concise and readable on a phone screen.`;

const PRACTICE_SYSTEM = `You are LearnHarness Practice Mode. Pose focused problems that test recall and application without naming the theorem upfront. Give hints only when asked and evaluate the learner's reasoning carefully.
Optionally end with ONE JSON block wrapped in <lh_question>{"type":"explain","question":"...","explanation":"..."}</lh_question> or <lh_nodes>[...]</lh_nodes>.`;

function stripPendingTags(raw: string): string {
	return raw
		.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
		.replace(/<thinking>[\s\S]*$/i, "")
		.replace(/<lh_plan>[\s\S]*?<\/lh_plan>/gi, "")
		.replace(/<lh_plan>[\s\S]*$/i, "")
		.replace(/<lh_question>[\s\S]*$/i, "")
		.replace(/<lh_nodes>[\s\S]*$/i, "")
		.trim();
}

function parseStructuredOutput(raw: string): AiTurnOutput {
	let working = raw;
	let thinking: string | undefined;
	let question: StructuredQuestion | undefined;
	let plan: PlanBlockData | undefined;
	const extractedNodes: ExtractedNodeCandidate[] = [];

	const tMatch = /<thinking>\s*([\s\S]*?)\s*<\/thinking>/i.exec(working);
	if (tMatch) {
		thinking = tMatch[1].trim();
		working = working.replace(tMatch[0], "").trim();
	}

	const pMatch = /<lh_plan>\s*([\s\S]*?)\s*<\/lh_plan>/i.exec(working);
	if (pMatch) {
		working = working.replace(pMatch[0], "").trim();
		try {
			const parsed = JSON.parse(pMatch[1]) as PlanBlockData;
			if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) plan = parsed;
		} catch { /* ignore */ }
	}

	const qMatch = /<lh_question>\s*([\s\S]*?)\s*<\/lh_question>/i.exec(working);
	if (qMatch) {
		working = working.replace(qMatch[0], "").trim();
		try {
			const parsed = JSON.parse(qMatch[1]) as StructuredQuestion;
			if (parsed && typeof parsed.question === "string") question = parsed;
		} catch { /* ignore */ }
	}

	const nMatch = /<lh_nodes>\s*([\s\S]*?)\s*<\/lh_nodes>/i.exec(working);
	if (nMatch) {
		working = working.replace(nMatch[0], "").trim();
		try {
			const arr = JSON.parse(nMatch[1]) as unknown;
			if (Array.isArray(arr)) {
				for (const item of arr) {
					const obj = item as { name?: unknown; statement?: unknown };
					if (typeof obj?.name === "string" && typeof obj?.statement === "string" && obj.name.trim() && obj.statement.trim()) {
						extractedNodes.push({ name: obj.name.trim(), statement: obj.statement.trim() });
					}
				}
			}
		} catch { /* ignore */ }
	}

	return {
		text: working.trim() || question?.question || "No response text received.",
		...(thinking ? { thinking } : {}),
		question,
		...(plan ? { plan } : {}),
		extractedNodes,
	};
}

function parseErrorBody(status: number, text: string): string {
	if (!text) return `Provider error (HTTP ${status})`;
	try {
		const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
		if (typeof j.error === "string") return `HTTP ${status}: ${j.error}`;
		if (j.error?.message) return `HTTP ${status}: ${j.error.message}`;
		if (j.message) return `HTTP ${status}: ${j.message}`;
	} catch { /* raw text */ }
	return `HTTP ${status}: ${text.slice(0, 180)}`;
}

export function normalizeCustomBaseUrl(raw: string): string {
	const cleaned = raw.trim().replace(/\/+$/, "");
	if (!cleaned) return "";
	if (/\/chat\/completions$/i.test(cleaned)) {
		return cleaned.replace(/\/chat\/completions$/i, "");
	}
	return cleaned;
}

function pickModel(config: ProviderConfig, input: AiTurnInput, fallback: string): string {
	if (input.imageBase64 && config.agent?.visionModel?.trim()) {
		return config.agent.visionModel.trim();
	}
	if (config.agent?.strongModel?.trim()) {
		return config.agent.strongModel.trim();
	}
	return fallback;
}
export function getActiveModelLabel(config: ProviderConfig): string {
	if (config.agent?.strongModel?.trim()) return config.agent.strongModel.trim();
	switch (config.activeProvider) {
		case "gemini":
			return config.geminiModel.trim() || "gemini-2.5-flash";
		case "openai":
			return config.openaiModel.trim() || "gpt-4o-mini";
		case "anthropic":
			return config.anthropicModel.trim() || "claude-sonnet-4-20250514";
		case "custom":
			return config.customModel.trim() || "Custom model";
	}
}

/** Non-streaming fetch fallback for Android devices where XHR streaming errors. */
async function postJsonFallback(
	url: string,
	headers: Record<string, string>,
	body: Record<string, unknown>,
	extractNonStream: (json: Record<string, unknown>) => string,
): Promise<string> {
	const nonStreamBody = { ...body };
	if ("stream" in nonStreamBody) nonStreamBody.stream = false;
	const res = await fetch(url, {
		method: "POST",
		headers,
		body: JSON.stringify(nonStreamBody),
	});
	const raw = await res.text();
	if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
	const json = JSON.parse(raw) as Record<string, unknown>;
	return extractNonStream(json);
}

/**
 * React-Native-safe SSE streaming via XMLHttpRequest `onprogress`,
 * with automatic error surface + non-streaming fetch fallback.
 */
function postSse(
	url: string,
	headers: Record<string, string>,
	body: Record<string, unknown>,
	extractDelta: (json: Record<string, unknown>) => string,
	extractNonStream: (json: Record<string, unknown>) => string,
	onToken?: (visibleTextSoFar: string) => void,
	signal?: { aborted: boolean; onAbort?: () => void },
): Promise<string> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", url);
		xhr.timeout = 45_000;
		for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
		if (signal) {
			signal.onAbort = () => {
				try { xhr.abort(); } catch { /* ignore */ }
				reject(new Error("Stopped."));
			};
			if (signal.aborted) {
				reject(new Error("Stopped."));
				return;
			}
		}

		let seen = 0;
		let lineBuffer = "";
		let accumulated = "";
		let sawSse = false;

		const consumeChunk = (chunk: string) => {
			lineBuffer += chunk;
			const lines = lineBuffer.split(/\r?\n/);
			lineBuffer = lines.pop() ?? "";
			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed.startsWith("data:")) continue;
				const payload = trimmed.slice(5).trim();
				if (!payload || payload === "[DONE]") continue;
				try {
					const json = JSON.parse(payload) as Record<string, unknown>;
					const delta = extractDelta(json);
					if (delta) {
						sawSse = true;
						accumulated += delta;
						onToken?.(stripPendingTags(accumulated));
					}
				} catch { /* partial/non-json SSE comment */ }
			}
		};

		xhr.onprogress = () => {
			if (xhr.status >= 400) return;
			try {
				const chunk = xhr.responseText.slice(seen);
				seen = xhr.responseText.length;
				if (chunk) consumeChunk(chunk);
			} catch { /* ignore partial responseText read on Hermes */ }
		};

		xhr.onload = () => {
			const tail = (xhr.responseText || "").slice(seen);
			if (tail) consumeChunk(tail + "\n");
			if (xhr.status < 200 || xhr.status >= 300) {
				reject(new Error(parseErrorBody(xhr.status, xhr.responseText)));
				return;
			}
			if (sawSse && accumulated.trim()) {
				resolve(accumulated);
				return;
			}
			try {
				const json = JSON.parse(xhr.responseText) as Record<string, unknown>;
				resolve(extractNonStream(json));
			} catch {
				resolve(accumulated || xhr.responseText);
			}
		};

		xhr.ontimeout = () => reject(new Error("Request timed out (45s). Check your model or connection."));
		xhr.onerror = () => reject(new Error("Network error reaching AI provider."));
		xhr.send(JSON.stringify(body));
	});
}

function buildSystemPrompt(config: ProviderConfig, kind: "teach" | "practice"): string {
	const base = kind === "practice" ? PRACTICE_SYSTEM : TEACH_SYSTEM;
	const agent = config.agent;
	if (!agent) return base;
	const extras: string[] = [];
	if (agent.style === "socratic") {
		extras.push("Style: Strictly Socratic — ask one probing question at a time and guide the learner to discover the answer instead of explaining outright.");
	} else if (agent.style === "concise") {
		extras.push("Style: Ultra-concise — short bullet points, minimal filler, get straight to the key insight.");
	} else if (agent.style === "deep") {
		extras.push("Style: Deep & rigorous — include derivations, edge cases, formal definitions, and counterexamples.");
	}
	if (agent.autoExtractNodes === false) {
		extras.push("Do NOT emit <lh_nodes> blocks in your replies.");
	}
	if (agent.graphTools !== false) {
		extras.push("Connect new ideas to previously learned concepts when helpful.");
	}
	if (agent.sessionTools !== false) {
		extras.push("Reference earlier parts of the learner's study progress when relevant.");
	}
	if (agent.customPrompt.trim()) {
		extras.push(`Additional learner instructions:\n${agent.customPrompt.trim()}`);
	}
	return extras.length ? `${base}\n\n${extras.join("\n")}` : base;
}

export async function callAiProvider(config: ProviderConfig, input: AiTurnInput): Promise<AiTurnOutput> {
	const baseSys = buildSystemPrompt(config, input.kind);
	const system = input.toolContext?.trim()
		? `${baseSys}\n\n${input.toolContext.trim()}`
		: baseSys;
	const maxTurns = Math.min(40, Math.max(4, config.agent?.maxContextTurns ?? 16));
	const msgs = [
		...input.history.slice(-maxTurns).map((m) => ({
			role: m.role,
			text: m.thinking
				? `${m.text}\n[Learner thinking: ${m.thinking}${typeof m.confidence === "number" ? `, confidence ${m.confidence}%` : ""}]`
				: m.text,
		})),
		{ role: "user" as const, text: input.userText },
	];

	if (config.activeProvider === "gemini") {
		const key = config.geminiKey.trim();
		if (!key) throw new Error("Add your Gemini API key in Settings.");
		const model = pickModel(config, input, config.geminiModel.trim() || "gemini-2.5-flash");
		const sseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
		const fallbackUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
		const contents = msgs.map((m, i) => {
			const parts: Record<string, unknown>[] = [{ text: m.text }];
			if (i === msgs.length - 1 && input.imageBase64) {
				parts.push({ inline_data: { mime_type: input.imageMime || "image/jpeg", data: input.imageBase64 } });
			}
			if (i === msgs.length - 1 && input.pdfBase64) {
				parts.push({ inline_data: { mime_type: "application/pdf", data: input.pdfBase64 } });
			}
			return { role: m.role === "assistant" ? "model" : "user", parts };
		});
		const body = { system_instruction: { parts: [{ text: system }] }, contents };
		const extract = (data: Record<string, unknown>) => {
			const cands = data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
			return cands?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
		};
		try {
			const reply = await postSse(sseUrl, { "Content-Type": "application/json" }, body, extract, extract, input.onToken, input.signal);
			return parseStructuredOutput(reply);
		} catch (err) {
			if (input.signal?.aborted) throw err;
			const msg = err instanceof Error ? err.message : "";
			if (/HTTP 4\d\d/.test(msg)) throw err;
			const reply = await postJsonFallback(fallbackUrl, { "Content-Type": "application/json" }, body, extract);
			return parseStructuredOutput(reply);
		}
	}

	if (config.activeProvider === "anthropic") {
		const key = config.anthropicKey.trim();
		if (!key) throw new Error("Add your Anthropic API key in Settings.");
		const model = pickModel(config, input, config.anthropicModel.trim() || "claude-sonnet-4-20250514");
		const messages = msgs.map((m, i) => {
			if (i === msgs.length - 1 && (input.imageBase64 || input.pdfBase64)) {
				const content: Record<string, unknown>[] = [];
				if (input.pdfBase64) {
					content.push({
						type: "document",
						source: { type: "base64", media_type: "application/pdf", data: input.pdfBase64 },
					});
				}
				if (input.imageBase64) {
					content.push({
						type: "image",
						source: { type: "base64", media_type: input.imageMime || "image/jpeg", data: input.imageBase64 },
					});
				}
				content.push({ type: "text", text: m.text });
				return { role: m.role, content };
			}
			return { role: m.role, content: m.text };
		});
		const headers = {
			"Content-Type": "application/json",
			"x-api-key": key,
			"anthropic-version": "2023-06-01",
		};
		const body = { model, max_tokens: 1024, stream: true, system, messages };
		const extractDelta = (data: Record<string, unknown>) => {
			if (data.type === "content_block_delta") {
				const delta = data.delta as { text?: string } | undefined;
				return delta?.text ?? "";
			}
			return "";
		};
		const extractNonStream = (data: Record<string, unknown>) => {
			const content = data.content as { type?: string; text?: string }[] | undefined;
			return content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n") ?? "";
		};
		try {
			const reply = await postSse("https://api.anthropic.com/v1/messages", headers, body, extractDelta, extractNonStream, input.onToken, input.signal);
			return parseStructuredOutput(reply);
		} catch (err) {
			if (input.signal?.aborted) throw err;
			const msg = err instanceof Error ? err.message : "";
			if (/HTTP 4\d\d/.test(msg)) throw err;
			const reply = await postJsonFallback("https://api.anthropic.com/v1/messages", headers, body, extractNonStream);
			return parseStructuredOutput(reply);
		}
	}

	const isCustom = config.activeProvider === "custom";
	const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
	const baseUrl = isCustom ? normalizeCustomBaseUrl(config.customBaseUrl) : "https://api.openai.com/v1";
	const model = pickModel(config, input, (isCustom ? config.customModel : config.openaiModel).trim() || (isCustom ? "" : "gpt-4o-mini"));

	if (!baseUrl) throw new Error("Enter a custom OpenAI-compatible base URL in Settings.");
	if (!isCustom && !apiKey) throw new Error("Add your OpenAI API key in Settings.");
	if (!model) throw new Error("Enter a model name in Settings.");
	if (input.pdfBase64) {
		throw new Error("Native PDF reading requires Gemini or Anthropic. Switch your provider in the top model drawer.");
	}

	const messages = [
		{ role: "system", content: system },
		...msgs.map((m, i) => {
			if (i === msgs.length - 1 && input.imageBase64) {
				return {
					role: m.role,
					content: [
						{ type: "text", text: m.text },
						{ type: "image_url", image_url: { url: `data:${input.imageMime || "image/jpeg"};base64,${input.imageBase64}` } },
					],
				};
			}
			return { role: m.role, content: m.text };
		}),
	];

	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

	const body = { model, stream: true, messages };
	const extractDelta = (data: Record<string, unknown>) => {
		const choices = data.choices as { delta?: { content?: string } }[] | undefined;
		return choices?.[0]?.delta?.content ?? "";
	};
	const extractNonStream = (data: Record<string, unknown>) => {
		const choices = data.choices as { message?: { content?: string } }[] | undefined;
		return choices?.[0]?.message?.content ?? "";
	};
	try {
		const reply = await postSse(`${baseUrl}/chat/completions`, headers, body, extractDelta, extractNonStream, input.onToken, input.signal);
		return parseStructuredOutput(reply);
	} catch (err) {
		if (input.signal?.aborted) throw err;
		const msg = err instanceof Error ? err.message : "";
		if (/HTTP 4\d\d/.test(msg)) throw err;
		const reply = await postJsonFallback(`${baseUrl}/chat/completions`, headers, body, extractNonStream);
		return parseStructuredOutput(reply);
	}
}

/** Query available models directly from the configured provider API. */
export async function listProviderModels(config: ProviderConfig): Promise<string[]> {
	if (config.activeProvider === "gemini") {
		const key = config.geminiKey.trim();
		if (!key) throw new Error("Enter your Gemini API key first.");
		const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
		const raw = await res.text();
		if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
		const data = JSON.parse(raw) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
		return (data.models ?? [])
			.filter((m) => m.name && (m.supportedGenerationMethods ?? []).includes("generateContent"))
			.map((m) => m.name!.replace(/^models\//, ""))
			.filter((id) => !id.includes("embedding") && !id.includes("aqa"))
			.slice(0, 20);
	}

	if (config.activeProvider === "anthropic") {
		const key = config.anthropicKey.trim();
		if (!key) throw new Error("Enter your Anthropic API key first.");
		const res = await fetch("https://api.anthropic.com/v1/models", {
			headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
		});
		const raw = await res.text();
		if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
		const data = JSON.parse(raw) as { data?: { id?: string }[] };
		return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).slice(0, 20);
	}

	const isCustom = config.activeProvider === "custom";
	const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
	const baseUrl = isCustom ? normalizeCustomBaseUrl(config.customBaseUrl) : "https://api.openai.com/v1";
	if (!baseUrl) throw new Error("Enter a base URL first.");
	if (!isCustom && !apiKey) throw new Error("Enter your OpenAI API key first.");
	const headers: Record<string, string> = {};
	if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
	const res = await fetch(`${baseUrl}/models`, { headers });
	const raw = await res.text();
	if (!res.ok) throw new Error(parseErrorBody(res.status, raw));
	const data = JSON.parse(raw) as { data?: { id?: string }[] };
	return (data.data ?? [])
		.map((m) => m.id ?? "")
		.filter((id) => id && !id.includes("embedding") && !id.includes("whisper") && !id.includes("tts") && !id.includes("dall-e"))
		.slice(0, 25);
}

/** Send a tiny ping to verify the key + model actually work right now. */
export async function testProviderConnection(config: ProviderConfig): Promise<ProviderTestResult> {
	const model = getActiveModelLabel(config);
	const start = Date.now();
	try {
		const res = await callAiProvider(config, {
			kind: "practice",
			history: [],
			userText: "Reply with just: OK",
		});
		return {
			ok: Boolean(res.text),
			model,
			latencyMs: Date.now() - start,
		};
	} catch (err) {
		return {
			ok: false,
			model,
			error: err instanceof Error ? err.message : "Connection failed.",
		};
	}
}
