"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Dumbbell, GraduationCap } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { SegmentedControl } from "@openai/apps-sdk-ui/components/SegmentedControl";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { SidebarToggle, timeAgo } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import type { SyncTopic } from "@/src/core";

interface ChatSummary {
	id: string;
	title: string;
	kind?: "teach" | "practice";
	updatedAt: string;
}

const STARTERS: Record<"teach" | "practice" | "explore", readonly string[]> = {
	teach: [
		"Build my intuition for eigenvalues from scratch",
		"Explain Newton's laws as conservation rules",
		"Walk me through Bayes' theorem with one sharp example",
	],
	practice: [
		"Drill me on derivatives and chain rule traps",
		"Give me 3 conceptual physics problems cold",
		"Test my weakest recall spots from recent sessions",
	],
	explore: [
		"Connect thermodynamics to information theory",
		"Why does dimensional analysis catch wrong equations?",
		"What assumptions break down in idealized models?",
	],
};

export default function LearnPage() {
	const router = useRouter();
	const [mode, setMode] = useState<"teach" | "practice" | "explore">("teach");
	const [sessionFilter, setSessionFilter] = useState<"all" | "teach" | "practice">("all");
	const [prompt, setPrompt] = useState("");
	const [topicId, setTopicId] = useState("");
	const [topics, setTopics] = useState<SyncTopic[]>([]);
	const [chats, setChats] = useState<ChatSummary[]>([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		void Promise.all([
			fetch("/api/knowledge", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
			fetch("/api/chats", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
		])
			.then(([k, c]) => {
				if (cancelled) return;
				if (k?.topics) setTopics(k.topics as SyncTopic[]);
				if (Array.isArray(c)) setChats(c as ChatSummary[]);
				else if (Array.isArray(c?.chats)) setChats(c.chats as ChatSummary[]);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const startSession = (overridePrompt?: string) => {
		const rawPrompt = (overridePrompt ?? prompt).trim();
		const topic = topics.find((t) => t.id === topicId);
		const prefix = mode === "explore" ? "[Explore mode — open-ended inquiry] " : "";
		const topicCtx = topic ? `[Topic: ${topic.name}] ` : "";
		const finalPrompt = `${prefix}${topicCtx}${rawPrompt}`.trim();
		const q = new URLSearchParams();
		if (mode === "practice") q.set("mode", "practice");
		if (finalPrompt) q.set("prompt", finalPrompt);
		router.push(`/chat/new?${q.toString()}`);
	};

	const modeDesc =
		mode === "teach"
			? "Progressive explanations, worked examples, and diagnostic checks."
			: mode === "practice"
				? "Test recall and reasoning with graded exercises and misconception repair."
				: "Open-ended inquiry linking concepts across your knowledge graph.";

	const visibleChats = useMemo(() => {
		if (sessionFilter === "all") return chats;
		return chats.filter((c) => (c.kind === "practice" ? "practice" : "teach") === sessionFilter);
	}, [chats, sessionFilter]);

	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-background">
			<header className="lh-drag flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<SidebarToggle />
					<div className="min-w-0">
						<h1 className="truncate text-base font-semibold tracking-tight text-foreground">Learn</h1>
						<p className="truncate text-[11px] text-muted-foreground">
							Start a focused Teaching, Practice, or Explore session.
						</p>
					</div>
				</div>
			</header>

			<div className="flex-1 overflow-y-auto">
				<div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6">
					<div className="space-y-4 rounded-xl border border-border/70 bg-card p-5">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<SegmentedControl aria-label="Learning mode" value={mode} onChange={(v) => setMode(v as "teach" | "practice" | "explore")} size="sm">
								<SegmentedControl.Option value="teach">
									<span className="inline-flex items-center gap-1.5">
										<GraduationCap className="size-3.5" />
										Teach
									</span>
								</SegmentedControl.Option>
								<SegmentedControl.Option value="practice">
									<span className="inline-flex items-center gap-1.5">
										<Dumbbell className="size-3.5" />
										Practice
									</span>
								</SegmentedControl.Option>
								<SegmentedControl.Option value="explore">
									<span className="inline-flex items-center gap-1.5">
										<Compass className="size-3.5" />
										Explore
									</span>
								</SegmentedControl.Option>
							</SegmentedControl>
							<span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
								{mode} mode
							</span>
						</div>

						<p className="text-xs text-muted-foreground">{modeDesc}</p>

						{topics.length > 0 ? (
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="font-mono text-[10px] uppercase text-muted-foreground">Topic:</span>
								<button
									type="button"
									onClick={() => setTopicId("")}
									className={cn(
										"rounded-md border px-2 py-0.5 text-[11px] transition-colors",
										!topicId ? "border-foreground/60 bg-accent text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground",
									)}
								>
									Any
								</button>
								{topics.map((t) => (
									<button
										key={t.id}
										type="button"
										onClick={() => setTopicId(t.id)}
										className={cn(
											"rounded-md border px-2 py-0.5 text-[11px] transition-colors",
											topicId === t.id ? "border-foreground/60 bg-accent text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground",
										)}
									>
										{t.name}
									</button>
								))}
							</div>
						) : null}

						<div className="flex flex-col gap-2 sm:flex-row">
							<div className="flex-1">
								<Input
									value={prompt}
									onChange={(e) => setPrompt(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === "Enter") startSession();
									}}
									placeholder={
										mode === "teach"
											? "What concept do you want to deeply understand?"
											: mode === "practice"
												? "What topic or skill do you want to drill?"
												: "What question or idea do you want to explore?"
									}
								/>
							</div>
							<Button color="primary" onClick={() => startSession()}>
								Start Session
								<ArrowRight className="size-4" />
							</Button>
						</div>

						<div className="flex flex-wrap items-center gap-1.5 pt-1">
							{STARTERS[mode].map((s) => (
								<button
									key={s}
									type="button"
									onClick={() => startSession(s)}
									className="rounded-md border border-border/60 bg-background px-2.5 py-1 text-[11px] text-muted-foreground transition-[transform,colors] duration-100 hover:bg-accent/50 hover:text-foreground active:scale-[0.98]"
								>
									{s}
								</button>
							))}
						</div>
					</div>

					<div className="space-y-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
								Recent Sessions ({visibleChats.length})
							</span>
							<div className="inline-flex rounded-md border border-border/70 bg-card p-0.5">
								{(["all", "teach", "practice"] as const).map((f) => (
									<button
										key={f}
										type="button"
										onClick={() => setSessionFilter(f)}
										className={cn(
											"rounded px-2.5 py-0.5 text-[11px] uppercase tracking-wider transition-colors",
											sessionFilter === f ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
										)}
									>
										{f}
									</button>
								))}
							</div>
						</div>
						{loading ? (
							<div className="h-24 animate-pulse rounded-xl bg-muted/40" />
						) : visibleChats.length === 0 ? (
							<EmptyMessage>
								<EmptyMessage.Title>No matching sessions yet</EmptyMessage.Title>
								<EmptyMessage.Description>Start a Teach, Practice, or Explore session above.</EmptyMessage.Description>
							</EmptyMessage>
						) : (
							<div className="grid gap-2.5 sm:grid-cols-2">
								{visibleChats.map((c) => (
									<Link
										key={c.id}
										href={`/chat/${c.id}`}
										className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card p-4 transition-[transform,colors] duration-100 hover:bg-accent/50 active:scale-[0.99]"
									>
										<div className="min-w-0 space-y-1">
											<div className="truncate text-sm font-medium text-foreground">{c.title}</div>
											<div className="font-mono text-[11px] text-muted-foreground">
												{timeAgo(c.updatedAt)}
											</div>
										</div>
										<Badge color={c.kind === "practice" ? "warning" : "info"}>
											{c.kind === "practice" ? "Practice" : "Teach"}
										</Badge>
									</Link>
								))}
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
