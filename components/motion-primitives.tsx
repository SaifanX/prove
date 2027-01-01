"use client";

import type { ReactNode } from "react";
import { Animate } from "@openai/apps-sdk-ui/components/Transition";

export const MOTION_DURATION = {
	fast: 140,
	normal: 220,
	slow: 320,
} as const;

/** Presence entrance powered by @openai/apps-sdk-ui's Animate primitive. */
export function FadeSlideIn({
	children,
	delay = 0,
	y = 8,
	className,
}: {
	children: ReactNode;
	delay?: number;
	y?: number;
	className?: string;
}) {
	return (
		<Animate
			className={className}
			initial={{ opacity: 0, y }}
			enter={{ opacity: 1, y: 0, duration: MOTION_DURATION.normal, delay }}
			exit={{ opacity: 0, y: -4, duration: MOTION_DURATION.fast }}
			transitionPosition="static"
		>
			<div key="fade-slide-content">{children}</div>
		</Animate>
	);
}

/** Restrained state-crossfade wrapper powered by @openai/apps-sdk-ui Animate. */
export function StepTransition({
	stepKey,
	children,
	className,
}: {
	stepKey: string | number;
	children: ReactNode;
	className?: string;
}) {
	return (
		<Animate
			className={className}
			initial={{ opacity: 0, y: 6 }}
			enter={{ opacity: 1, y: 0, duration: MOTION_DURATION.fast }}
			exit={{ opacity: 0, y: -4, duration: MOTION_DURATION.fast }}
			transitionPosition="static"
		>
			<div key={String(stepKey)}>{children}</div>
		</Animate>
	);
}
