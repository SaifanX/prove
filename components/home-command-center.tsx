"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Clock, FileText, GraduationCap, Layers, Search, Sparkles } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { FadeSlideIn } from "@/components/motion-primitives";
import type { SyncNote, SyncTopic } from "@/src/core";

interface HomeSummary {
	topics: SyncTopic[];
	notes: SyncNote[];
	nodes: { id: string; name: string; statement: string }[];
	chats: { id: string; title: string; updatedAt: string; kind?: string }[];
}

interface FlashcardSummary {
	totalFlashcards: number;
	dueFlashcards: number;
}

export function HomeCommandCenter({ initialConfigured }: { initialConfigured: boolean }) {
	const router = useRouter();
	const [query, setQuery] = useState("");
	const [data, setData] = useState<HomeSummary | null>(null);
	const [study, setStudy] = useState<FlashcardSummary>({ totalFlashcards: 0, dueFlashcards: 0 });
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		void Promise.all([
			fetch("/api/knowledge", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
			fetch("/api/study-summary", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
		])
			.then(([k, s]) => {
				if (cancelled) return;
				if (k) setData(k as HomeSummary);
				if (s) setStudy(s as FlashcardSummary);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const lastChat = useMemo(() => {
		const list = data?.chats ?? [];
		return [...list].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
	}, [data]);

	const searchResults = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q || !data) return null;
		return {
			notes: data.notes.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)).slice(0, 4),
			nodes: data.nodes.filter((n) => n.name.toLowerCase().includes(q) || n.statement.toLowerCase().includes(q)).slice(0, 4),
			chats: data.chats.filter((c) => c.title.toLowerCase().includes(q)).slice(0, 4),
		};
	}, [query, data]);

	return (
		<div className="mx-auto w-full max-w-5xl px-6 py-8 space-y-6">
			<FadeSlideIn className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<h1 className="text-xl font-semibold tracking-tight text-foreground">Command Centre</h1>
					<p className="text-xs text-muted-foreground">
						Capture, organise, understand, and retain across your knowledge system.
					</p>
				</div>
				<div className="w-full sm:w-80">
					<Input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search notes, concepts, or sessions…"
						aria-label="Global knowledge search"
					/>
				</div>
			</FadeSlideIn>

			{!initialConfigured ? (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
					<div className="flex items-center gap-2 text-xs text-muted-foreground">
						<Sparkles className="size-4 text-foreground" />
						<span>Connect an AI provider to unlock adaptive teaching and practice.</span>
					</div>
					<Button size="sm" color="primary" onClick={() => router.push("/settings")}>
						Configure provider
					</Button>
				</div>
			) : null}

			{searchResults ? (
				<div className="rounded-xl border border-border bg-card p-4 space-y-3">
					<div className="flex items-center justify-between">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Search results for &ldquo;{query}&rdquo;
						</span>
						<Button size="xs" variant="ghost" color="secondary" onClick={() => setQuery("")}>
							Clear
						</Button>
					</div>
					{searchResults.notes.length === 0 && searchResults.nodes.length === 0 && searchResults.chats.length === 0 ? (
						<p className="text-xs text-muted-foreground">No matching notes, graph concepts, or sessions.</p>
					) : (
						<div className="grid gap-2 sm:grid-cols-3">
							{searchResults.notes.map((n) => (
								<Link
									key={n.id}
									href={`/knowledge?note=${encodeURIComponent(n.id)}`}
									className="rounded-lg border border-border/70 bg-background p-3 hover:bg-accent/50 transition-colors"
								>
									<div className="text-[10px] font-mono uppercase text-muted-foreground">Note</div>
									<div className="text-xs font-medium text-foreground truncate">{n.title}</div>
								</Link>
							))}
							{searchResults.nodes.map((n) => (
								<Link
									key={n.id}
									href={`/knowledge?node=${encodeURIComponent(n.id)}`}
									className="rounded-lg border border-border/70 bg-background p-3 hover:bg-accent/50 transition-colors"
								>
									<div className="text-[10px] font-mono uppercase text-muted-foreground">Concept</div>
									<div className="text-xs font-medium text-foreground truncate">{n.name}</div>
								</Link>
							))}
							{searchResults.chats.map((c) => (
								<Link
									key={c.id}
									href={`/chat/${c.id}`}
									className="rounded-lg border border-border/70 bg-background p-3 hover:bg-accent/50 transition-colors"
								>
									<div className="text-[10px] font-mono uppercase text-muted-foreground">Session</div>
									<div className="text-xs font-medium text-foreground truncate">{c.title}</div>
								</Link>
							))}
						</div>
					)}
				</div>
			) : null}

			<div className="grid gap-4 lg:grid-cols-3">
				{/* Continue Learning */}
				<div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 flex flex-col justify-between gap-4">
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
								Continue Learning
							</span>
							{lastChat ? <Badge color="info">{lastChat.kind === "practice" ? "Practice" : "Teach"}</Badge> : null}
						</div>
						{loading ? (
							<div className="h-14 animate-pulse rounded-lg bg-muted/50" />
						) : lastChat ? (
							<>
								<h2 className="text-lg font-semibold text-foreground">{lastChat.title}</h2>
								<p className="text-xs text-muted-foreground flex items-center gap-1.5">
									<Clock className="size-3.5" />
									Last active {new Date(lastChat.updatedAt).toLocaleString()}
								</p>
							</>
						) : (
							<EmptyMessage>
								<EmptyMessage.Title>No active session yet</EmptyMessage.Title>
								<EmptyMessage.Description>Start a teaching, practice, or explore session in Learn.</EmptyMessage.Description>
							</EmptyMessage>
						)}
					</div>
					<div className="flex flex-wrap gap-2">
						{lastChat ? (
							<Button color="primary" onClick={() => router.push(`/chat/${lastChat.id}`)}>
								Continue Session
								<ArrowRight className="size-4" />
							</Button>
						) : null}
						<Button color={lastChat ? "secondary" : "primary"} variant={lastChat ? "outline" : "solid"} onClick={() => router.push("/learn")}>
							<GraduationCap className="size-4" />
							New Learning Session
						</Button>
					</div>
				</div>

				{/* Today */}
				<div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between gap-4">
					<div className="space-y-3">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">Today</span>
						<div className="space-y-2">
							<div className="flex items-center justify-between text-sm">
								<span className="text-muted-foreground">Flashcards due</span>
								<span className="font-semibold text-foreground">{study.dueFlashcards}</span>
							</div>
							<div className="flex items-center justify-between text-sm">
								<span className="text-muted-foreground">Total cards</span>
								<span className="font-semibold text-foreground">{study.totalFlashcards}</span>
							</div>
							<div className="flex items-center justify-between text-sm">
								<span className="text-muted-foreground">Knowledge nodes</span>
								<span className="font-semibold text-foreground">{data?.nodes.length ?? 0}</span>
							</div>
						</div>
					</div>
					<Button
						color={study.dueFlashcards > 0 ? "primary" : "secondary"}
						variant={study.dueFlashcards > 0 ? "solid" : "outline"}
						onClick={() => router.push("/review")}
					>
						<Layers className="size-4" />
						{study.dueFlashcards > 0 ? `Review ${study.dueFlashcards} Due` : "Open Review"}
					</Button>
				</div>
			</div>

			{/* Knowledge Overview & Recent Notes */}
			<div className="grid gap-4 lg:grid-cols-2">
				<div className="rounded-xl border border-border bg-card p-5 space-y-4">
					<div className="flex items-center justify-between">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Knowledge Spaces
						</span>
						<Link href="/knowledge" className="text-xs text-muted-foreground hover:text-foreground">
							Open Knowledge →
						</Link>
					</div>
					{data && data.topics.length > 0 ? (
						<div className="flex flex-wrap gap-2">
							{data.topics.slice(0, 8).map((t) => (
								<Link
									key={t.id}
									href={`/knowledge?topic=${encodeURIComponent(t.id)}`}
									className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
								>
									<BookOpen className="size-3.5 text-muted-foreground" />
									{t.name}
								</Link>
							))}
						</div>
					) : (
						<div className="space-y-2">
							<p className="text-xs text-muted-foreground">Your knowledge starts here. Create a topic or note to organise concepts.</p>
							<Button size="sm" variant="outline" color="secondary" onClick={() => router.push("/knowledge")}>
								Create first note
							</Button>
						</div>
					)}
				</div>

				<div className="rounded-xl border border-border bg-card p-5 space-y-4">
					<div className="flex items-center justify-between">
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Recent Notes
						</span>
						<Link href="/knowledge" className="text-xs text-muted-foreground hover:text-foreground">
							All notes ({data?.notes.length ?? 0}) →
						</Link>
					</div>
					{data && data.notes.length > 0 ? (
						<div className="space-y-2">
							{data.notes.slice(0, 4).map((n) => (
								<Link
									key={n.id}
									href={`/knowledge?note=${encodeURIComponent(n.id)}`}
									className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background px-3 py-2 hover:bg-accent/50 transition-colors"
								>
									<div className="flex items-center gap-2 min-w-0">
										<FileText className="size-3.5 shrink-0 text-muted-foreground" />
										<span className="text-xs font-medium text-foreground truncate">{n.title}</span>
									</div>
									<span className="text-[11px] text-muted-foreground shrink-0">
										{new Date(n.updatedAt).toLocaleDateString()}
									</span>
								</Link>
							))}
						</div>
					) : (
						<p className="text-xs text-muted-foreground">No notes captured yet. Create one in Knowledge or save an explanation from Learn.</p>
					)}
				</div>
			</div>
		</div>
	);
}
