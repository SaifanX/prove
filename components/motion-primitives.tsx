"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

export const MOTION_DURATION = {
	fast: 0.14,
	normal: 0.22,
	slow: 0.32,
} as const;

export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

/** Subtle transform+opacity entrance respecting prefers-reduced-motion. */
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
	const reduce = useReducedMotion();
	if (reduce) return <div className={className}>{children}</div>;
	return (
		<motion.div
			initial={{ opacity: 0, y }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: MOTION_DURATION.normal, delay, ease: MOTION_EASE }}
			className={className}
		>
			{children}
		</motion.div>
	);
}

/** Restrained state-crossfade wrapper for tab/step transitions. */
export function StepTransition({
	stepKey,
	children,
	className,
}: {
	stepKey: string | number;
	children: ReactNode;
	className?: string;
}) {
	const reduce = useReducedMotion();
	if (reduce) return <div className={className}>{children}</div>;
	return (
		<motion.div
			key={stepKey}
			initial={{ opacity: 0, y: 6 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: MOTION_DURATION.fast, ease: MOTION_EASE }}
			className={className}
		>
			{children}
		</motion.div>
	);
}
