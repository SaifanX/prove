import type { ProviderConfig, StructuredQuestion, SyncMessage } from "../types";

export interface AiTurnInput {
	kind: "teach" | "practice";
	history: SyncMessage[];
	userText: string;
	imageBase64?: string;
	imageMime?: string;
	onToken?: (visibleTextSoFar: string) => void;
	signal?: { aborted: boolean; onAbort?: () => void };
}

export interface ExtractedNodeCandidate {
	name: string;
	statement: string;
}

export interface AiTurnOutput {
	text: string;
	question?: StructuredQuestion;
	extractedNodes: ExtractedNodeCandidate[];
}

const TEACH_SYSTEM = `You are LearnHarness, an adaptive tutor using Measure -> Plan -> Teach:
1. First probe what the learner already knows before explaining.
2. Build one clear reasoning step at a time. Ask for their thinking rather than giving away answers prematurely.
When posing a check or probe question, append ONE JSON block wrapped in <lh_question>{...}</lh_question>:
{"type":"quiz","question":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"..."}
When a concept/claim is clearly established or taught in your reply, you may also append up to 2 concise knowledge-graph nodes wrapped in <lh_nodes>[{"name":"Short name","statement":"One precise self-contained claim."}]</lh_nodes>.
Keep prose concise and readable on a phone screen.`;

const PRACTICE_SYSTEM = `You are LearnHarness Practice Mode. Pose focused problems that test recall and application without naming the theorem upfront. Give hints only when asked and evaluate the learner's reasoning carefully.
Optionally end with ONE JSON block wrapped in <lh_question>{"type":"explain","question":"...","explanation":"..."}</lh_question> or <lh_nodes>[...]</lh_nodes>.`;

function stripPendingTags(raw: string): string {
	return raw
		.replace(/<lh_question>[\s\S]*$/i, "")
		.replace(/<lh_nodes>[\s\S]*$/i, "")
		.trim();
}

function parseStructuredOutput(raw: string): AiTurnOutput {
	let working = raw;
	let question: StructuredQuestion | undefined;
	const extractedNodes: ExtractedNodeCandidate[] = [];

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
		question,
		extractedNodes,
	};
}

/**
 * React-Native-safe SSE streaming via XMLHttpRequest `onprogress`.
 * Returns the full accumulated text if SSE deltas arrived, otherwise parses JSON response.
 */
function postSse(
	url: string,
	headers: Record<string, string>,
	body: unknown,
	extractDelta: (json: Record<string, unknown>) => string,
	extractNonStream: (json: Record<string, unknown>) => string,
	onToken?: (visibleTextSoFar: string) => void,
	signal?: { aborted: boolean; onAbort?: () => void },
): Promise<string> {
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", url);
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
			const chunk = xhr.responseText.slice(seen);
			seen = xhr.responseText.length;
			if (chunk) consumeChunk(chunk);
		};

		xhr.onload = () => {
			const tail = xhr.responseText.slice(seen);
			if (tail) consumeChunk(tail + "\n");
			if (xhr.status < 200 || xhr.status >= 300) {
				try {
					const errJson = JSON.parse(xhr.responseText) as { error?: { message?: string } };
					reject(new Error(errJson.error?.message ?? `Provider error (${xhr.status})`));
				} catch {
					reject(new Error(`Provider error (${xhr.status})`));
				}
				return;
			}
			if (sawSse) {
				resolve(accumulated);
				return;
			}
			try {
				const json = JSON.parse(xhr.responseText) as Record<string, unknown>;
				resolve(extractNonStream(json));
			} catch {
				resolve(xhr.responseText);
			}
		};

		xhr.onerror = () => reject(new Error("Network error reaching AI provider."));
		xhr.send(JSON.stringify(body));
	});
}

export async function callAiProvider(config: ProviderConfig, input: AiTurnInput): Promise<AiTurnOutput> {
	const system = input.kind === "practice" ? PRACTICE_SYSTEM : TEACH_SYSTEM;
	const msgs = [
		...input.history.slice(-16).map((m) => ({
			role: m.role,
			text: m.thinking ? `${m.text}\n[Learner thinking: ${m.thinking}${typeof m.confidence === "number" ? `, confidence ${m.confidence}%` : ""}]` : m.text,
		})),
		{ role: "user" as const, text: input.userText },
	];

	if (config.activeProvider === "gemini") {
		if (!config.geminiKey.trim()) throw new Error("Add your Gemini API key in Settings.");
		const model = config.geminiModel.trim() || "gemini-2.5-flash";
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.geminiKey.trim())}`;
		const contents = msgs.map((m, i) => {
			const parts: Record<string, unknown>[] = [{ text: m.text }];
			if (i === msgs.length - 1 && input.imageBase64) {
				parts.push({ inline_data: { mime_type: input.imageMime || "image/jpeg", data: input.imageBase64 } });
			}
			return { role: m.role === "assistant" ? "model" : "user", parts };
		});
		const extract = (data: Record<string, unknown>) => {
			const cands = data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
			return cands?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
		};
		const reply = await postSse(
			url,
			{ "Content-Type": "application/json" },
			{ system_instruction: { parts: [{ text: system }] }, contents },
			extract,
			extract,
			input.onToken,
			input.signal,
		);
		return parseStructuredOutput(reply);
	}

	if (config.activeProvider === "anthropic") {
		if (!config.anthropicKey.trim()) throw new Error("Add your Anthropic API key in Settings.");
		const model = config.anthropicModel.trim() || "claude-3-5-sonnet-latest";
		const messages = msgs.map((m, i) => {
			if (i === msgs.length - 1 && input.imageBase64) {
				return {
					role: m.role,
					content: [
						{ type: "image", source: { type: "base64", media_type: input.imageMime || "image/jpeg", data: input.imageBase64 } },
						{ type: "text", text: m.text },
					],
				};
			}
			return { role: m.role, content: m.text };
		});
		const reply = await postSse(
			"https://api.anthropic.com/v1/messages",
			{
				"Content-Type": "application/json",
				"x-api-key": config.anthropicKey.trim(),
				"anthropic-version": "2023-06-01",
			},
			{ model, max_tokens: 1024, stream: true, system, messages },
			(data) => {
				if (data.type === "content_block_delta") {
					const delta = data.delta as { text?: string } | undefined;
					return delta?.text ?? "";
				}
				return "";
			},
			(data) => {
				const content = data.content as { type?: string; text?: string }[] | undefined;
				return content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n") ?? "";
			},
			input.onToken,
			input.signal,
		);
		return parseStructuredOutput(reply);
	}

	const isCustom = config.activeProvider === "custom";
	const apiKey = (isCustom ? config.customKey : config.openaiKey).trim();
	const baseUrl = isCustom ? config.customBaseUrl.trim().replace(/\/+$/, "") : "https://api.openai.com/v1";
	const model = (isCustom ? config.customModel : config.openaiModel).trim() || (isCustom ? "" : "gpt-4o-mini");

	if (!baseUrl) throw new Error("Enter a custom OpenAI-compatible base URL in Settings.");
	if (!isCustom && !apiKey) throw new Error("Add your OpenAI API key in Settings.");
	if (!model) throw new Error("Enter a model name in Settings.");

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

	const reply = await postSse(
		`${baseUrl}/chat/completions`,
		headers,
		{ model, stream: true, messages },
		(data) => {
			const choices = data.choices as { delta?: { content?: string } }[] | undefined;
			return choices?.[0]?.delta?.content ?? "";
		},
		(data) => {
			const choices = data.choices as { message?: { content?: string } }[] | undefined;
			return choices?.[0]?.message?.content ?? "";
		},
		input.onToken,
		input.signal,
	);
	return parseStructuredOutput(reply);
}
