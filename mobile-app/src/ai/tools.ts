import { getDb, listGraphChains, listGraphNodes } from "../db/store";
import type { ProviderConfig } from "../types";

export interface ToolTrace {
	usedGraph: number;
	usedSessions: number;
	usedWeb: number;
}

const STOPWORDS = new Set([
	"the", "and", "for", "with", "that", "this", "from", "what", "when", "where", "how", "why",
	"can", "you", "about", "into", "your", "have", "does", "make", "give", "show", "tell", "help",
	"me", "is", "are", "was", "were", "will", "would", "could", "should", "explain", "please",
]);

function keywordsFrom(text: string): string[] {
	return [...new Set(
		text
			.toLowerCase()
			.replace(/[^a-z0-9\s]/g, " ")
			.split(/\s+/)
			.filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
	)].slice(0, 6);
}

/** Search local Knowledge Graph nodes & linked chains matching the user's message. */
async function queryLocalGraph(userText: string): Promise<{ text: string; count: number }> {
	const kws = keywordsFrom(userText);
	if (kws.length === 0) return { text: "", count: 0 };

	const [nodes, chains] = await Promise.all([listGraphNodes(), listGraphChains()]);
	const hits = nodes
		.filter((n) => {
			const hay = `${n.name} ${n.statement}`.toLowerCase();
			return kws.some((k) => hay.includes(k));
		})
		.slice(0, 6);

	if (hits.length === 0) return { text: "", count: 0 };

	const hitIds = new Set(hits.map((n) => n.id));
	const nameMap = new Map(nodes.map((n) => [n.id, n.name]));
	const lines = hits.map((n) => `- ${n.name}: ${n.statement}`);
	const relChains = chains
		.filter((c) => hitIds.has(c.conclusion) || c.premises.some((p) => hitIds.has(p)))
		.slice(0, 4);
	for (const ch of relChains) {
		const lhs = ch.premises.map((p) => nameMap.get(p) ?? p).join(" + ");
		const rhs = nameMap.get(ch.conclusion) ?? ch.conclusion;
		lines.push(`- Chain: ${lhs} -> ${rhs}`);
	}

	return {
		text: `[Local Knowledge Graph matches]\n${lines.join("\n")}`,
		count: hits.length,
	};
}

/** Search past local SQLite sessions & messages (excluding the current active chat). */
async function searchLocalSessions(
	userText: string,
	excludeChatId?: string,
): Promise<{ text: string; count: number }> {
	const kws = keywordsFrom(userText);
	if (kws.length === 0) return { text: "", count: 0 };

	const db = await getDb();
	const rows = await db.getAllAsync<{ title: string; text: string; chat_id: string }>(
		`SELECT c.title, m.text, m.chat_id
		 FROM messages m
		 JOIN chats c ON c.id = m.chat_id
		 WHERE m.role IN ('user', 'assistant')
		 ORDER BY m.created_at DESC
		 LIMIT 120`,
	);

	const hits: string[] = [];
	for (const r of rows) {
		if (excludeChatId && r.chat_id === excludeChatId) continue;
		const hay = `${r.title} ${r.text}`.toLowerCase();
		if (kws.some((k) => hay.includes(k))) {
			hits.push(`- (${r.title}) ${r.text.replace(/\s+/g, " ").slice(0, 160)}`);
			if (hits.length >= 4) break;
		}
	}

	if (hits.length === 0) return { text: "", count: 0 };
	return {
		text: `[Relevant snippets from earlier sessions]\n${hits.join("\n")}`,
		count: hits.length,
	};
}

function shouldRunWebSearch(userText: string): boolean {
	return /\b(search|look up|latest|current|news|today|2025|2026|2027|recent|price|who is|verify|source)\b/i.test(userText);
}

/** Live web search via Tavily Search API (matches desktop research capability). */
async function runTavilySearch(query: string, apiKey: string): Promise<{ text: string; count: number }> {
	try {
		const res = await fetch("https://api.tavily.com/search", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				api_key: apiKey.trim(),
				query: query.slice(0, 260),
				search_depth: "basic",
				max_results: 4,
			}),
		});
		if (!res.ok) return { text: "", count: 0 };
		const data = (await res.json()) as {
			results?: { title?: string; url?: string; content?: string }[];
		};
		const results = (data.results ?? []).slice(0, 4);
		if (results.length === 0) return { text: "", count: 0 };
		const lines = results.map(
			(r) => `- ${r.title ?? "Result"} (${r.url ?? ""}): ${(r.content ?? "").replace(/\s+/g, " ").slice(0, 200)}`,
		);
		return {
			text: `[Live Web Search Results]\n${lines.join("\n")}`,
			count: results.length,
		};
	} catch {
		return { text: "", count: 0 };
	}
}

/**
 * Run enabled mobile agent tools (Graph Query, Session Search, Web Search)
 * and return grounded context + usage counts to inject into the tutor turn.
 */
export async function buildToolContext(
	config: ProviderConfig,
	userText: string,
	activeChatId?: string,
): Promise<{ context: string; trace: ToolTrace }> {
	const agent = config.agent;
	const parts: string[] = [];
	const trace: ToolTrace = { usedGraph: 0, usedSessions: 0, usedWeb: 0 };

	const tasks: Promise<void>[] = [];

	if (agent?.graphTools !== false) {
		tasks.push(
			queryLocalGraph(userText).then((r) => {
				if (r.text) {
					parts.push(r.text);
					trace.usedGraph = r.count;
				}
			}),
		);
	}

	if (agent?.sessionTools !== false) {
		tasks.push(
			searchLocalSessions(userText, activeChatId).then((r) => {
				if (r.text) {
					parts.push(r.text);
					trace.usedSessions = r.count;
				}
			}),
		);
	}

	if (agent?.toolResearch !== false && config.tavilyKey?.trim() && shouldRunWebSearch(userText)) {
		tasks.push(
			runTavilySearch(userText, config.tavilyKey).then((r) => {
				if (r.text) {
					parts.push(r.text);
					trace.usedWeb = r.count;
				}
			}),
		);
	}

	await Promise.all(tasks);
	return { context: parts.join("\n\n"), trace };
}
