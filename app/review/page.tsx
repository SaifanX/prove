"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layers, RotateCcw } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import type { SyncFlashcard } from "@/src/core";

export default function ReviewPage() {
	const router = useRouter();
	const [cards, setCards] = useState<SyncFlashcard[]>([]);
	const [loading, setLoading] = useState(true);
	const [showBack, setShowBack] = useState(false);
	const [deckFilter, setDeckFilter] = useState("all");
	const [saving, setSaving] = useState(false);

	const load = useCallback(async () => {
		try {
			const res = await fetch("/api/flashcards", { cache: "no-store" });
			if (!res.ok) return;
			const json = (await res.json()) as { flashcards?: SyncFlashcard[] };
			setCards(json.flashcards ?? []);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const decks = useMemo(() => [...new Set(cards.map((c) => c.deck || "General"))].sort(), [cards]);
	const now = Date.now();
	const dueCards = useMemo(
		() =>
			cards.filter(
				(c) =>
					(deckFilter === "all" || (c.deck || "General") === deckFilter) &&
					(Number.isNaN(Date.parse(c.dueAt)) || Date.parse(c.dueAt) <= now),
			),
		[cards, deckFilter, now],
	);
	const weakCards = useMemo(() => cards.filter((c) => c.lapses >= 2).slice(0, 6), [cards]);
	const current = dueCards[0] ?? null;

	const rateCard = useCallback(
		async (rating: 1 | 2 | 3 | 4) => {
			if (!current || saving) return;
			setSaving(true);
			try {
				await fetch("/api/flashcards", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ card: current, rating, studyEventKind: "review" }),
				});
				setShowBack(false);
				await load();
			} finally {
				setSaving(false);
			}
		},
		[current, saving, load],
	);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!current) return;
			if (e.code === "Space") {
				e.preventDefault();
				setShowBack((s) => !s);
			} else if (showBack && (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4")) {
				void rateCard(Number(e.key) as 1 | 2 | 3 | 4);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [current, showBack, rateCard]);

	return (
		<div className="mx-auto w-full max-w-4xl px-6 py-8 space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight text-foreground">Review &amp; Retention</h1>
					<p className="text-xs text-muted-foreground">
						Space to reveal · 1–4 to rate · Spaced repetition synced across devices.
					</p>
				</div>
				<select
					value={deckFilter}
					onChange={(e) => setDeckFilter(e.target.value)}
					className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
				>
					<option value="all">All topics ({cards.length})</option>
					{decks.map((d) => (
						<option key={d} value={d}>
							{d}
						</option>
					))}
				</select>
			</div>

			<div className="grid grid-cols-3 gap-3">
				<div className="rounded-xl border border-border bg-card p-4">
					<div className="font-mono text-[10px] uppercase text-muted-foreground">Due Today</div>
					<div className="mt-1 text-2xl font-semibold text-foreground">{dueCards.length}</div>
				</div>
				<div className="rounded-xl border border-border bg-card p-4">
					<div className="font-mono text-[10px] uppercase text-muted-foreground">Upcoming</div>
					<div className="mt-1 text-2xl font-semibold text-foreground">{Math.max(0, cards.length - dueCards.length)}</div>
				</div>
				<div className="rounded-xl border border-border bg-card p-4">
					<div className="font-mono text-[10px] uppercase text-muted-foreground">Weak Concepts</div>
					<div className="mt-1 text-2xl font-semibold text-foreground">{weakCards.length}</div>
				</div>
			</div>

			{loading ? (
				<div className="h-48 animate-pulse rounded-xl bg-muted/40" />
			) : cards.length === 0 ? (
				<EmptyMessage>
					<EmptyMessage.Title>Nothing to review yet.</EmptyMessage.Title>
					<EmptyMessage.Description>Create flashcards from your notes or learning sessions.</EmptyMessage.Description>
					<EmptyMessage.ActionRow>
						<Button color="primary" onClick={() => router.push("/learn")}>
							Open Learn
						</Button>
					</EmptyMessage.ActionRow>
				</EmptyMessage>
			) : !current ? (
				<div className="rounded-xl border border-border bg-card p-8 text-center space-y-2">
					<Layers className="size-6 mx-auto text-muted-foreground" />
					<h2 className="text-base font-semibold text-foreground">All caught up</h2>
					<p className="text-xs text-muted-foreground">No flashcards are due right now.</p>
				</div>
			) : (
				<div className="rounded-xl border border-border bg-card p-6 space-y-5">
					<div className="flex items-center justify-between">
						<Badge color="info">{current.deck || "General"}</Badge>
						<span className="font-mono text-[11px] text-muted-foreground">
							{dueCards.length} remaining
						</span>
					</div>

					<div className="min-h-[160px] flex flex-col justify-center gap-4">
						<div className="text-base font-medium text-foreground leading-relaxed">{current.front}</div>
						{showBack ? (
							<div className="border-t border-border pt-4 text-sm text-muted-foreground leading-relaxed">
								{current.back}
							</div>
						) : null}
					</div>

					{!showBack ? (
						<Button color="primary" block onClick={() => setShowBack(true)}>
							Show Answer (Space)
						</Button>
					) : (
						<div className="grid grid-cols-4 gap-2">
							<Button color="danger" variant="outline" disabled={saving} onClick={() => void rateCard(1)}>
								1 · Again
							</Button>
							<Button color="warning" variant="outline" disabled={saving} onClick={() => void rateCard(2)}>
								2 · Hard
							</Button>
							<Button color="primary" disabled={saving} onClick={() => void rateCard(3)}>
								3 · Good
							</Button>
							<Button color="success" variant="outline" disabled={saving} onClick={() => void rateCard(4)}>
								4 · Easy
							</Button>
						</div>
					)}
				</div>
			)}

			{weakCards.length > 0 ? (
				<div className="rounded-xl border border-border bg-card p-5 space-y-3">
					<div className="flex items-center justify-between">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Knowledge Gaps (Repeated Lapses)
						</span>
						<RotateCcw className="size-3.5 text-muted-foreground" />
					</div>
					<div className="grid gap-2 sm:grid-cols-2">
						{weakCards.map((c) => (
							<Link
								key={c.id}
								href={`/chat/new?prompt=${encodeURIComponent(`Re-teach and repair my understanding of "${c.deck}": ${c.front}`)}`}
								className="rounded-lg border border-border/70 bg-background p-3 hover:bg-accent/50 transition-colors"
							>
								<div className="flex items-center justify-between gap-2">
									<span className="text-xs font-medium text-foreground truncate">{c.deck}</span>
									<Badge color="danger">{c.lapses} lapses</Badge>
								</div>
								<p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">{c.front}</p>
							</Link>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}
