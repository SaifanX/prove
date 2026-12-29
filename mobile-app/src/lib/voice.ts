import type { ProviderConfig, SttProvider } from "../types";

export interface TranscriptionResult {
	ok: boolean;
	text?: string;
	provider?: SttProvider;
	error?: string;
}

/**
 * Transcribe a recorded audio file URI using the configured STT provider:
 * - Groq Whisper (`whisper-large-v3-turbo`) — fastest & free tier
 * - OpenAI Whisper (`whisper-1`) — reuses OpenAI API key
 * - Deepgram (`nova-2`) — low latency & smart formatting
 */
export async function transcribeAudioFile(
	uri: string,
	config: ProviderConfig,
): Promise<TranscriptionResult> {
	const preferred: SttProvider = config.sttProvider ?? "groq";

	const order: SttProvider[] = [
		preferred,
		...(["groq", "openai", "deepgram"] as const).filter((p) => p !== preferred),
	];

	// Pick the first provider that actually has a key configured
	const chosen = order.find((p) => {
		if (p === "groq") return Boolean(config.groqKey?.trim());
		if (p === "openai") return Boolean(config.openaiKey?.trim());
		return Boolean(config.deepgramKey?.trim());
	});

	if (!chosen) {
		return {
			ok: false,
			error: "Add a Groq, OpenAI, or Deepgram API key in Settings → Voice & Search to transcribe.",
		};
	}

	try {
		if (chosen === "deepgram") {
			const key = config.deepgramKey!.trim();
			const audioBlob = await (await fetch(uri)).blob();
			const res = await fetch("https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true", {
				method: "POST",
				headers: {
					Authorization: `Token ${key}`,
					"Content-Type": audioBlob.type || "audio/m4a",
				},
				body: audioBlob,
			});
			const data = (await res.json().catch(() => ({}))) as {
				results?: { channels?: { alternatives?: { transcript?: string }[] }[] };
				err_msg?: string;
			};
			if (!res.ok) {
				return { ok: false, error: data.err_msg || `Deepgram error (${res.status})` };
			}
			const text = data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "";
			return text ? { ok: true, text, provider: "deepgram" } : { ok: false, error: "No speech detected." };
		}

		// Groq Whisper or OpenAI Whisper (both use OpenAI-compatible multipart form upload)
		const isGroq = chosen === "groq";
		const apiKey = (isGroq ? config.groqKey : config.openaiKey)!.trim();
		const url = isGroq
			? "https://api.groq.com/openai/v1/audio/transcriptions"
			: "https://api.openai.com/v1/audio/transcriptions";
		const model = isGroq ? "whisper-large-v3-turbo" : "whisper-1";

		const form = new FormData();
		form.append("file", {
			uri,
			name: "dictation.m4a",
			type: "audio/m4a",
		} as unknown as Blob);
		form.append("model", model);

		const res = await fetch(url, {
			method: "POST",
			headers: { Authorization: `Bearer ${apiKey}` },
			body: form,
		});
		const data = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
		if (!res.ok) {
			return {
				ok: false,
				error: data.error?.message || `${isGroq ? "Groq" : "OpenAI"} Whisper error (${res.status})`,
			};
		}
		const text = data.text?.trim() ?? "";
		return text ? { ok: true, text, provider: chosen } : { ok: false, error: "No speech detected." };
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message : "Could not transcribe audio.",
		};
	}
}
