"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Dumbbell, GraduationCap } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { SegmentedControl } from "@openai/apps-sdk-ui/components/SegmentedControl";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import type { SyncTopic } from "@/src/core";

interface ChatSummary {
	id: string;
	title: string;
	kind?: "teach" | "practice";
	updatedAt: string;
}

export default function LearnPage() {
	const router = useRouter();
	const [mode, setMode] = useState<"teach" | "practice" | "explore">("teach");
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

	const startSession = () => {
		const topic = topics.find((t) => t.id === topicId);
		const prefix =
			mode === "explore"
				? "[Explore mode — open-ended inquiry] "
				: mode === "practice"
					? ""
					: "";
		const topicCtx = topic ? `[Topic: ${topic.name}] ` : "";
		const finalPrompt = `${prefix}${topicCtx}${prompt.trim()}`.trim();
		const q = new URLSearchParams();
		if (mode === "practice") q.set("mode", "practice");
		if (finalPrompt) q.set("prompt", finalPrompt);
		router.push(`/chat/new?${q.toString()}`);
	};

	const modeDesc =
		mode === "teach"
			? "Progressive step-by-step explanations, worked examples, and diagnostic checks."
			: mode === "practice"
				? "Test your recall and reasoning with graded exercises and misconception repair."
				: "Investigate open-ended ideas, ask questions, and connect concepts across topics.";

	return (
		<div className="mx-auto w-full max-w-5xl px-6 py-8 space-y-6">
			<div className="space-y-1">
				<h1 className="text-xl font-semibold tracking-tight text-foreground">Learn</h1>
				<p className="text-xs text-muted-foreground">
					Choose a learning mode, attach a knowledge topic, and enter a focused session.
				</p>
			</div>

			<div className="rounded-xl border border-border bg-card p-5 space-y-4">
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

					{topics.length > 0 ? (
						<select
							value={topicId}
							onChange={(e) => setTopicId(e.target.value)}
							aria-label="Filter or attach knowledge topic"
							className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
						>
							<option value="">Any topic</option>
							{topics.map((t) => (
								<option key={t.id} value={t.id}>
									{t.name}
								</option>
							))}
						</select>
					) : null}
				</div>

				<p className="text-xs text-muted-foreground">{modeDesc}</p>

				<div className="flex flex-col sm:flex-row gap-2">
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
					<Button color="primary" onClick={startSession}>
						Start Session
						<ArrowRight className="size-4" />
					</Button>
				</div>
			</div>

			<div className="space-y-3">
				<div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
					Learning Sessions ({chats.length})
				</div>
				{loading ? (
					<div className="h-24 animate-pulse rounded-xl bg-muted/40" />
				) : chats.length === 0 ? (
					<EmptyMessage>
						<EmptyMessage.Title>No learning sessions yet</EmptyMessage.Title>
						<EmptyMessage.Description>Start a Teach, Practice, or Explore session above.</EmptyMessage.Description>
					</EmptyMessage>
				) : (
					<div className="grid gap-2.5 sm:grid-cols-2">
						{chats.map((c) => (
							<Link
								key={c.id}
								href={`/chat/${c.id}`}
								className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 hover:bg-accent/50 transition-colors"
							>
								<div className="min-w-0 space-y-1">
									<div className="text-sm font-medium text-foreground truncate">{c.title}</div>
									<div className="text-[11px] text-muted-foreground">
										Updated {new Date(c.updatedAt).toLocaleString()}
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
	);
}
