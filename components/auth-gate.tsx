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

	const isPublic =
		PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/companion");

	useEffect(() => {
		if (!isLoading && !isAuthenticated && !isPublic) {
			router.replace("/signin");
		}
		if (!isLoading && isAuthenticated && PUBLIC_PATHS.includes(pathname)) {
			router.replace("/");
		}
	}, [isLoading, isAuthenticated, isPublic, pathname, router]);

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

	if (isLoading || !isAuthenticated) {
		return (
			<div className="flex min-h-dvh w-full items-center justify-center bg-background">
				<p className="font-mono text-xs text-muted-foreground">Loading…</p>
			</div>
		);
	}

	return (
		<>
			{children}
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
