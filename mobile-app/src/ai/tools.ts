import {
	getAnalyticsRawData,
	getCalibrationStats,
	getDb,
	getMeta,
	getStudyActivityDates,
	listChats,
	listFlashcards,
	listGraphChains,
	listGraphNodes,
	listSideThreads,
} from "../db/store";
import { computeLearningAnalytics } from "../lib/learning-analytics";
import { getLiveSessionSnapshot } from "../lib/session-tracker";
import { isShieldCurrentlyLocked, loadFocusShieldConfig } from "../native/focusShield";
import type { ProviderConfig } from "../types";
import { resolveMobileSlashDirective } from "./skills";

export interface ToolTrace {
	usedGraph: number;
	usedSessions: number;
	usedWeb: number;
	usedSideChats: number;
	usedInternal: boolean;
	activeSkill?: string;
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

function buildRuntimeClockContext(): string {
	const now = new Date();
	const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";
	const dateLine = new Intl.DateTimeFormat("en-US", {
		weekday: "long",
		year: "numeric",
		month: "long",
		day: "numeric",
	}).format(now);
	const timeLine = new Intl.DateTimeFormat("en-US", {
		hour: "numeric",
		minute: "2-digit",
		hour12: true,
	}).format(now);
	const isoDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	return `[Internal Clock]\nCurrent local date & time: ${dateLine} at ${timeLine} (${tz})\nISO local date: ${isoDate} | UTC: ${now.toISOString()}`;
}

function localDayKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function buildStudyProfileContext(): Promise<string> {
	try {
		const [cards, nodes, chats, cal, activityDates, restRaw] = await Promise.all([
			listFlashcards(),
			listGraphNodes(),
			listChats(),
			getCalibrationStats(),
			getStudyActivityDates(),
			getMeta("rest_days"),
		]);
		const nowMs = Date.now();
		const dueCards = cards.filter((c) => Date.parse(c.dueAt) <= nowMs);
		const weakCards = [...cards]
			.filter((c) => c.lapses > 0 || c.ease < 2.2)
			.sort((a, b) => b.lapses - a.lapses || a.ease - b.ease)
			.slice(0, 3);
		const recentSessions = chats
			.slice(0, 5)
			.map((c) => `${c.title} (${c.kind})`)
			.join(", ");

		const todayKey = localDayKey(new Date());
		let todayActions = 0;
		const activeDaySet = new Set<string>();
		for (const iso of activityDates) {
			const d = new Date(iso);
			if (Number.isNaN(d.getTime())) continue;
			const k = localDayKey(d);
			activeDaySet.add(k);
			if (k === todayKey) todayActions += 1;
		}
		let restDays: string[] = [];
		try {
			const parsed = JSON.parse(restRaw ?? "[]") as unknown;
			if (Array.isArray(parsed)) restDays = parsed.filter((x): x is string => typeof x === "string");
		} catch { /* ignore */ }
		const restSet = new Set(restDays);

		let streak = 0;
		for (let i = 0; i < 90; i++) {
			const d = new Date();
			d.setDate(d.getDate() - i);
			const k = localDayKey(d);
			if (i === 0 && !activeDaySet.has(k) && !restSet.has(k)) continue;
			if (activeDaySet.has(k) || restSet.has(k)) streak += 1;
			else break;
		}

		const lines: string[] = [
			`Study streak: ${streak} day${streak === 1 ? "" : "s"} · Today's study actions: ${todayActions}`,
			`Knowledge graph: ${nodes.length} saved concepts · Flashcards: ${cards.length} total, ${dueCards.length} due now`,
		];
		if (recentSessions) {
			lines.push(`Recent sessions: ${recentSessions}`);
		}
		if (dueCards.length > 0) {
			lines.push(
				`Due flashcards preview: ${dueCards.slice(0, 4).map((c) => `[${c.deck}] "${c.front.slice(0, 56)}"`).join("; ")}`,
			);
		}
		if (cal.total > 0) {
			const acc = Math.round((cal.correct / cal.total) * 100);
			const hi = cal.highConfTotal > 0 ? Math.round((cal.highConfCorrect / cal.highConfTotal) * 100) : null;
			lines.push(
				`Quiz calibration: ${cal.correct}/${cal.total} (${acc}%)${hi !== null ? ` · high-confidence (>=75%) accuracy: ${hi}%` : ""}`,
			);
		}
		if (weakCards.length > 0) {
			lines.push(`Cards needing reinforcement: ${weakCards.map((c) => `"${c.front.slice(0, 48)}" (${c.lapses} lapses)`).join("; ")}`);
		}
		return `[Internal Learner Telemetry]\n${lines.join("\n")}`;
	} catch {
		return "";
	}
}

function shouldRunWebSearch(userText: string): boolean {
	return /\b(search|look up|latest|current|news|today|2025|2026|2027|recent|price|who is|verify|source|weather|release|version|docs|schedule|deadline|http:\/\/|https:\/\/)\b/i.test(userText);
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

/** Format recent side-question threads in the active session so the main AI knows what the learner clarified on the side. */
async function buildSideChatContext(chatId?: string): Promise<{ text: string; count: number }> {
	if (!chatId || chatId === "__draft__") return { text: "", count: 0 };
	try {
		const threads = await listSideThreads(chatId);
		const nonEmpty = threads.filter((t) => t.messages.length > 0);
		if (nonEmpty.length === 0) return { text: "", count: 0 };
		const recent = [...nonEmpty]
			.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
			.slice(0, 4);
		const blocks = recent.map((t) => {
			const turns = t.messages
				.slice(-4)
				.map((m) => `${m.role === "user" ? "Learner" : "Side tutor"}: ${m.text.replace(/\s+/g, " ").slice(0, 220)}`)
				.join(" | ");
			const excerpt = t.anchorExcerpt ? `Re: "${t.anchorExcerpt.slice(0, 70)}" -> ` : "";
			return `- ${excerpt}${turns}`;
		});
		return {
			text: `[Recent Side-Chat Questions in This Lesson — incorporate seamlessly if relevant]\n${blocks.join("\n")}`,
			count: nonEmpty.length,
		};
	} catch {
		return { text: "", count: 0 };
	}
}

async function buildLiveStudyGuardContext(): Promise<string> {
	try {
		const [rawAnalytics, shieldCfg, timerRaw] = await Promise.all([
			getAnalyticsRawData(),
			loadFocusShieldConfig(),
			getMeta("focus_timer_state"),
		]);
		const analytics = computeLearningAnalytics(rawAnalytics);
		const snap = getLiveSessionSnapshot();
		const sessionMins = Math.floor(snap.elapsedSec / 60);
		const shieldLocked = isShieldCurrentlyLocked(shieldCfg);
		let timerNote = "Focus timer: idle";
		if (timerRaw) {
			try {
				const t = JSON.parse(timerRaw) as { endAtMs?: number | null; preset?: string };
				if (typeof t.endAtMs === "number" && t.endAtMs > Date.now()) {
					const leftMin = Math.max(1, Math.ceil((t.endAtMs - Date.now()) / 60_000));
					timerNote = `Focus timer: active (${t.preset ?? "focus"}, ${leftMin}m remaining)`;
				}
			} catch { /* ignore */ }
		}

		const lines = [
			`Today's total study time: ${analytics.todayMinutes}m · Last 7d: ${analytics.weekMinutes}m${analytics.bestWindowLabel ? ` · Peak window: ${analytics.bestWindowLabel}` : ""}`,
			`Current lesson session: ${sessionMins}m ${snap.elapsedSec % 60}s active · App leaves this session: ${snap.appLeaveCount}${snap.awaySecTotal > 0 ? ` (${snap.awaySecTotal}s away)` : ""}`,
			`${timerNote} · Focus Shield: ${shieldLocked ? "ARMED (distractions locked)" : "OFF"} · Blocked intercepts today: ${analytics.focusResilience.interceptsToday}`,
			`Calibration verdict: ${analytics.calibration.verdict}${analytics.calibration.overconfidentMisses > 0 ? ` (${analytics.calibration.overconfidentMisses} high-confidence misses)` : ""}`,
		];
		if (snap.interceptsThisSession > 0 && snap.lastInterceptApp) {
			lines.push(`Recent distraction blocked mid-session: ${snap.lastInterceptApp} (${snap.interceptsThisSession}x)`);
		}
		return `[Live Study & Focus Telemetry]\n${lines.join("\n")}`;
	} catch {
		return "";
	}
}

/**
 * Run enabled mobile agent tools (Graph Query, Session Search, Side-Chat Context, Web Search)
 * and return grounded context + usage counts to inject into the tutor turn.
 */
export async function buildToolContext(
	config: ProviderConfig,
	userText: string,
	activeChatId?: string,
): Promise<{ context: string; trace: ToolTrace }> {
	const agent = config.agent;
	const parts: string[] = [buildRuntimeClockContext()];
	const slashMatch = resolveMobileSlashDirective(userText);
	if (slashMatch) {
		parts.push(slashMatch.contextBlock);
	}
	const trace: ToolTrace = {
		usedGraph: 0,
		usedSessions: 0,
		usedWeb: 0,
		usedSideChats: 0,
		usedInternal: true,
		...(slashMatch ? { activeSkill: slashMatch.skill?.name ?? slashMatch.command.title } : {}),
	};

	const tasks: Promise<void>[] = [
		buildStudyProfileContext().then((r) => {
			if (r) parts.push(r);
		}),
		buildLiveStudyGuardContext().then((r) => {
			if (r) parts.push(r);
		}),
		buildSideChatContext(activeChatId).then((r) => {
			if (r.text) {
				parts.push(r.text);
				trace.usedSideChats = r.count;
			}
		}),
	];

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
