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
