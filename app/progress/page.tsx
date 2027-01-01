"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BarChart3, Calendar, Clock, Flame, Layers, Network, Pause, Play, RotateCcw, Timer } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { SidebarToggle } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import type { SyncFlashcard, SyncStudyEvent } from "@/src/core";

interface ProgressData {
	flashcards: SyncFlashcard[];
	studyEvents: SyncStudyEvent[];
	restDays: string[];
	chats: { id: string; title: string; kind?: string; updatedAt: string }[];
	nodesCount: number;
	notesCount: number;
	topicsCount: number;
}

const TIMER_KEY = "prove:desktop-focus-timer-v1";
type TimerPreset = "sprint5" | "focus25" | "break5" | "custom";

function formatCountdown(totalSec: number): string {
	const safe = Math.max(0, Math.floor(totalSec));
	const m = Math.floor(safe / 60);
	const s = safe % 60;
	return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function localDateKey(d = new Date()): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

function computeStreak(activeSet: Set<string>, restSet: Set<string>): number {
	let streak = 0;
	const cur = new Date();
	for (let i = 0; i < 365; i++) {
		const key = localDateKey(cur);
		if (activeSet.has(key)) {
			streak += 1;
		} else if (restSet.has(key)) {
			// Rest days preserve streak without incrementing
		} else if (i === 0) {
			// Today not started yet doesn't break yesterday's streak
		} else {
			break;
		}
		cur.setDate(cur.getDate() - 1);
	}
	return streak;
}

export default function ProgressPage() {
	const [data, setData] = useState<ProgressData | null>(null);
	const [loading, setLoading] = useState(true);
	const [restBusy, setRestBusy] = useState(false);

	// Wall-clock focus timer persisted across navigation via localStorage
	const [preset, setPreset] = useState<TimerPreset>("focus25");
	const [customMins, setCustomMins] = useState("45");
	const [durationMin, setDurationMin] = useState(25);
	const [remainingSec, setRemainingSec] = useState(25 * 60);
	const [endAtMs, setEndAtMs] = useState<number | null>(null);
	const [timerNotice, setTimerNotice] = useState<string | null>(null);
	const completedRef = useRef(false);

	const load = useCallback(async () => {
		try {
			const res = await fetch("/api/flashcards", { cache: "no-store" });
			if (!res.ok) return;
			const json = (await res.json()) as ProgressData;
			setData(json);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	// Restore wall-clock timer on mount
	useEffect(() => {
		try {
			const raw = window.localStorage.getItem(TIMER_KEY);
			if (!raw) return;
			const saved = JSON.parse(raw) as {
				preset?: TimerPreset;
				durationMin?: number;
				endAtMs?: number | null;
				remainingSec?: number;
			};
			if (saved.preset) setPreset(saved.preset);
			if (typeof saved.durationMin === "number") setDurationMin(saved.durationMin);
			if (saved.endAtMs && saved.endAtMs > Date.now()) {
				setEndAtMs(saved.endAtMs);
				setRemainingSec(Math.ceil((saved.endAtMs - Date.now()) / 1000));
			} else if (typeof saved.remainingSec === "number") {
				setRemainingSec(saved.remainingSec);
			}
		} catch { /* ignore */ }
	}, []);

	const persistTimer = useCallback((next: { preset: TimerPreset; durationMin: number; endAtMs: number | null; remainingSec: number }) => {
		try {
			window.localStorage.setItem(TIMER_KEY, JSON.stringify(next));
		} catch { /* ignore */ }
	}, []);

	const logFocusBlock = useCallback(async (minutes: number) => {
		await fetch("/api/flashcards", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action: "log_focus", minutes, dateKey: localDateKey() }),
		});
		setTimerNotice(`Logged ${minutes}m focus block.`);
		setTimeout(() => setTimerNotice(null), 3500);
		await load();
	}, [load]);

	useEffect(() => {
		if (!endAtMs) return;
		completedRef.current = false;
		const tick = () => {
			const left = Math.ceil((endAtMs - Date.now()) / 1000);
			if (left <= 0) {
				setEndAtMs(null);
				setRemainingSec(0);
				persistTimer({ preset, durationMin, endAtMs: null, remainingSec: durationMin * 60 });
				if (!completedRef.current) {
					completedRef.current = true;
					if (preset !== "break5") void logFocusBlock(durationMin);
					else {
						setTimerNotice("Break complete — ready for your next block.");
						setTimeout(() => setTimerNotice(null), 3500);
					}
				}
			} else {
				setRemainingSec(left);
			}
		};
		tick();
		const id = window.setInterval(tick, 500);
		return () => window.clearInterval(id);
	}, [endAtMs, preset, durationMin, persistTimer, logFocusBlock]);

	const selectPreset = (next: TimerPreset, mins?: number) => {
		const m = next === "sprint5" ? 5 : next === "focus25" ? 25 : next === "break5" ? 5 : Math.max(1, Math.min(180, mins ?? (Number(customMins) || 45)));
		setPreset(next);
		setDurationMin(m);
		setEndAtMs(null);
		setRemainingSec(m * 60);
		persistTimer({ preset: next, durationMin: m, endAtMs: null, remainingSec: m * 60 });
	};

	const toggleTimer = () => {
		if (endAtMs) {
			const left = Math.max(0, Math.ceil((endAtMs - Date.now()) / 1000));
			setEndAtMs(null);
			setRemainingSec(left);
			persistTimer({ preset, durationMin, endAtMs: null, remainingSec: left });
		} else {
			const startSec = remainingSec > 0 ? remainingSec : durationMin * 60;
			const target = Date.now() + startSec * 1000;
			setEndAtMs(target);
			setRemainingSec(startSec);
			persistTimer({ preset, durationMin, endAtMs: target, remainingSec: startSec });
		}
	};

	const resetTimer = () => {
		setEndAtMs(null);
		setRemainingSec(durationMin * 60);
		persistTimer({ preset, durationMin, endAtMs: null, remainingSec: durationMin * 60 });
	};

	const todayKey = localDateKey();
	const toggleRestDay = async () => {
		if (restBusy) return;
		setRestBusy(true);
		try {
			await fetch("/api/flashcards", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action: "toggle_rest_day", dateKey: todayKey }),
			});
			await load();
		} finally {
			setRestBusy(false);
		}
	};

	const metrics = useMemo(() => {
		if (!data) return null;
		const cards = data.flashcards;
		const events = data.studyEvents ?? [];
		const restSet = new Set(data.restDays ?? []);
		const reviewedCards = cards.filter((c) => c.reps > 0);
		const masteredCards = cards.filter((c) => c.reps >= 2 && c.intervalDays >= 3 && c.lapses <= 1);
		const retentionRate =
			reviewedCards.length > 0
				? Math.round((reviewedCards.filter((c) => c.lapses === 0).length / reviewedCards.length) * 100)
				: 0;

		const dayCounts = new Map<string, number>();
		let todayMinutes = 0;
		let weekMinutes = 0;
		const weekAgo = Date.now() - 7 * 86_400_000;
		const windows = [
			{ id: "morning", label: "Morning", range: "05–12", count: 0 },
			{ id: "afternoon", label: "Afternoon", range: "12–17", count: 0 },
			{ id: "evening", label: "Evening", range: "17–22", count: 0 },
			{ id: "night", label: "Night", range: "22–05", count: 0 },
		];

		for (const ev of events) {
			const dk = ev.dateKey || ev.createdAt.slice(0, 10);
			dayCounts.set(dk, (dayCounts.get(dk) ?? 0) + 1);
			const mins = ev.minutes ?? (ev.kind === "focus" ? 25 : ev.kind === "review" ? 1 : 0);
			if (dk === todayKey) todayMinutes += mins;
			const ts = Date.parse(ev.createdAt);
			if (!Number.isNaN(ts) && ts >= weekAgo) weekMinutes += mins;
			if (!Number.isNaN(ts)) {
				const h = new Date(ts).getHours();
				const idx = h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3;
				windows[idx]!.count += 1;
			}
		}

		// Also include chat activity in dayCounts
		for (const c of data.chats) {
			const dk = c.updatedAt.slice(0, 10);
			dayCounts.set(dk, (dayCounts.get(dk) ?? 0) + 1);
		}

		const activeSet = new Set(dayCounts.keys());
		const streak = computeStreak(activeSet, restSet);
		const reviewEvents = events.filter((e) => e.kind === "review").length;
		const focusEvents = events.filter((e) => e.kind === "focus").length;
		const teachChats = data.chats.filter((c) => c.kind !== "practice").length;
		const practiceChats = data.chats.filter((c) => c.kind === "practice").length;
		const weakConcepts = cards.filter((c) => c.lapses >= 2);
		const maxWindow = Math.max(1, ...windows.map((w) => w.count));

		// Build 12-week (84-day) heatmap columns (oldest -> newest)
		const columns: { dateKey: string; count: number; isRest: boolean }[][] = [];
		const end = new Date();
		const start = new Date(end);
		start.setDate(end.getDate() - 83);
		// Align to Monday
		const dow = (start.getDay() + 6) % 7;
		start.setDate(start.getDate() - dow);
		const cursor = new Date(start);
		while (cursor <= end || columns.length < 12) {
			const col: { dateKey: string; count: number; isRest: boolean }[] = [];
			for (let r = 0; r < 7; r++) {
				const key = localDateKey(cursor);
				col.push({ dateKey: key, count: dayCounts.get(key) ?? 0, isRest: restSet.has(key) });
				cursor.setDate(cursor.getDate() + 1);
			}
			columns.push(col);
			if (columns.length >= 13) break;
		}

		return {
			streak,
			activeDays: activeSet.size,
			reviewEvents,
			focusEvents,
			todayMinutes,
			weekMinutes,
			retentionRate,
			masteredCount: masteredCards.length,
			totalCards: cards.length,
			weakConcepts,
			teachChats,
			practiceChats,
			windows,
			maxWindow,
			columns,
			isTodayRest: restSet.has(todayKey),
		};
	}, [data, todayKey]);

	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-background">
			<header className="lh-drag flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<SidebarToggle />
					<div className="min-w-0">
						<h1 className="truncate text-base font-semibold tracking-tight text-foreground">Progress</h1>
						<p className="truncate text-[11px] text-muted-foreground">
							Focus timer, streak heatmap, and demonstrated recall mastery.
						</p>
					</div>
				</div>
				{metrics ? (
					<div className="lh-no-drag flex shrink-0 items-center gap-2">
						<Button
							size="sm"
							variant={metrics.isTodayRest ? "solid" : "outline"}
							color="secondary"
							disabled={restBusy}
							onClick={() => void toggleRestDay()}
						>
							<Calendar className="size-3.5" />
							{metrics.isTodayRest ? "Rest Day Active" : "Mark Rest Day"}
						</Button>
					</div>
				) : null}
			</header>

			<div className="flex-1 overflow-y-auto">
				<div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6">
					{loading || !metrics || !data ? (
						<div className="h-44 animate-pulse rounded-xl bg-muted/40" />
					) : (
						<>
							{/* Top KPIs */}
							<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
								<div className="space-y-1 rounded-xl border border-border/70 bg-card p-4">
									<div className="flex items-center justify-between text-muted-foreground">
										<span className="font-mono text-[10px] uppercase">Streak</span>
										<Flame className="size-3.5" />
									</div>
									<div className="text-2xl font-semibold tabular-nums text-foreground">{metrics.streak}d</div>
									<div className="text-[11px] text-muted-foreground">{metrics.activeDays} active days logged</div>
								</div>

								<div className="space-y-1 rounded-xl border border-border/70 bg-card p-4">
									<div className="flex items-center justify-between text-muted-foreground">
										<span className="font-mono text-[10px] uppercase">Focus Time</span>
										<Clock className="size-3.5" />
									</div>
									<div className="text-2xl font-semibold tabular-nums text-foreground">{metrics.todayMinutes}m</div>
									<div className="text-[11px] text-muted-foreground">
										{metrics.weekMinutes}m past 7d · {metrics.focusEvents} blocks
									</div>
								</div>

								<div className="space-y-1 rounded-xl border border-border/70 bg-card p-4">
									<div className="flex items-center justify-between text-muted-foreground">
										<span className="font-mono text-[10px] uppercase">Recall Retention</span>
										<Layers className="size-3.5" />
									</div>
									<div className="text-2xl font-semibold tabular-nums text-foreground">{metrics.retentionRate}%</div>
									<div className="text-[11px] text-muted-foreground">
										{metrics.masteredCount}/{metrics.totalCards} mastered · {metrics.reviewEvents} reviews
									</div>
								</div>

								<div className="space-y-1 rounded-xl border border-border/70 bg-card p-4">
									<div className="flex items-center justify-between text-muted-foreground">
										<span className="font-mono text-[10px] uppercase">Knowledge Graph</span>
										<Network className="size-3.5" />
									</div>
									<div className="text-2xl font-semibold tabular-nums text-foreground">{data.nodesCount}</div>
									<div className="text-[11px] text-muted-foreground">
										{data.notesCount} notes · {data.topicsCount} topics
									</div>
								</div>
							</div>

							{/* Focus Timer + 12-week Heatmap */}
							<div className="grid gap-4 lg:grid-cols-12">
								<div className="space-y-4 rounded-xl border border-border/70 bg-card p-5 lg:col-span-5">
									<div className="flex items-center justify-between">
										<span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
											<Timer className="size-3.5" />
											Focus Timer
										</span>
										<span className="font-mono text-[10px] uppercase text-muted-foreground">
											{endAtMs ? "Running" : preset === "break5" ? "Break" : "Ready"}
										</span>
									</div>

									<div className="text-center font-mono text-5xl font-semibold tracking-tight tabular-nums text-foreground">
										{formatCountdown(remainingSec)}
									</div>

									<div className="flex flex-wrap items-center justify-center gap-1.5">
										{([
											["sprint5", "5m Sprint"],
											["focus25", "25m Focus"],
											["break5", "5m Break"],
										] as const).map(([id, label]) => (
											<button
												key={id}
												type="button"
												onClick={() => selectPreset(id)}
												className={cn(
													"rounded-md border px-2.5 py-1 text-[11px] transition-colors",
													preset === id
														? "border-foreground/60 bg-accent text-foreground"
														: "border-border/70 text-muted-foreground hover:text-foreground",
												)}
											>
												{label}
											</button>
										))}
										<div className="flex items-center gap-1">
											<Input
												value={customMins}
												onChange={(e) => setCustomMins(e.target.value.replace(/\D/g, "").slice(0, 3))}
												className="w-14 text-center font-mono"
												size="xs"
												aria-label="Custom timer minutes"
											/>
											<button
												type="button"
												onClick={() => selectPreset("custom", Number(customMins) || 45)}
												className="rounded-md border border-border/70 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
											>
												Set m
											</button>
										</div>
									</div>

									<div className="flex items-center justify-center gap-2">
										<Button color="primary" onClick={toggleTimer}>
											{endAtMs ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
											{endAtMs ? "Pause" : "Start"}
										</Button>
										<Button variant="outline" color="secondary" onClick={resetTimer}>
											<RotateCcw className="size-3.5" />
											Reset
										</Button>
									</div>

									{timerNotice ? (
										<p className="text-center font-mono text-[11px] text-foreground">{timerNotice}</p>
									) : null}
								</div>

								{/* 12-week Heatmap */}
								<div className="flex flex-col justify-between gap-4 rounded-xl border border-border/70 bg-card p-5 lg:col-span-7">
									<div className="flex items-center justify-between">
										<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
											12-Week Activity Heatmap
										</span>
										<div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
											<span>Less</span>
											<span className="size-2.5 rounded-[2px] bg-muted/40" />
											<span className="size-2.5 rounded-[2px] bg-foreground/25" />
											<span className="size-2.5 rounded-[2px] bg-foreground/55" />
											<span className="size-2.5 rounded-[2px] bg-foreground" />
											<span>More</span>
										</div>
									</div>

									<div className="flex gap-1.5 overflow-x-auto pb-1">
										{metrics.columns.map((col, ci) => (
											<div key={ci} className="flex flex-col gap-1.5">
												{col.map((cell) => {
													const intensity =
														cell.count === 0
															? cell.isRest
																? "border border-dashed border-foreground/40 bg-transparent"
																: "bg-muted/35"
															: cell.count === 1
																? "bg-foreground/25"
																: cell.count <= 3
																	? "bg-foreground/55"
																	: "bg-foreground";
													return (
														<div
															key={cell.dateKey}
															title={`${cell.dateKey}: ${cell.count} activities${cell.isRest ? " (Rest day)" : ""}`}
															className={cn("size-3.5 rounded-[3px]", intensity)}
														/>
													);
												})}
											</div>
										))}
									</div>

									{/* Mode balance bar */}
									<div className="space-y-2 border-t border-border/60 pt-3">
										<div className="flex items-center justify-between text-[11px] text-muted-foreground">
											<span>Study Mix</span>
											<span className="font-mono tabular-nums">
												{metrics.teachChats} teach · {metrics.practiceChats} practice · {metrics.reviewEvents} reviews
											</span>
										</div>
										<div className="flex h-2 w-full overflow-hidden rounded-full bg-muted/40">
											{(() => {
												const total = Math.max(1, metrics.teachChats + metrics.practiceChats + metrics.reviewEvents + metrics.focusEvents);
												return (
													<>
														<div className="bg-foreground" style={{ width: `${(metrics.teachChats / total) * 100}%` }} />
														<div className="bg-foreground/65" style={{ width: `${(metrics.practiceChats / total) * 100}%` }} />
														<div className="bg-foreground/40" style={{ width: `${(metrics.reviewEvents / total) * 100}%` }} />
														<div className="bg-foreground/20" style={{ width: `${(metrics.focusEvents / total) * 100}%` }} />
													</>
												);
											})()}
										</div>
									</div>
								</div>
							</div>

							{/* Peak Windows + Weak Concepts */}
							<div className="grid gap-4 lg:grid-cols-12">
								<div className="space-y-3 rounded-xl border border-border/70 bg-card p-5 lg:col-span-5">
									<div className="flex items-center justify-between">
										<span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
											<BarChart3 className="size-3.5" />
											Peak Time Windows
										</span>
									</div>
									<div className="space-y-2.5">
										{metrics.windows.map((w) => (
											<div key={w.id} className="space-y-1">
												<div className="flex items-center justify-between text-xs">
													<span className="text-foreground">
														{w.label} <span className="font-mono text-[10px] text-muted-foreground">({w.range})</span>
													</span>
													<span className="font-mono text-[11px] tabular-nums text-muted-foreground">{w.count}</span>
												</div>
												<div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/40">
													<div
														className="h-full rounded-full bg-foreground transition-all"
														style={{ width: `${(w.count / metrics.maxWindow) * 100}%` }}
													/>
												</div>
											</div>
										))}
									</div>
								</div>

								<div className="space-y-3 rounded-xl border border-border/70 bg-card p-5 lg:col-span-7">
									<div className="flex items-center justify-between">
										<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
											Concepts Requiring Improvement ({metrics.weakConcepts.length})
										</span>
										<Link href="/review" className="text-[11px] text-muted-foreground hover:text-foreground">
											Open Review →
										</Link>
									</div>
									{metrics.weakConcepts.length === 0 ? (
										<p className="text-xs text-muted-foreground">
											No repeated recall lapses recorded yet. Complete reviews in Review or practice sessions in Learn.
										</p>
									) : (
										<div className="grid gap-2 sm:grid-cols-2">
											{metrics.weakConcepts.slice(0, 6).map((c) => (
												<Link
													key={c.id}
													href={`/chat/new?prompt=${encodeURIComponent(`Re-teach and repair my understanding of "${c.deck}": ${c.front}`)}`}
													className="rounded-lg border border-border/70 bg-background p-3 transition-colors hover:bg-accent/50"
												>
													<div className="flex items-center justify-between gap-2">
														<span className="truncate text-xs font-medium text-foreground">{c.deck}</span>
														<span className="font-mono text-[10px] text-muted-foreground">{c.lapses} lapses</span>
													</div>
													<div className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{c.front}</div>
												</Link>
											))}
										</div>
									)}
								</div>
							</div>
						</>
					)}
				</div>
			</div>
		</div>
	);
}
