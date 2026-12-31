"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import type { SyncOnboardingState } from "@/src/core";

export function OnboardingGate() {
	const pathname = usePathname();
	const [state, setState] = useState<SyncOnboardingState | null>(null);
	const [dismissed, setDismissed] = useState(false);

	const skipRoute =
		pathname === "/signin" ||
		pathname === "/signup" ||
		pathname.startsWith("/companion");

	useEffect(() => {
		if (skipRoute) return;
		let cancelled = false;
		void fetch("/api/onboarding", { cache: "no-store" })
			.then((r) => (r.ok ? (r.json() as Promise<SyncOnboardingState>) : null))
			.then((data) => {
				if (!cancelled && data) setState(data);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [skipRoute]);

	if (skipRoute || dismissed || !state || state.completed) return null;

	return (
		<OnboardingFlow
			initialState={state}
			onComplete={() => {
				setDismissed(true);
				setState((prev) => (prev ? { ...prev, completed: true } : prev));
			}}
		/>
	);
}
