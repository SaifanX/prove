"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, FilePlus2, Network, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Textarea } from "@openai/apps-sdk-ui/components/Textarea";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { SegmentedControl } from "@openai/apps-sdk-ui/components/SegmentedControl";
import { GraphView } from "@/components/graph-view";
import type { SyncNote, SyncTopic } from "@/src/core";

interface KnowledgeNode {
	id: string;
	name: string;
	statement: string;
	createdAt: string;
}

interface KnowledgePayload {
	topics: SyncTopic[];
	notes: SyncNote[];
	nodes: KnowledgeNode[];
	chats: { id: string; title: string; updatedAt: string }[];
}

export default function KnowledgePage() {
	const router = useRouter();
	const [tab, setTab] = useState<"notes" | "graph">("notes");
	const [data, setData] = useState<KnowledgePayload>({ topics: [], notes: [], nodes: [], chats: [] });
	const [loading, setLoading] = useState(true);
	const [query, setQuery] = useState("");
	const [selectedTopicId, setSelectedTopicId] = useState<string>("all");
	const [newTopicName, setNewTopicName] = useState("");
	const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
	const [noteTitle, setNoteTitle] = useState("");
	const [noteContent, setNoteContent] = useState("");
	const [noteTopicId, setNoteTopicId] = useState<string>("");
	const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
	const [selectedNode, setSelectedNode] = useState<KnowledgeNode | null>(null);
	const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const load = useCallback(async () => {
		try {
			const res = await fetch("/api/knowledge", { cache: "no-store" });
			if (!res.ok) return;
			const json = (await res.json()) as KnowledgePayload;
			setData(json);
			if (!activeNoteId && json.notes.length > 0) {
				const first = json.notes[0]!;
				setActiveNoteId(first.id);
				setNoteTitle(first.title);
				setNoteContent(first.content);
				setNoteTopicId(first.topicId ?? "");
			}
		} finally {
			setLoading(false);
		}
	}, [activeNoteId]);

	useEffect(() => {
		void load();
	}, [load]);

	const openNote = (n: SyncNote) => {
		setActiveNoteId(n.id);
		setNoteTitle(n.title);
		setNoteContent(n.content);
		setNoteTopicId(n.topicId ?? "");
		setSaveStatus("saved");
	};

	const createTopic = async () => {
		if (!newTopicName.trim()) return;
		const res = await fetch("/api/knowledge", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "topic", name: newTopicName.trim() }),
		});
		if (res.ok) {
			setNewTopicName("");
			await load();
		}
	};

	const createNote = async () => {
		const res = await fetch("/api/knowledge", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "note",
				topicId: selectedTopicId !== "all" ? selectedTopicId : undefined,
				title: "Untitled Note",
				content: "",
			}),
		});
		const json = (await res.json().catch(() => ({}))) as { note?: SyncNote };
		if (json.note) {
			await load();
			openNote(json.note);
		}
	};

	const saveActiveNote = useCallback(async (id: string, title: string, content: string, topicId: string) => {
		setSaveStatus("saving");
		await fetch("/api/knowledge", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "note",
				id,
				topicId: topicId || undefined,
				title: title || "Untitled Note",
				content,
			}),
		});
		setSaveStatus("saved");
		void load();
	}, [load]);

	const scheduleAutosave = (nextTitle: string, nextContent: string, nextTopicId: string) => {
		if (!activeNoteId) return;
		setSaveStatus("saving");
		if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
		autosaveTimer.current = setTimeout(() => {
			void saveActiveNote(activeNoteId, nextTitle, nextContent, nextTopicId);
		}, 450);
	};

	const deleteNoteById = async (id: string) => {
		await fetch(`/api/knowledge?kind=note&id=${encodeURIComponent(id)}`, { method: "DELETE" });
		if (activeNoteId === id) {
			setActiveNoteId(null);
			setNoteTitle("");
			setNoteContent("");
		}
		await load();
	};

	const filteredNotes = useMemo(() => {
		const q = query.trim().toLowerCase();
		return data.notes.filter((n) => {
			if (selectedTopicId !== "all" && n.topicId !== selectedTopicId) return false;
			if (!q) return true;
			return n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q);
		});
	}, [data.notes, query, selectedTopicId]);

	const filteredNodes = useMemo(() => {
		const q = query.trim().toLowerCase();
		return data.nodes.filter((n) => !q || n.name.toLowerCase().includes(q) || n.statement.toLowerCase().includes(q));
	}, [data.nodes, query]);

	return (
		<div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-6 py-7">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-xl font-semibold tracking-tight text-foreground">Knowledge Workspace</h1>
					<p className="text-xs text-muted-foreground">
						Notes, topics, and connected concepts in one unified system.
					</p>
				</div>
				<div className="flex items-center gap-2">
					<SegmentedControl aria-label="Knowledge view" value={tab} onChange={(v) => setTab(v as "notes" | "graph")} size="sm">
						<SegmentedControl.Option value="notes">Notes &amp; Topics</SegmentedControl.Option>
						<SegmentedControl.Option value="graph">Knowledge Graph ({data.nodes.length})</SegmentedControl.Option>
					</SegmentedControl>
					<Button color="primary" size="sm" onClick={() => void createNote()}>
						<FilePlus2 className="size-3.5" />
						New Note
					</Button>
				</div>
			</div>

			{/* Search & Topics Filter Bar */}
			<div className="flex flex-wrap items-center gap-2">
				<div className="w-full sm:w-72">
					<Input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search notes or graph nodes…"
						aria-label="Search knowledge"
					/>
				</div>
				<div className="flex flex-wrap items-center gap-1.5 flex-1">
					<button
						type="button"
						onClick={() => setSelectedTopicId("all")}
						className={`rounded-md border px-2.5 py-1 text-xs ${
							selectedTopicId === "all" ? "border-foreground bg-accent text-foreground" : "border-border text-muted-foreground"
						}`}
					>
						All Topics
					</button>
					{data.topics.map((t) => (
						<button
							key={t.id}
							type="button"
							onClick={() => setSelectedTopicId(t.id)}
							className={`rounded-md border px-2.5 py-1 text-xs ${
								selectedTopicId === t.id ? "border-foreground bg-accent text-foreground" : "border-border text-muted-foreground"
							}`}
						>
							{t.name}
						</button>
					))}
				</div>
				<div className="flex items-center gap-1.5">
					<Input
						value={newTopicName}
						onChange={(e) => setNewTopicName(e.target.value)}
						placeholder="New topic…"
						className="w-36"
						size="sm"
					/>
					<Button size="sm" variant="outline" color="secondary" onClick={() => void createTopic()}>
						<Plus className="size-3.5" />
						Topic
					</Button>
				</div>
			</div>

			{tab === "notes" ? (
				<div className="grid gap-4 lg:grid-cols-12 min-h-[520px]">
					{/* Notes list */}
					<div className="lg:col-span-4 rounded-xl border border-border bg-card p-3 space-y-2 overflow-y-auto max-h-[640px]">
						<div className="px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
							Notes ({filteredNotes.length})
						</div>
						{loading ? (
							<div className="h-24 animate-pulse rounded-lg bg-muted/40" />
						) : filteredNotes.length === 0 ? (
							<EmptyMessage>
								<EmptyMessage.Title>Your knowledge starts here.</EmptyMessage.Title>
								<EmptyMessage.Description>Create your first note or save an explanation from Learn.</EmptyMessage.Description>
								<EmptyMessage.ActionRow>
									<Button size="sm" color="primary" onClick={() => void createNote()}>
										Create your first note
									</Button>
								</EmptyMessage.ActionRow>
							</EmptyMessage>
						) : (
							filteredNotes.map((n) => (
								<div
									key={n.id}
									onClick={() => openNote(n)}
									className={`cursor-pointer rounded-lg border p-3 transition-colors ${
										activeNoteId === n.id
											? "border-foreground bg-accent"
											: "border-border/60 bg-background hover:bg-accent/50"
									}`}
								>
									<div className="flex items-center justify-between gap-2">
										<span className="text-xs font-semibold text-foreground truncate">{n.title}</span>
										<button
											type="button"
											onClick={(e) => {
												e.stopPropagation();
												void deleteNoteById(n.id);
											}}
											aria-label={`Delete ${n.title}`}
											className="text-muted-foreground hover:text-destructive"
										>
											<Trash2 className="size-3.5" />
										</button>
									</div>
									<p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">
										{n.content || "Empty note"}
									</p>
								</div>
							))
						)}
					</div>

					{/* Note Editor */}
					<div className="lg:col-span-8 rounded-xl border border-border bg-card p-5 flex flex-col gap-3">
						{activeNoteId ? (
							<>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<div className="flex items-center gap-2">
										<select
											value={noteTopicId}
											onChange={(e) => {
												setNoteTopicId(e.target.value);
												scheduleAutosave(noteTitle, noteContent, e.target.value);
											}}
											className="rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground"
										>
											<option value="">No topic</option>
											{data.topics.map((t) => (
												<option key={t.id} value={t.id}>
													{t.name}
												</option>
											))}
										</select>
										<Badge color={saveStatus === "saving" ? "warning" : "success"}>
											{saveStatus === "saving" ? "Saving…" : "Saved"}
										</Badge>
									</div>
									<Button
										size="sm"
										variant="outline"
										color="secondary"
										onClick={() => router.push(`/chat/new?prompt=${encodeURIComponent(`Teach me and test my understanding of my note "${noteTitle}":\n\n${noteContent.slice(0, 1200)}`)}`)}
									>
										<Sparkles className="size-3.5" />
										Learn this note
									</Button>
								</div>
								<Input
									value={noteTitle}
									onChange={(e) => {
										setNoteTitle(e.target.value);
										scheduleAutosave(e.target.value, noteContent, noteTopicId);
									}}
									placeholder="Note title…"
								/>
								<Textarea
									value={noteContent}
									onChange={(e) => {
										setNoteContent(e.target.value);
										scheduleAutosave(noteTitle, e.target.value, noteTopicId);
									}}
									placeholder="Write structured Markdown and $LaTeX$ notes… Autosaves continuously."
									rows={16}
									className="flex-1 font-sans text-sm leading-relaxed"
								/>
							</>
						) : (
							<EmptyMessage>
								<EmptyMessage.Title>Select or create a note</EmptyMessage.Title>
								<EmptyMessage.Description>Notes support Markdown, LaTeX, topic linking, and AI study sessions.</EmptyMessage.Description>
							</EmptyMessage>
						)}
					</div>
				</div>
			) : (
				<div className="grid gap-4 lg:grid-cols-12">
					<div className="lg:col-span-8 rounded-xl border border-border bg-card overflow-hidden min-h-[540px]">
						<GraphView />
					</div>
					<div className="lg:col-span-4 rounded-xl border border-border bg-card p-4 space-y-3 max-h-[600px] overflow-y-auto">
						<div className="flex items-center justify-between">
							<span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
								Concepts ({filteredNodes.length})
							</span>
							<Network className="size-3.5 text-muted-foreground" />
						</div>
						{selectedNode ? (
							<div className="space-y-3 rounded-lg border border-border bg-background p-3.5">
								<div className="flex items-start justify-between gap-2">
									<h3 className="text-sm font-semibold text-foreground">{selectedNode.name}</h3>
									<Button size="xs" variant="ghost" color="secondary" onClick={() => setSelectedNode(null)}>
										All
									</Button>
								</div>
								<p className="text-xs text-muted-foreground leading-relaxed">{selectedNode.statement}</p>
								<div className="flex flex-wrap gap-2 pt-1">
									<Button
										size="xs"
										color="primary"
										onClick={() => router.push(`/chat/new?prompt=${encodeURIComponent(`Teach me "${selectedNode.name}": ${selectedNode.statement}`)}`)}
									>
										<Sparkles className="size-3" />
										Start learning
									</Button>
									<Button
										size="xs"
										variant="outline"
										color="secondary"
										onClick={async () => {
											const res = await fetch("/api/knowledge", {
												method: "POST",
												headers: { "Content-Type": "application/json" },
												body: JSON.stringify({
													kind: "note",
													title: selectedNode.name,
													content: selectedNode.statement,
													linkedNodeIds: [selectedNode.id],
												}),
											});
											const json = (await res.json().catch(() => ({}))) as { note?: SyncNote };
											if (json.note) {
												await load();
												setTab("notes");
												openNote(json.note);
											}
										}}
									>
										<BookOpen className="size-3" />
										Create note
									</Button>
								</div>
							</div>
						) : null}

						<div className="space-y-1.5">
							{filteredNodes.slice(0, 40).map((n) => (
								<button
									key={n.id}
									type="button"
									onClick={() => setSelectedNode(n)}
									className="w-full rounded-lg border border-border/60 bg-background p-2.5 text-left hover:bg-accent/50 transition-colors"
								>
									<div className="text-xs font-medium text-foreground truncate">{n.name}</div>
									<div className="text-[11px] text-muted-foreground line-clamp-2">{n.statement}</div>
								</button>
							))}
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
