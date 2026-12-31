"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";

const PUBLIC_PATHS = ["/signin", "/signup"];

export function AuthGate({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const router = useRouter();
	const { isAuthenticated, isLoading } = useConvexAuth();
	const [syncState, setSyncState] = useState<"idle" | "syncing" | "offline">("idle");
	const [companionChecked, setCompanionChecked] = useState(false);
	const [companionAuthed, setCompanionAuthed] = useState(false);

	const isPublic =
		PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/companion");

	useEffect(() => {
		if (typeof window !== "undefined") {
			const params = new URLSearchParams(window.location.search);
			if (params.get("companion") === "1") {
				try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
			}
		}
	}, []);

	useEffect(() => {
		if (isPublic || isAuthenticated) {
			setCompanionChecked(true);
			return;
		}
		if (isLoading) return;
		let cancelled = false;
		fetch("/api/companion/session", { cache: "no-store" })
			.then(async (res) => {
				if (cancelled) return;
				if (res.ok) {
					setCompanionAuthed(true);
					try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
				} else {
					setCompanionAuthed(false);
				}
			})
			.catch(() => {
				if (!cancelled) setCompanionAuthed(false);
			})
			.finally(() => {
				if (!cancelled) setCompanionChecked(true);
			});
		return () => { cancelled = true; };
	}, [isLoading, isAuthenticated, isPublic]);

	const admitted = isAuthenticated || companionAuthed;

	useEffect(() => {
		if (!isLoading && companionChecked && !admitted && !isPublic) {
			router.replace("/signin");
		}
		if (!isLoading && isAuthenticated && PUBLIC_PATHS.includes(pathname)) {
			router.replace("/");
		}
	}, [isLoading, companionChecked, admitted, isAuthenticated, isPublic, pathname, router]);

	// Silent background Convex cloud sync on launch + every 90s while signed in
	useEffect(() => {
		if (!isAuthenticated || isPublic) return;
		const syncOnce = () => {
			setSyncState("syncing");
			fetch("/api/convex-sync", { method: "POST" })
				.then((res) => setSyncState(res.ok ? "idle" : "offline"))
				.catch(() => setSyncState("offline"));
		};
		syncOnce();
		const id = setInterval(syncOnce, 90_000);
		return () => clearInterval(id);
	}, [isAuthenticated, isPublic]);

	if (isPublic) return <>{children}</>;

	if (isLoading || (!admitted && !companionChecked) || !admitted) {
		return (
			<div className="flex min-h-dvh w-full items-center justify-center bg-background">
				<p className="font-mono text-xs text-muted-foreground">Loading…</p>
			</div>
		);
	}

	return (
		<>
			{children}
			{companionAuthed && !isAuthenticated && (
				<div
					role="status"
					className="pointer-events-none fixed bottom-3 left-3 z-40 rounded-full border border-emerald-500/40 bg-card/90 px-2.5 py-1 font-mono text-[10px] text-emerald-400 shadow-sm backdrop-blur"
				>
					Remote Session
				</div>
			)}
			{syncState !== "idle" && (
				<div
					role="status"
					className="pointer-events-none fixed bottom-3 right-3 z-50 rounded-full border border-border bg-card px-2.5 py-1 font-mono text-[10px] text-muted-foreground shadow-sm"
				>
					{syncState === "syncing" ? "Syncing…" : "Offline"}
				</div>
			)}
		</>
	);
}
