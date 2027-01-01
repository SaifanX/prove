import React, { useEffect, useState } from "react";
import {
	AccessibilityInfo,
	Animated,
	Easing,
	LayoutAnimation,
	Pressable,
	StyleSheet,
	Text,
	View,
} from "react-native";
import {
	AlertCircle,
	Check,
	ChevronDown,
	ChevronRight,
	KeyRound,
	Play,
	RefreshCw,
	Square,
	Trash2,
	Wrench,
} from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { haptic } from "../lib/haptics";
import type { AgentStepItem } from "../types";

function formatElapsed(ms: number): string {
	const totalSec = Math.max(0, Math.floor(ms / 1000));
	const m = Math.floor(totalSec / 60);
	const s = totalSec % 60;
	return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Assistant-UI `AgentStatus` element adapted natively for Prove Mobile.
 * Shows active live elapsed clock + monochrome state pill (running / complete / stopped / error).
 */
export const MobileAgentStatus = React.memo(function MobileAgentStatus({
	status,
	label,
	startedAt,
	completedAt,
}: {
	status: "running" | "complete" | "stopped" | "error";
	label?: string;
	startedAt?: number | null;
	completedAt?: number | null;
}) {
	const { theme } = useTheme();
	const [now, setNow] = useState(() => Date.now());
	const pulse = React.useRef(new Animated.Value(0.35)).current;

	useEffect(() => {
		if (status !== "running") {
			pulse.stopAnimation();
			return;
		}
		const loop = Animated.loop(
			Animated.sequence([
				Animated.timing(pulse, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
				Animated.timing(pulse, { toValue: 0.35, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
			]),
		);
		loop.start();
		const id = setInterval(() => setNow(Date.now()), 500);
		return () => {
			loop.stop();
			clearInterval(id);
		};
	}, [status, pulse]);

	const elapsed =
		startedAt != null
			? formatElapsed((status === "running" ? now : completedAt ?? now) - startedAt)
			: null;

	const borderColor =
		status === "error"
			? theme.error
			: status === "complete"
				? theme.success
				: theme.hairline;
	const defaultLabel =
		status === "running"
			? "Thinking"
			: status === "stopped"
				? "Stopped"
				: status === "error"
					? "Failed"
					: "Done";

	return (
		<View
			accessibilityRole="text"
			accessibilityLabel={`${label ?? defaultLabel}${elapsed ? `, ${elapsed}` : ""}`}
			style={[styles.statusPill, { backgroundColor: theme.surfaceAlt, borderColor }]}
		>
			{status === "running" ? (
				<Animated.View style={[styles.statusDot, { backgroundColor: theme.accent, opacity: pulse }]} />
			) : status === "complete" ? (
				<Check color={theme.success} size={11} />
			) : status === "stopped" ? (
				<Square color={theme.textMuted} size={9} />
			) : (
				<AlertCircle color={theme.error} size={11} />
			)}
			<Text
				numberOfLines={1}
				style={[
					styles.statusLabel,
					{ color: status === "error" ? theme.error : theme.text },
				]}
			>
				{label ?? defaultLabel}
			</Text>
			{elapsed ? (
				<Text style={[styles.statusTime, { color: theme.textMuted }]}>{elapsed}</Text>
			) : null}
		</View>
	);
});

/**
 * Assistant-UI `Reasoning` + `ToolTimeline` collapsible disclosure for Prove Mobile.
 */
export const MobileToolTimeline = React.memo(function MobileToolTimeline({
	steps,
	thinking,
	isStreaming,
	startedAt,
}: {
	steps: readonly AgentStepItem[];
	thinking?: string;
	isStreaming?: boolean;
	startedAt?: number | null;
}) {
	const { theme } = useTheme();
	const [open, setOpen] = useState(false);

	if (steps.length === 0 && !thinking?.trim()) return null;

	const activeStep = steps.find((s) => s.status === "active") ?? steps[steps.length - 1];
	const completedCount = steps.filter((s) => s.status !== "active").length;
	const headerTitle = isStreaming
		? activeStep?.label || "Thinking"
		: steps.length > 0
			? `Agent steps (${completedCount}/${steps.length})`
			: "Agent thinking";

	return (
		<View style={[styles.timelineBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
			<Pressable
				onPress={() => {
					haptic.select();
					LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
					setOpen((v) => !v);
				}}
				accessibilityRole="button"
				accessibilityState={{ expanded: open }}
				style={styles.timelineHeader}
			>
				<View style={styles.timelineLeft}>
					{open ? (
						<ChevronDown color={theme.textMuted} size={14} />
					) : (
						<ChevronRight color={theme.textMuted} size={14} />
					)}
					<Wrench color={isStreaming ? theme.accent : theme.textMuted} size={12} />
					<Text numberOfLines={1} style={[styles.timelineTitle, { color: theme.textMuted }]}>
						{headerTitle}
					</Text>
				</View>
				{isStreaming ? (
					<MobileAgentStatus status="running" label="Live" startedAt={startedAt} />
				) : null}
			</Pressable>

			{open ? (
				<View style={[styles.timelineBody, { borderTopColor: theme.hairline }]}>
					{steps.map((step, i) => {
						const dotColor =
							step.status === "error"
								? theme.error
								: step.status === "active"
									? theme.accent
									: theme.success;
						return (
							<View key={`${step.label}-${i}`} style={styles.stepRow}>
								<View style={[styles.stepDot, { backgroundColor: dotColor }]} />
								<View style={{ flex: 1 }}>
									<Text style={[styles.stepLabel, { color: theme.text }]}>{step.label}</Text>
									{step.detail ? (
										<Text style={[styles.stepDetail, { color: theme.textMuted }]}>{step.detail}</Text>
									) : null}
								</View>
							</View>
						);
					})}
					{thinking?.trim() ? (
						<Text
							selectable
							style={[
								styles.thinkingText,
								{
									color: theme.textMuted,
									borderTopWidth: steps.length > 0 ? 1 : 0,
									borderTopColor: theme.hairline,
									paddingTop: steps.length > 0 ? 8 : 0,
								},
							]}
						>
							{thinking.trim()}
						</Text>
					) : null}
				</View>
			) : null}
		</View>
	);
});

/**
 * Assistant-UI `StoppedRun` banner for interrupted turns with Continue / Discard actions.
 */
export const MobileStoppedRun = React.memo(function MobileStoppedRun({
	hasPartialText,
	onContinue,
	onDiscard,
}: {
	hasPartialText: boolean;
	onContinue: () => void;
	onDiscard: () => void;
}) {
	const { theme } = useTheme();
	return (
		<View
			accessibilityLiveRegion="polite"
			style={[styles.noticeCard, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
		>
			<View style={styles.noticeRow}>
				<Square color={theme.textMuted} size={13} />
				<Text style={[styles.noticeTitle, { color: theme.text }]}>
					Generation stopped{hasPartialText ? " (partial response above)" : ""}
				</Text>
			</View>
			<View style={styles.noticeActions}>
				<Pressable
					onPress={() => {
						haptic.medium();
						onContinue();
					}}
					style={[styles.primaryChip, { backgroundColor: theme.primaryBg }]}
				>
					<Play color={theme.primaryFg} size={12} />
					<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "700" }}>Continue</Text>
				</Pressable>
				<Pressable
					onPress={() => {
						haptic.select();
						onDiscard();
					}}
					style={[styles.secondaryChip, { borderColor: theme.hairline }]}
				>
					<Trash2 color={theme.textMuted} size={12} />
					<Text style={{ color: theme.textMuted, fontSize: 12 }}>Discard</Text>
				</Pressable>
			</View>
		</View>
	);
});

/**
 * Assistant-UI `ErrorState` banner with accessible live region + Retry / Fix Model-Key actions.
 */
export const MobileErrorState = React.memo(function MobileErrorState({
	message,
	onRetry,
	onOpenSettings,
}: {
	message: string;
	onRetry: () => void;
	onOpenSettings: () => void;
}) {
	const { theme } = useTheme();

	useEffect(() => {
		AccessibilityInfo.announceForAccessibility?.(`Response error: ${message}`);
	}, [message]);

	return (
		<View
			accessibilityLiveRegion="polite"
			style={[styles.noticeCard, { backgroundColor: theme.surface, borderColor: theme.error }]}
		>
			<View style={styles.noticeRow}>
				<AlertCircle color={theme.error} size={15} />
				<Text style={{ color: theme.error, fontSize: 13, lineHeight: 18, flex: 1 }}>{message}</Text>
			</View>
			<View style={styles.noticeActions}>
				<Pressable
					onPress={() => {
						haptic.medium();
						onRetry();
					}}
					style={[styles.primaryChip, { backgroundColor: theme.primaryBg }]}
				>
					<RefreshCw color={theme.primaryFg} size={12} />
					<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "700" }}>Retry</Text>
				</Pressable>
				<Pressable
					onPress={() => {
						haptic.select();
						onOpenSettings();
					}}
					style={[styles.secondaryChip, { borderColor: theme.hairline }]}
				>
					<KeyRound color={theme.text} size={12} />
					<Text style={{ color: theme.text, fontSize: 12 }}>Fix Model / Key</Text>
				</Pressable>
			</View>
		</View>
	);
});

const styles = StyleSheet.create({
	statusPill: {
		flexDirection: "row",
		alignItems: "center",
		gap: 5,
		borderWidth: 1,
		borderRadius: 999,
		paddingHorizontal: 8,
		paddingVertical: 3,
	},
	statusDot: { width: 6, height: 6, borderRadius: 3 },
	statusLabel: { fontSize: 10.5, fontWeight: "600", letterSpacing: 0.2 },
	statusTime: { fontSize: 10, fontVariant: ["tabular-nums"] },
	timelineBox: {
		borderWidth: 1,
		borderRadius: 11,
		marginBottom: 8,
		overflow: "hidden",
	},
	timelineHeader: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 10,
		paddingVertical: 9,
		minHeight: 40,
		gap: 8,
	},
	timelineLeft: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
	timelineTitle: { fontSize: 11.5, fontWeight: "600", flex: 1 },
	timelineBody: {
		borderTopWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 8,
		gap: 7,
	},
	stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
	stepDot: { width: 6, height: 6, borderRadius: 3, marginTop: 5 },
	stepLabel: { fontSize: 11.5, fontWeight: "600" },
	stepDetail: { fontSize: 11, lineHeight: 15 },
	thinkingText: { fontSize: 12, lineHeight: 18, fontStyle: "italic" },
	noticeCard: {
		borderWidth: 1,
		borderRadius: 12,
		padding: 12,
		marginTop: 6,
		gap: 10,
	},
	noticeRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
	noticeTitle: { fontSize: 12.5, fontWeight: "600", flex: 1 },
	noticeActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	primaryChip: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		borderRadius: 8,
		paddingHorizontal: 12,
		minHeight: 36,
		paddingVertical: 7,
	},
	secondaryChip: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 12,
		minHeight: 36,
		paddingVertical: 7,
	},
});
