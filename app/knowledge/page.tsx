"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Check, Columns2, Eye, FilePlus2, Layers, Network, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Textarea } from "@openai/apps-sdk-ui/components/Textarea";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { EmptyMessage } from "@openai/apps-sdk-ui/components/EmptyMessage";
import { SegmentedControl } from "@openai/apps-sdk-ui/components/SegmentedControl";
import { GraphView } from "@/components/graph-view";
import { HostMarkdown } from "@/components/host-markdown";
import { SidebarToggle } from "@/components/sidebar";
import { cn } from "@/lib/utils";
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
	const [editorMode, setEditorMode] = useState<"edit" | "split" | "preview">("split");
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
	const [cardToast, setCardToast] = useState<string | null>(null);
	const [selectedNode, setSelectedNode] = useState<KnowledgeNode | null>(null);
	const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const showToast = useCallback((msg: string) => {
		setCardToast(msg);
		setTimeout(() => setCardToast((cur) => (cur === msg ? null : cur)), 2400);
	}, []);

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
			setEditorMode("edit");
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

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && activeNoteId) {
				e.preventDefault();
				if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
				void saveActiveNote(activeNoteId, noteTitle, noteContent, noteTopicId);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [activeNoteId, noteTitle, noteContent, noteTopicId, saveActiveNote]);

	const deleteNoteById = async (id: string) => {
		await fetch(`/api/knowledge?kind=note&id=${encodeURIComponent(id)}`, { method: "DELETE" });
		if (activeNoteId === id) {
			setActiveNoteId(null);
			setNoteTitle("");
			setNoteContent("");
		}
		await load();
	};

	const makeFlashcard = async (deck: string, front: string, back: string, source?: { sourceNoteId?: string; sourceNodeId?: string }) => {
		const res = await fetch("/api/flashcards", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				card: {
					deck: deck.trim() || "General",
					front: front.trim() || "Untitled Concept",
					back: back.trim().slice(0, 1200) || "Add an explanation in Review.",
					...(source?.sourceNoteId ? { sourceNoteId: source.sourceNoteId } : {}),
					...(source?.sourceNodeId ? { sourceNodeId: source.sourceNodeId } : {}),
				},
			}),
		});
		if (res.ok) showToast("Flashcard saved to Review");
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

	const wordCount = useMemo(() => {
		const t = noteContent.trim();
		return t ? t.split(/\s+/).length : 0;
	}, [noteContent]);

	return (
		<div className="flex h-dvh flex-col overflow-hidden bg-background">
			<header className="lh-drag flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 sm:px-6">
				<div className="flex min-w-0 items-center gap-3">
					<SidebarToggle />
					<div className="min-w-0">
						<h1 className="truncate text-base font-semibold tracking-tight text-foreground">Knowledge</h1>
						<p className="truncate text-[11px] text-muted-foreground">
							Notes, topics, and concept graph · Markdown &amp; LaTeX ready
						</p>
					</div>
				</div>
				<div className="lh-no-drag flex shrink-0 items-center gap-2">
					{cardToast ? (
						<span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-foreground">
							<Check className="size-3" />
							{cardToast}
						</span>
					) : null}
					<SegmentedControl aria-label="Knowledge view" value={tab} onChange={(v) => setTab(v as "notes" | "graph")} size="sm">
						<SegmentedControl.Option value="notes">Notes ({data.notes.length})</SegmentedControl.Option>
						<SegmentedControl.Option value="graph">Graph ({data.nodes.length})</SegmentedControl.Option>
					</SegmentedControl>
					<Button color="primary" size="sm" onClick={() => void createNote()}>
						<FilePlus2 className="size-3.5" />
						New Note
					</Button>
				</div>
			</header>

			<div className="flex-1 overflow-y-auto">
				<div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5 sm:px-6">
					{/* Search & Topics Filter Bar */}
					<div className="flex flex-wrap items-center gap-2">
						<div className="w-full sm:w-64">
							<Input
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder="Search notes or concepts…"
								aria-label="Search knowledge"
								size="sm"
							/>
						</div>
						<div className="flex flex-1 flex-wrap items-center gap-1.5">
							<button
								type="button"
								onClick={() => setSelectedTopicId("all")}
								className={cn(
									"rounded-md border px-2.5 py-1 text-xs transition-[transform,colors] duration-100 active:scale-[0.98]",
									selectedTopicId === "all"
										? "border-foreground/60 bg-accent text-foreground"
										: "border-border/70 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
								)}
							>
								All Topics
							</button>
							{data.topics.map((t) => (
								<button
									key={t.id}
									type="button"
									onClick={() => setSelectedTopicId(t.id)}
									className={cn(
										"rounded-md border px-2.5 py-1 text-xs transition-[transform,colors] duration-100 active:scale-[0.98]",
										selectedTopicId === t.id
											? "border-foreground/60 bg-accent text-foreground"
											: "border-border/70 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
									)}
								>
									{t.name}
								</button>
							))}
						</div>
						<div className="flex items-center gap-1.5">
							<Input
								value={newTopicName}
								onChange={(e) => setNewTopicName(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter") void createTopic();
								}}
								placeholder="New topic…"
								className="w-32"
								size="sm"
							/>
							<Button size="sm" variant="outline" color="secondary" onClick={() => void createTopic()}>
								<Plus className="size-3.5" />
								Topic
							</Button>
						</div>
					</div>

					{tab === "notes" ? (
						<div className="grid min-h-[540px] gap-4 lg:grid-cols-12">
							{/* Notes list */}
							<div className="max-h-[680px] space-y-2 overflow-y-auto rounded-xl border border-border/70 bg-card p-3 lg:col-span-4">
								<div className="flex items-center justify-between px-1">
									<span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
										Notes ({filteredNotes.length})
									</span>
								</div>
								{loading ? (
									<div className="h-24 animate-pulse rounded-lg bg-muted/40" />
								) : filteredNotes.length === 0 ? (
									<EmptyMessage>
										<EmptyMessage.Title>No notes here yet.</EmptyMessage.Title>
										<EmptyMessage.Description>Create a note or save a concept from the graph.</EmptyMessage.Description>
										<EmptyMessage.ActionRow>
											<Button size="sm" color="primary" onClick={() => void createNote()}>
												New Note
											</Button>
										</EmptyMessage.ActionRow>
									</EmptyMessage>
								) : (
									filteredNotes.map((n) => {
										const topic = data.topics.find((t) => t.id === n.topicId);
										return (
											<div
												key={n.id}
												onClick={() => openNote(n)}
												className={cn(
													"cursor-pointer rounded-lg border p-3 transition-colors",
													activeNoteId === n.id
														? "border-foreground/50 bg-accent"
														: "border-border/60 bg-background hover:bg-accent/40",
												)}
											>
												<div className="flex items-center justify-between gap-2">
													<span className="truncate text-xs font-semibold text-foreground">{n.title}</span>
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
												<p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
													{n.content || "Empty note"}
												</p>
												{topic ? (
													<div className="mt-2">
														<span className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
															{topic.name}
														</span>
													</div>
												) : null}
											</div>
										);
									})
								)}
							</div>

							{/* Note Editor with Edit | Split | Preview */}
							<div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-5 lg:col-span-8">
								{activeNoteId ? (
									<>
										<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
											<div className="flex flex-wrap items-center gap-1.5">
												<Badge color={saveStatus === "saving" ? "warning" : "success"}>
													{saveStatus === "saving" ? "Saving…" : "Saved"}
												</Badge>
												<span className="font-mono text-[10px] tabular-nums text-muted-foreground">
													{wordCount} words · {noteContent.length} chars
												</span>
											</div>
											<div className="flex flex-wrap items-center gap-1.5">
												<div className="inline-flex rounded-md border border-border/70 bg-background p-0.5">
													{([
														["edit", Pencil, "Edit"],
														["split", Columns2, "Split"],
														["preview", Eye, "Preview"],
													] as const).map(([m, Icon, label]) => (
														<button
															key={m}
															type="button"
															onClick={() => setEditorMode(m)}
															className={cn(
																"inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors",
																editorMode === m ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
															)}
														>
															<Icon className="size-3" />
															{label}
														</button>
													))}
												</div>
												<Button
													size="xs"
													variant="outline"
													color="secondary"
													onClick={() => {
														const topic = data.topics.find((t) => t.id === noteTopicId);
														void makeFlashcard(topic?.name || "Notes", noteTitle, noteContent, { sourceNoteId: activeNoteId });
													}}
												>
													<Layers className="size-3" />
													Card
												</Button>
												<Button
													size="xs"
													variant="outline"
													color="secondary"
													onClick={() =>
														router.push(
															`/chat/new?prompt=${encodeURIComponent(
																`Teach me and test my understanding of my note "${noteTitle}":\n\n${noteContent.slice(0, 1200)}`,
															)}`,
														)
													}
												>
													<Sparkles className="size-3" />
													Learn
												</Button>
											</div>
										</div>

										<Input
											value={noteTitle}
											onChange={(e) => {
												setNoteTitle(e.target.value);
												scheduleAutosave(e.target.value, noteContent, noteTopicId);
											}}
											placeholder="Note title…"
										/>

										{data.topics.length > 0 ? (
											<div className="flex flex-wrap items-center gap-1.5">
												<span className="font-mono text-[10px] uppercase text-muted-foreground">Topic:</span>
												<button
													type="button"
													onClick={() => {
														setNoteTopicId("");
														scheduleAutosave(noteTitle, noteContent, "");
													}}
													className={cn(
														"rounded border px-2 py-0.5 text-[11px]",
														!noteTopicId ? "border-foreground/60 bg-accent text-foreground" : "border-border/70 text-muted-foreground",
													)}
												>
													None
												</button>
												{data.topics.map((t) => (
													<button
														key={t.id}
														type="button"
														onClick={() => {
															setNoteTopicId(t.id);
															scheduleAutosave(noteTitle, noteContent, t.id);
														}}
														className={cn(
															"rounded border px-2 py-0.5 text-[11px]",
															noteTopicId === t.id ? "border-foreground/60 bg-accent text-foreground" : "border-border/70 text-muted-foreground",
														)}
													>
														{t.name}
													</button>
												))}
											</div>
										) : null}

										<div className={cn("grid flex-1 gap-3", editorMode === "split" ? "md:grid-cols-2" : "grid-cols-1")}>
											{editorMode !== "preview" ? (
												<Textarea
													value={noteContent}
													onChange={(e) => {
														setNoteContent(e.target.value);
														scheduleAutosave(noteTitle, e.target.value, noteTopicId);
													}}
													placeholder="Write Markdown and $LaTeX$ notes… (Ctrl/Cmd+S to save now)"
													rows={16}
													className="min-h-[340px] font-mono text-xs leading-relaxed"
												/>
											) : null}
											{editorMode !== "edit" ? (
												<div className="min-h-[340px] overflow-y-auto rounded-lg border border-border/60 bg-background p-4 text-sm leading-relaxed">
													{noteContent.trim() ? (
														<HostMarkdown text={noteContent} />
													) : (
														<p className="text-xs text-muted-foreground">Preview appears here as you type Markdown or $LaTeX$.</p>
													)}
												</div>
											) : null}
										</div>
									</>
								) : (
									<EmptyMessage>
										<EmptyMessage.Title>Select or create a note</EmptyMessage.Title>
										<EmptyMessage.Description>
											Notes support live Markdown, LaTeX math, topic tagging, and 1-click flashcard creation.
										</EmptyMessage.Description>
									</EmptyMessage>
								)}
							</div>
						</div>
					) : (
						<div className="grid gap-4 lg:grid-cols-12">
							<div className="min-h-[540px] overflow-hidden rounded-xl border border-border/70 bg-card lg:col-span-8">
								<GraphView />
							</div>
							<div className="max-h-[600px] space-y-3 overflow-y-auto rounded-xl border border-border/70 bg-card p-4 lg:col-span-4">
								<div className="flex items-center justify-between">
									<span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
										Concepts ({filteredNodes.length})
									</span>
									<Network className="size-3.5 text-muted-foreground" />
								</div>
								{selectedNode ? (
									<div className="space-y-3 rounded-lg border border-border/70 bg-background p-3.5">
										<div className="flex items-start justify-between gap-2">
											<h3 className="text-sm font-semibold text-foreground">{selectedNode.name}</h3>
											<Button size="xs" variant="ghost" color="secondary" onClick={() => setSelectedNode(null)}>
												All
											</Button>
										</div>
										<div className="text-xs leading-relaxed text-muted-foreground">
											<HostMarkdown text={selectedNode.statement} />
										</div>
										<div className="flex flex-wrap gap-2 pt-1">
											<Button
												size="xs"
												color="primary"
												onClick={() =>
													router.push(`/chat/new?prompt=${encodeURIComponent(`Teach me "${selectedNode.name}": ${selectedNode.statement}`)}`)
												}
											>
												<Sparkles className="size-3" />
												Learn
											</Button>
											<Button
												size="xs"
												variant="outline"
												color="secondary"
												onClick={() =>
													void makeFlashcard("Graph", selectedNode.name, selectedNode.statement, { sourceNodeId: selectedNode.id })
												}
											>
												<Layers className="size-3" />
												Card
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
												Note
											</Button>
										</div>
									</div>
								) : null}

								<div className="space-y-1.5">
									{filteredNodes.slice(0, 60).map((n) => (
										<button
											key={n.id}
											type="button"
											onClick={() => setSelectedNode(n)}
											className={cn(
												"w-full rounded-lg border p-2.5 text-left transition-colors",
												selectedNode?.id === n.id
													? "border-foreground/50 bg-accent"
													: "border-border/60 bg-background hover:bg-accent/50",
											)}
										>
											<div className="truncate text-xs font-medium text-foreground">{n.name}</div>
											<div className="line-clamp-2 text-[11px] text-muted-foreground">{n.statement}</div>
										</button>
									))}
								</div>
							</div>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
