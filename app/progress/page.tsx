"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BarChart3, Flame, Layers, Network } from "lucide-react";
import type { SyncFlashcard, SyncStudyEvent } from "@/src/core";

interface ProgressData {
	flashcards: SyncFlashcard[];
	studyEvents: SyncStudyEvent[];
	chats: { id: string; title: string; kind?: string; updatedAt: string }[];
	nodesCount: number;
	notesCount: number;
	topicsCount: number;
}

export default function ProgressPage() {
	const [data, setData] = useState<ProgressData | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		void fetch("/api/flashcards", { cache: "no-store" })
			.then((r) => (r.ok ? r.json() : null))
			.then((json) => {
				if (json) setData(json as ProgressData);
			})
			.finally(() => setLoading(false));
	}, []);

	const metrics = useMemo(() => {
		if (!data) return null;
		const cards = data.flashcards;
		const reviewedCards = cards.filter((c) => c.reps > 0);
		const masteredCards = cards.filter((c) => c.reps >= 2 && c.intervalDays >= 3 && c.lapses <= 1);
		const retentionRate =
			reviewedCards.length > 0
				? Math.round((reviewedCards.filter((c) => c.lapses === 0).length / reviewedCards.length) * 100)
				: 0;
		const activeDays = new Set(data.studyEvents.map((e) => e.createdAt.slice(0, 10))).size;
		const reviewEvents = data.studyEvents.filter((e) => e.kind === "review").length;
		const focusEvents = data.studyEvents.filter((e) => e.kind === "focus").length;
		const weakConcepts = cards.filter((c) => c.lapses >= 2);
		return {
			activeDays,
			reviewEvents,
			focusEvents,
			retentionRate,
			masteredCount: masteredCards.length,
			totalCards: cards.length,
			weakConcepts,
		};
	}, [data]);

	return (
		<div className="mx-auto w-full max-w-5xl px-6 py-8 space-y-6">
			<div>
				<h1 className="text-xl font-semibold tracking-tight text-foreground">Progress &amp; Mastery</h1>
				<p className="text-xs text-muted-foreground">
					Distinguishing activity and effort from demonstrated recall mastery.
				</p>
			</div>

			{loading || !metrics || !data ? (
				<div className="h-44 animate-pulse rounded-xl bg-muted/40" />
			) : (
				<>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<div className="rounded-xl border border-border bg-card p-4 space-y-1">
							<div className="flex items-center justify-between text-muted-foreground">
								<span className="font-mono text-[10px] uppercase">Activity Days</span>
								<Flame className="size-3.5" />
							</div>
							<div className="text-2xl font-semibold text-foreground">{metrics.activeDays}</div>
							<div className="text-[11px] text-muted-foreground">Effort · {metrics.focusEvents} focus blocks</div>
						</div>

						<div className="rounded-xl border border-border bg-card p-4 space-y-1">
							<div className="flex items-center justify-between text-muted-foreground">
								<span className="font-mono text-[10px] uppercase">Recall Retention</span>
								<Layers className="size-3.5" />
							</div>
							<div className="text-2xl font-semibold text-foreground">{metrics.retentionRate}%</div>
							<div className="text-[11px] text-muted-foreground">{metrics.reviewEvents} logged reviews</div>
						</div>

						<div className="rounded-xl border border-border bg-card p-4 space-y-1">
							<div className="flex items-center justify-between text-muted-foreground">
								<span className="font-mono text-[10px] uppercase">Demonstrated Mastery</span>
								<BarChart3 className="size-3.5" />
							</div>
							<div className="text-2xl font-semibold text-foreground">
								{metrics.masteredCount}/{metrics.totalCards}
							</div>
							<div className="text-[11px] text-muted-foreground">Verified ≥2 reps &amp; ≥3d interval</div>
						</div>

						<div className="rounded-xl border border-border bg-card p-4 space-y-1">
							<div className="flex items-center justify-between text-muted-foreground">
								<span className="font-mono text-[10px] uppercase">Knowledge Growth</span>
								<Network className="size-3.5" />
							</div>
							<div className="text-2xl font-semibold text-foreground">{data.nodesCount}</div>
							<div className="text-[11px] text-muted-foreground">
								{data.notesCount} notes · {data.topicsCount} topics
							</div>
						</div>
					</div>

					<div className="rounded-xl border border-border bg-card p-5 space-y-3">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Concepts Requiring Improvement ({metrics.weakConcepts.length})
						</span>
						{metrics.weakConcepts.length === 0 ? (
							<p className="text-xs text-muted-foreground">
								No repeated recall lapses recorded yet. Complete reviews in Review or practice sessions in Learn.
							</p>
						) : (
							<div className="grid gap-2 sm:grid-cols-2">
								{metrics.weakConcepts.map((c) => (
									<Link
										key={c.id}
										href={`/review`}
										className="rounded-lg border border-border/70 bg-background p-3 hover:bg-accent/50 transition-colors"
									>
										<div className="text-xs font-medium text-foreground">{c.deck}</div>
										<div className="mt-1 text-[11px] text-muted-foreground line-clamp-2">{c.front}</div>
									</Link>
								))}
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
