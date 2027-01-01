"use client";

import { useEffect, useState } from "react";
import { AlertCircleIcon, CheckIcon, KeyRoundIcon, PlayIcon, RotateCcwIcon, SquareIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function formatElapsed(ms: number): string {
	const sec = Math.max(0, Math.floor(ms / 1000));
	const m = Math.floor(sec / 60);
	const s = sec % 60;
	return `${m}:${String(s).padStart(2, "0")}`;
}

export interface ProveAgentStatusProps {
	status: "running" | "complete" | "stopped" | "error";
	label?: string;
	startedAt?: number | null;
	className?: string;
}

/**
 * Assistant-UI `AgentStatus` pill for Desktop TopBar / active sessions.
 * Displays live tabular-nums timer and subtle monochrome indicator.
 */
export function ProveAgentStatus({
	status,
	label,
	startedAt,
	className,
}: ProveAgentStatusProps) {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		if (status !== "running") return;
		const id = window.setInterval(() => setNow(Date.now()), 500);
		return () => window.clearInterval(id);
	}, [status]);

	const elapsed = startedAt ? formatElapsed(now - startedAt) : null;
	const text =
		label ??
		(status === "running"
			? "Thinking"
			: status === "stopped"
				? "Stopped"
				: status === "error"
					? "Failed"
					: "Done");

	return (
		<span
			data-testid="agent-status-pill"
			data-status={status}
			className={cn(
				"lh-no-drag inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-ui text-[11px] font-medium tracking-wide transition-opacity duration-150",
				status === "error"
					? "border-destructive/50 bg-destructive/10 text-destructive"
					: "border-border/80 bg-card text-muted-foreground",
				className,
			)}
		>
			{status === "running" ? (
				<span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
			) : status === "complete" ? (
				<CheckIcon className="size-3 text-foreground" aria-hidden />
			) : status === "stopped" ? (
				<SquareIcon className="size-2.5 text-muted-foreground" aria-hidden />
			) : (
				<AlertCircleIcon className="size-3 text-destructive" aria-hidden />
			)}
			<span>{text}</span>
			{elapsed ? <span className="tabular-nums text-[10px] opacity-80">{elapsed}</span> : null}
		</span>
	);
}

/**
 * Assistant-UI `StoppedRun` banner shown when the user interrupts generation cleanly.
 */
export function ProveStoppedRun({
	onContinue,
	onDismiss,
}: {
	onContinue?: () => void;
	onDismiss: () => void;
}) {
	return (
		<div
			role="status"
			data-testid="stopped-run-banner"
			className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 font-ui text-xs text-muted-foreground animate-in fade-in-0 duration-150"
		>
			<span className="inline-flex items-center gap-2 text-foreground">
				<SquareIcon className="size-3 text-muted-foreground" aria-hidden />
				<span>Generation stopped before completion.</span>
			</span>
			<div className="flex items-center gap-2">
				{onContinue ? (
					<Button variant="outline" size="xs" onClick={onContinue} className="gap-1.5">
						<PlayIcon className="size-3" aria-hidden />
						Continue
					</Button>
				) : null}
				<Button variant="ghost" size="xs" onClick={onDismiss} className="gap-1.5 text-muted-foreground">
					<Trash2Icon className="size-3" aria-hidden />
					Dismiss
				</Button>
			</div>
		</div>
	);
}

/**
 * Assistant-UI `ErrorState` banner preserving `data-testid="retry-failed-turn"` and accessible alert role.
 */
export function ProveErrorState({
	message,
	retryable,
	onRetry,
	onOpenSetup,
}: {
	message: string;
	retryable: boolean;
	onRetry: () => void;
	onOpenSetup?: () => void;
}) {
	return (
		<div
			role="alert"
			data-testid="error-state-banner"
			className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground animate-in fade-in-0 duration-150"
		>
			<div className="flex min-w-0 flex-1 items-center gap-2">
				<AlertCircleIcon className="size-4 shrink-0 text-destructive" aria-hidden />
				<span className="truncate">Something went wrong: {message}</span>
			</div>
			<div className="flex items-center gap-2">
				{retryable ? (
					<Button
						variant="outline"
						size="xs"
						data-testid="retry-failed-turn"
						onClick={onRetry}
						className="gap-1.5"
					>
						<RotateCcwIcon className="size-3" aria-hidden />
						Retry
					</Button>
				) : null}
				{onOpenSetup ? (
					<Button variant="ghost" size="xs" onClick={onOpenSetup} className="gap-1.5 text-muted-foreground">
						<KeyRoundIcon className="size-3" aria-hidden />
						Fix Model / Key
					</Button>
				) : null}
			</div>
		</div>
	);
}
