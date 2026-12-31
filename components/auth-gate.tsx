"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";

const PUBLIC_PATHS = ["/signin", "/signup"];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 2800): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetch(url, { ...init, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

export function AuthGate({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const router = useRouter();
	const { isAuthenticated, isLoading } = useConvexAuth();
	const { setSession } = useAuthActions();
	const [syncState, setSyncState] = useState<"idle" | "syncing" | "offline">("idle");
	const [refreshState, setRefreshState] = useState<"pending" | "restoring" | "none" | "offline">("pending");
	const [companionChecked, setCompanionChecked] = useState(false);
	const [companionAuthed, setCompanionAuthed] = useState(false);
	const hadAuthRef = useRef(false);

	const isPublic =
		PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/companion");

	useEffect(() => {
		if (isAuthenticated) {
			hadAuthRef.current = true;
			setRefreshState("none");
		}
	}, [isAuthenticated]);

	useEffect(() => {
		if (refreshState !== "restoring" || isAuthenticated) return;
		const fallback = setTimeout(() => setRefreshState("none"), 5000);
		return () => clearTimeout(fallback);
	}, [refreshState, isAuthenticated]);

	useEffect(() => {
		if (typeof window !== "undefined") {
			const params = new URLSearchParams(window.location.search);
			if (params.get("companion") === "1") {
				try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
			}
		}
	}, []);

	// Immediately verify paired companion cookie on mount in parallel so mobile
	// WebViews / LAN browsers admit cleanly without waiting on external Convex WS.
	useEffect(() => {
		if (isPublic || isAuthenticated) {
			setCompanionChecked(true);
			return;
		}
		let cancelled = false;
		fetchWithTimeout("/api/companion/session", { cache: "no-store" }, 3000)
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
	}, [isAuthenticated, isPublic]);

	// Recover session from the httpOnly refresh cookie whenever client auth
	// drops or boots without a local token (e.g., server restarted or port changed).
	useEffect(() => {
		if (isLoading || isAuthenticated || companionAuthed) return;
		let cancelled = false;
		let retryTimer: ReturnType<typeof setTimeout> | null = null;

		const tryRefresh = async () => {
			try {
				const res = await fetchWithTimeout(
					"/auth/refresh",
					{
						method: "POST",
						headers: { "content-type": "application/json" },
						body: "{}",
						cache: "no-store",
					},
					2800,
				);
				if (cancelled) return;
				if (res.status === 401 || res.status === 403) {
					setRefreshState("none");
					return;
				}
				if (!res.ok) {
					setRefreshState("offline");
					retryTimer = setTimeout(tryRefresh, 3000);
					return;
				}
				const data = (await res.json().catch(() => null)) as {
					tokens?: { accessToken: string } | null;
				} | null;
				if (cancelled) return;
				if (data?.tokens?.accessToken) {
					setRefreshState("restoring");
					await setSession(data.tokens as Parameters<typeof setSession>[0]);
					return;
				}
				setRefreshState("none");
			} catch {
				if (cancelled) return;
				setRefreshState("offline");
				retryTimer = setTimeout(tryRefresh, 3000);
			}
		};

		setRefreshState("pending");
		void tryRefresh();
		const onRecover = () => {
			if (!cancelled) void tryRefresh();
		};
		window.addEventListener("online", onRecover);
		window.addEventListener("focus", onRecover);
		return () => {
			cancelled = true;
			if (retryTimer) clearTimeout(retryTimer);
			window.removeEventListener("online", onRecover);
			window.removeEventListener("focus", onRecover);
		};
	}, [isLoading, isAuthenticated, companionAuthed, setSession]);

	const admitted = isAuthenticated || companionAuthed;

	useEffect(() => {
		if (isPublic) {
			if (!isLoading && isAuthenticated && PUBLIC_PATHS.includes(pathname)) {
				router.replace("/");
			}
			return;
		}
		if (admitted) return;
		if (isLoading || refreshState === "pending" || refreshState === "restoring" || refreshState === "offline") return;
		if (companionChecked && !admitted) {
			router.replace("/signin");
		}
	}, [isLoading, refreshState, companionChecked, admitted, isAuthenticated, isPublic, pathname, router]);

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

	if (!admitted && (refreshState === "offline" || (hadAuthRef.current && refreshState === "pending"))) {
		return (
			<div className="flex min-h-dvh w-full flex-col items-center justify-center gap-2 bg-background">
				<p className="font-mono text-xs text-muted-foreground">Reconnecting to Prove server…</p>
			</div>
		);
	}

	if (!admitted) {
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
