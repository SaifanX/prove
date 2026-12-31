"use client";

import type { ReactNode } from "react";
import { Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AppsSdkDesktopAction {
	label: string;
	onClick: () => void;
	variant?: "primary" | "secondary";
	disabled?: boolean;
}

/**
 * OpenAI Apps SDK-aligned Inline Card for Desktop:
 * - Lightweight, single-purpose widget embedded in conversation
 * - Header with icon, title, and optional Expand trigger
 * - Auto-fit content (no nested scrolling)
 * - Up to 2 bottom actions (1 primary CTA + 1 optional secondary CTA)
 */
export function AppsSdkInlineCard({
	title,
	subtitle,
	icon,
	onExpand,
	actions,
	className,
	children,
}: {
	title: string;
	subtitle?: string;
	icon?: ReactNode;
	onExpand?: () => void;
	actions?: AppsSdkDesktopAction[];
	className?: string;
	children: ReactNode;
}) {
	const cappedActions = (actions ?? []).slice(0, 2);

	return (
		<div
			className={cn(
				"rounded-xl border border-border bg-card text-card-foreground shadow-xs overflow-hidden my-2",
				className,
			)}
		>
			<div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border/60">
				<div className="flex items-center gap-2 min-w-0">
					{icon ? (
						<span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
							{icon}
						</span>
					) : null}
					<div className="min-w-0">
						<div className="text-xs font-semibold truncate">{title}</div>
						{subtitle ? (
							<div className="text-[11px] text-muted-foreground truncate">{subtitle}</div>
						) : null}
					</div>
				</div>
				{onExpand ? (
					<button
						type="button"
						onClick={onExpand}
						aria-label={`Expand ${title}`}
						className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
					>
						<Maximize2 className="h-3.5 w-3.5" />
					</button>
				) : null}
			</div>

			<div className="p-3.5">{children}</div>

			{cappedActions.length > 0 ? (
				<div className="flex items-center gap-2 px-3.5 py-2.5 border-t border-border/60 bg-muted/20">
					{cappedActions.map((act, idx) => {
						const isPrimary = act.variant === "primary" || (act.variant === undefined && idx === 0);
						return (
							<button
								key={act.label}
								type="button"
								onClick={act.onClick}
								disabled={act.disabled}
								className={cn(
									"flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
									isPrimary
										? "bg-primary text-primary-foreground hover:bg-primary/90"
										: "border border-border bg-background text-foreground hover:bg-muted",
								)}
							>
								{act.label}
							</button>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
