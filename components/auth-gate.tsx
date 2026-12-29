"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";

const PUBLIC_PATHS = ["/signin", "/signup"];

export function AuthGate({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const router = useRouter();
	const { isAuthenticated, isLoading } = useConvexAuth();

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
			void fetch("/api/convex-sync", { method: "POST" }).catch(() => {});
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

	return <>{children}</>;
}
