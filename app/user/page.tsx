"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { ArrowLeft, Check, Copy, LogOut, RefreshCw, User } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ViewerPayload {
	authenticated: boolean;
	viewer: {
		userId: string;
		counts: {
			chats: number;
			nodes: number;
			flashcards: number;
		};
	} | null;
}

export default function UserPage() {
	const { signOut } = useAuthActions();
	const router = useRouter();
	const [loading, setLoading] = useState(true);
	const [data, setData] = useState<ViewerPayload | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [status, setStatus] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	const loadViewer = useCallback(async () => {
		setLoading(true);
		try {
			const res = await fetch("/api/convex-sync", { cache: "no-store" });
			const json = (await res.json()) as ViewerPayload;
			setData(json);
		} catch {
			setData({ authenticated: false, viewer: null });
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadViewer();
	}, [loadViewer]);

	const runSync = async () => {
		setSyncing(true);
		setStatus(null);
		try {
			const res = await fetch("/api/convex-sync", { method: "POST" });
			const json = (await res.json().catch(() => ({}))) as {
				error?: string;
				pushed?: { chats: number; nodes: number; flashcards: number };
				pulled?: { chats: number; nodes: number; flashcards: number };
			};
			if (!res.ok) {
				setStatus(json.error ?? "Cloud sync failed.");
				return;
			}
			const p = json.pushed ?? { chats: 0, nodes: 0, flashcards: 0 };
			const d = json.pulled ?? { chats: 0, nodes: 0, flashcards: 0 };
			setStatus(`Synced ↑${p.chats}/${p.nodes}/${p.flashcards} ↓${d.chats}/${d.nodes}/${d.flashcards}`);
			await loadViewer();
		} catch {
			setStatus("Could not reach Convex cloud sync.");
		} finally {
			setSyncing(false);
		}
	};

	const handleSignOut = async () => {
		await signOut();
		router.push("/signin");
		router.refresh();
	};

	const copyUserId = async () => {
		const id = data?.viewer?.userId;
		if (!id) return;
		await navigator.clipboard.writeText(id);
		setCopied(true);
		setTimeout(() => setCopied(false), 1500);
	};

	return (
		<main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-6 py-10">
			<div className="flex items-center justify-between gap-3">
				<Link
					href="/"
					className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
				>
					<ArrowLeft className="size-3.5" />
					Back to Prove
				</Link>
				<span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
					Convex Account
				</span>
			</div>

			<section className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-5">
				<div className="flex items-center gap-3">
					<div className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-muted text-foreground">
						<User className="size-5" />
					</div>
					<div className="min-w-0 flex-1">
						<h1 className="text-base font-semibold tracking-tight text-foreground">User Account</h1>
						<p className="text-xs text-muted-foreground">
							Your Convex cloud identity, synced data counts, and session controls.
						</p>
					</div>
				</div>

				{loading ? (
					<p className="text-xs text-muted-foreground">Loading account details…</p>
				) : !data?.authenticated || !data.viewer ? (
					<div className="space-y-3 rounded-lg border border-border/70 bg-muted/30 p-4">
						<p className="text-sm text-foreground">You are not signed in to a Convex account.</p>
						<div className="flex gap-2">
							<Button asChild size="sm">
								<Link href="/signin">Sign In</Link>
							</Button>
							<Button asChild size="sm" variant="outline">
								<Link href="/signup">Create Account</Link>
							</Button>
						</div>
					</div>
				) : (
					<>
						<div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-1.5">
							<div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
								Convex User ID
							</div>
							<div className="flex items-center justify-between gap-2">
								<code className="text-xs font-mono text-foreground break-all">
									{data.viewer.userId}
								</code>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => void copyUserId()}
									className="h-7 px-2 text-xs shrink-0"
								>
									{copied ? <Check className="size-3.5 mr-1" /> : <Copy className="size-3.5 mr-1" />}
									{copied ? "Copied" : "Copy"}
								</Button>
							</div>
						</div>

						<div className="grid grid-cols-3 gap-3">
							<div className="rounded-lg border border-border/70 bg-background p-3">
								<div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Chats</div>
								<div className="mt-1 text-lg font-semibold text-foreground">{data.viewer.counts.chats}</div>
							</div>
							<div className="rounded-lg border border-border/70 bg-background p-3">
								<div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Graph Nodes</div>
								<div className="mt-1 text-lg font-semibold text-foreground">{data.viewer.counts.nodes}</div>
							</div>
							<div className="rounded-lg border border-border/70 bg-background p-3">
								<div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Flashcards</div>
								<div className="mt-1 text-lg font-semibold text-foreground">{data.viewer.counts.flashcards}</div>
							</div>
						</div>

						{status ? (
							<p className="text-xs text-muted-foreground">{status}</p>
						) : null}

						<div className="flex flex-wrap items-center gap-2 pt-1">
							<Button size="sm" onClick={() => void runSync()} disabled={syncing}>
								<RefreshCw className={`size-3.5 mr-1.5 ${syncing ? "animate-spin" : ""}`} />
								{syncing ? "Syncing…" : "Sync Now"}
							</Button>
							<Button size="sm" variant="outline" onClick={() => void handleSignOut()}>
								<LogOut className="size-3.5 mr-1.5" />
								Sign Out
							</Button>
						</div>
					</>
				)}
			</section>
		</main>
	);
}
