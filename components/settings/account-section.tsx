"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { Button } from "@/components/ui/button";
import { SettingsGroup, SettingsRow } from "./controls.tsx";

export function AccountSection() {
	const { signOut } = useAuthActions();
	const router = useRouter();
	const [syncing, setSyncing] = useState(false);
	const [status, setStatus] = useState<string | null>(null);

	const runSync = async () => {
		setSyncing(true);
		setStatus(null);
		try {
			const res = await fetch("/api/convex-sync", { method: "POST" });
			const data = (await res.json().catch(() => ({}))) as {
				error?: string;
				pushed?: { chats: number; nodes: number; flashcards: number };
				pulled?: { chats: number; nodes: number; flashcards: number };
			};
			if (!res.ok) {
				setStatus(data.error ?? "Cloud sync failed.");
				return;
			}
			const p = data.pushed ?? { chats: 0, nodes: 0, flashcards: 0 };
			const d = data.pulled ?? { chats: 0, nodes: 0, flashcards: 0 };
			setStatus(`Synced ↑${p.chats}/${p.nodes}/${p.flashcards} ↓${d.chats}/${d.nodes}/${d.flashcards}`);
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

	return (
		<SettingsGroup label="Account & Cloud Sync">
			<SettingsRow
				label="Convex Cloud Sync"
				hint={
					<span className="break-words">
						{status ?? "Push local lessons, graph nodes, and flashcards to your account and pull updates from mobile."}
					</span>
				}
			>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						onClick={() => void runSync()}
						disabled={syncing}
						className="transition-[transform,opacity] duration-100 active:scale-[0.97]"
					>
						{syncing ? "Syncing…" : "Sync Now"}
					</Button>
					<Button
						size="sm"
						variant="outline"
						asChild
						className="transition-[transform,opacity] duration-100 active:scale-[0.97]"
					>
						<Link href="/user">User Page</Link>
					</Button>
					<Button
						size="sm"
						variant="outline"
						onClick={async () => {
							await fetch("/api/onboarding", {
								method: "POST",
								headers: { "Content-Type": "application/json" },
								body: JSON.stringify({ completed: false, currentStep: 0 }),
							});
							window.location.href = "/";
						}}
						className="transition-[transform,opacity] duration-100 active:scale-[0.97]"
					>
						Replay Onboarding
					</Button>
					<Button
						size="sm"
						variant="outline"
						onClick={() => void handleSignOut()}
						className="transition-[transform,opacity] duration-100 active:scale-[0.97]"
					>
						Sign Out
					</Button>
				</div>
			</SettingsRow>
		</SettingsGroup>
	);
}
