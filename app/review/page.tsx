"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layers, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Textarea } from "@openai/apps-sdk-ui/components/Textarea";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { HostMarkdown } from "@/components/host-markdown";
import { SidebarToggle } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import type { SyncFlashcard } from "@/src/core";

function previewInterval(card: SyncFlashcard, rating: 1 | 2 | 3 | 4): string {
	if (rating === 1) return "15m";
	const reps = (card.reps || 0) + 1;
	const ease = Math.max(1.3, (card.ease || 2.5) + (rating === 4 ? 0.15 : rating === 2 ? -0.15 : 0));
	const days = reps <= 1 ? (rating === 4 ? 4 : 1) : Math.max(1, Math.round((card.intervalDays || 1) * ease));
	return days >= 30 ? `${Math.round(days / 30)}mo` : `${days}d`;
}

export default function ReviewPage() {
	const router = useRouter();
	const [cards, setCards] = useState<SyncFlashcard[]>([]);
	const [loading, setLoading] = useState(true);
	const [showBack, setShowBack] = useState(false);
	const [deckFilter, setDeckFilter] = useState("all");
	const [saving, setSaving] = useState(false);

	// Inline Create / Edit card state
	const [editorOpen, setEditorOpen] = useState(false);
	const [editingCard, setEditingCard] = useState<SyncFlashcard | null>(null);
	const [draftDeck, setDraftDeck] = useState("General");
	const [draftFront, setDraftFront] = useState("");
	const [draftBack, setDraftBack] = useState("");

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

	const openCreate = () => {
		setEditingCard(null);
		setDraftDeck(deckFilter !== "all" ? deckFilter : "General");
		setDraftFront("");
		setDraftBack("");
		setEditorOpen(true);
	};

	const openEdit = (card: SyncFlashcard) => {
		setEditingCard(card);
		setDraftDeck(card.deck || "General");
		setDraftFront(card.front);
		setDraftBack(card.back);
		setEditorOpen(true);
	};

	const saveDraftCard = async () => {
		if (!draftFront.trim() || !draftBack.trim()) return;
		setSaving(true);
		try {
			await fetch("/api/flashcards", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					card: {
						...(editingCard ?? {}),
						deck: draftDeck.trim() || "General",
						front: draftFront.trim(),
						back: draftBack.trim(),
					},
				}),
			});
			setEditorOpen(false);
			setEditingCard(null);
			setDraftFront("");
			setDraftBack("");
			await load();
		} finally {
			setSaving(false);
		}
	};

	const deleteCard = async (id: string) => {
		setSaving(true);
		try {
			await fetch(`/api/flashcards?id=${encodeURIComponent(id)}`, { method: "DELETE" });
			setShowBack(false);
			await load();
		} finally {
			setSaving(false);
		}
	};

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
			if (!current || editorOpen) return;
			const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
			if (tag === "input" || tag === "textarea") return;
			if (e.code === "Space") {
				e.preventDefault();
				setShowBack((s) => !s);
			} else if (showBack && (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4")) {
				void rateCard(Number(e.key) as 1 | 2 | 3 | 4);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [current, editorOpen, showBack, rateCard]);

	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-background">
			<header className="lh-drag flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<SidebarToggle />
					<div className="min-w-0">
						<h1 className="truncate text-base font-semibold tracking-tight text-foreground">Review</h1>
						<p className="truncate text-[11px] text-muted-foreground">
							Space to reveal · 1–4 to rate · Markdown &amp; LaTeX enabled
						</p>
					</div>
				</div>
				<div className="lh-no-drag flex shrink-0 items-center gap-2">
					<Button size="sm" color="primary" onClick={openCreate}>
						<Plus className="size-3.5" />
						New Card
					</Button>
				</div>
			</header>

			<div className="flex-1 overflow-y-auto">
				<div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
					{/* Deck Filter Pills */}
					{decks.length > 0 ? (
						<div className="flex flex-wrap items-center gap-1.5">
							<button
								type="button"
								onClick={() => setDeckFilter("all")}
								className={cn(
									"rounded-md border px-2.5 py-1 text-xs transition-colors",
									deckFilter === "all"
										? "border-foreground/60 bg-accent text-foreground"
										: "border-border/70 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
								)}
							>
								All Decks ({cards.length})
							</button>
							{decks.map((d) => {
								const count = cards.filter((c) => (c.deck || "General") === d).length;
								return (
									<button
										key={d}
										type="button"
										onClick={() => setDeckFilter(d)}
										className={cn(
											"rounded-md border px-2.5 py-1 text-xs transition-colors",
											deckFilter === d
												? "border-foreground/60 bg-accent text-foreground"
												: "border-border/70 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
										)}
									>
										{d} ({count})
									</button>
								);
							})}
						</div>
					) : null}

					{/* Inline Create / Edit Card Form */}
					{editorOpen ? (
						<div className="space-y-3 rounded-xl border border-border bg-card p-5">
							<div className="flex items-center justify-between">
								<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
									{editingCard ? "Edit Flashcard" : "Create Flashcard"}
								</span>
								<button
									type="button"
									onClick={() => setEditorOpen(false)}
									className="text-muted-foreground hover:text-foreground"
									aria-label="Close card editor"
								>
									<X className="size-4" />
								</button>
							</div>
							<Input
								value={draftDeck}
								onChange={(e) => setDraftDeck(e.target.value)}
								placeholder="Deck / topic name (e.g. Calculus)"
								size="sm"
							/>
							<Textarea
								value={draftFront}
								onChange={(e) => setDraftFront(e.target.value)}
								placeholder="Front (question or prompt — supports Markdown & $LaTeX$)"
								rows={3}
							/>
							<Textarea
								value={draftBack}
								onChange={(e) => setDraftBack(e.target.value)}
								placeholder="Back (answer or explanation — supports Markdown & $LaTeX$)"
								rows={4}
							/>
							<div className="flex items-center justify-end gap-2">
								<Button size="sm" variant="outline" color="secondary" onClick={() => setEditorOpen(false)}>
									Cancel
								</Button>
								<Button
									size="sm"
									color="primary"
									disabled={saving || !draftFront.trim() || !draftBack.trim()}
									onClick={() => void saveDraftCard()}
								>
									{editingCard ? "Save Changes" : "Add Card"}
								</Button>
							</div>
						</div>
					) : null}

					{/* Stats row */}
					<div className="grid grid-cols-3 gap-3">
						<div className="rounded-xl border border-border/70 bg-card p-4">
							<div className="font-mono text-[10px] uppercase text-muted-foreground">Due Today</div>
							<div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{dueCards.length}</div>
						</div>
						<div className="rounded-xl border border-border/70 bg-card p-4">
							<div className="font-mono text-[10px] uppercase text-muted-foreground">Upcoming</div>
							<div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{Math.max(0, cards.length - dueCards.length)}</div>
						</div>
						<div className="rounded-xl border border-border/70 bg-card p-4">
							<div className="font-mono text-[10px] uppercase text-muted-foreground">Weak Concepts</div>
							<div className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{weakCards.length}</div>
						</div>
					</div>

					{/* Review card */}
					{loading ? (
						<div className="h-48 animate-pulse rounded-xl bg-muted/40" />
					) : cards.length === 0 ? (
						<EmptyMessage>
							<EmptyMessage.Title>Nothing to review yet.</EmptyMessage.Title>
							<EmptyMessage.Description>Create flashcards here, from Knowledge notes, or inside chat sessions.</EmptyMessage.Description>
							<EmptyMessage.ActionRow>
								<Button color="primary" onClick={openCreate}>
									Create First Card
								</Button>
								<Button variant="outline" color="secondary" onClick={() => router.push("/learn")}>
									Open Learn
								</Button>
							</EmptyMessage.ActionRow>
						</EmptyMessage>
					) : !current ? (
						<div className="space-y-2 rounded-xl border border-border/70 bg-card p-8 text-center">
							<Layers className="mx-auto size-6 text-muted-foreground" />
							<h2 className="text-base font-semibold text-foreground">All caught up</h2>
							<p className="text-xs text-muted-foreground">No flashcards are due right now.</p>
						</div>
					) : (
						<div className="space-y-5 rounded-xl border border-border/70 bg-card p-6">
							<div className="flex items-center justify-between gap-2">
								<Badge color="info">{current.deck || "General"}</Badge>
								<div className="flex items-center gap-2">
									<span className="font-mono text-[11px] tabular-nums text-muted-foreground">
										{dueCards.length} remaining
									</span>
									<button
										type="button"
										onClick={() => openEdit(current)}
										className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
										aria-label="Edit card"
									>
										<Pencil className="size-3.5" />
									</button>
									<button
										type="button"
										onClick={() => void deleteCard(current.id)}
										className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
										aria-label="Delete card"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							</div>

							<div className="flex min-h-[160px] flex-col justify-center gap-4">
								<div className="text-base font-medium leading-relaxed text-foreground">
									<HostMarkdown text={current.front} />
								</div>
								{showBack ? (
									<div className="border-t border-border/70 pt-4 text-sm leading-relaxed text-muted-foreground">
										<HostMarkdown text={current.back} />
									</div>
								) : null}
							</div>

							{!showBack ? (
								<Button color="primary" block onClick={() => setShowBack(true)}>
									Show Answer (Space)
								</Button>
							) : (
								<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
									{([
										[1, "Again", "danger", "outline"],
										[2, "Hard", "warning", "outline"],
										[3, "Good", "primary", "solid"],
										[4, "Easy", "success", "outline"],
									] as const).map(([rating, label, color, variant]) => (
										<Button
											key={rating}
											color={color}
											variant={variant}
											disabled={saving}
											onClick={() => void rateCard(rating)}
										>
											<span className="flex flex-col items-center leading-tight">
												<span>{rating} · {label}</span>
												<span className="font-mono text-[10px] opacity-75">{previewInterval(current, rating)}</span>
											</span>
										</Button>
									))}
								</div>
							)}
						</div>
					)}

					{/* Weak concepts */}
					{weakCards.length > 0 ? (
						<div className="space-y-3 rounded-xl border border-border/70 bg-card p-5">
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
										className="rounded-lg border border-border/70 bg-background p-3 transition-colors hover:bg-accent/50"
									>
										<div className="flex items-center justify-between gap-2">
											<span className="truncate text-xs font-medium text-foreground">{c.deck}</span>
											<Badge color="danger">{c.lapses} lapses</Badge>
										</div>
										<p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{c.front}</p>
									</Link>
								))}
							</div>
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}
