import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Coffee, Dumbbell, Shield } from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import type { FocusActionBlock } from "../types";

export const FocusActionCard = React.memo(function FocusActionCard({
	action,
	disabled,
	onTrigger,
}: {
	action: FocusActionBlock;
	disabled?: boolean;
	onTrigger: (action: FocusActionBlock) => void;
}) {
	const { theme } = useTheme();

	const isBreak = action.action === "suggest_break";
	const isDrill = action.action === "suggest_drill";
	const Icon = isBreak ? Coffee : isDrill ? Dumbbell : Shield;
	const defaultLabel = isBreak
		? `Take ${action.minutes ?? 5}m Break`
		: isDrill
			? "Start Quick Drill"
			: `Lock Distractions (${action.minutes ?? 25}m)`;

	return (
		<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
			<View style={styles.topRow}>
				<Icon color={isBreak ? theme.textMuted : theme.accent} size={14} />
				<Text style={[styles.kicker, { color: theme.textMuted }]}>
					{isBreak ? "PACING CHECK" : isDrill ? "ACTIVE RECALL" : "FOCUS SHIELD"}
				</Text>
			</View>
			<Text style={{ color: theme.text, fontSize: 13, lineHeight: 18 }}>{action.reason}</Text>
			<Pressable
				disabled={disabled}
				onPress={() => {
					haptic.medium();
					onTrigger(action);
				}}
				style={[
					styles.btn,
					{
						backgroundColor: theme.primaryBg,
						opacity: disabled ? 0.55 : 1,
					},
				]}
			>
				<Icon color={theme.primaryFg} size={13} />
				<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "700" }}>
					{action.ctaLabel || defaultLabel}
				</Text>
			</Pressable>
		</View>
	);
});

const styles = StyleSheet.create({
	card: {
		borderWidth: 1,
		borderRadius: 12,
		padding: 12,
		marginTop: 8,
		gap: 8,
	},
	topRow: { flexDirection: "row", alignItems: "center", gap: 6 },
	kicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	btn: {
		flexDirection: "row",
		alignItems: "center",
		alignSelf: "flex-start",
		gap: 6,
		borderRadius: 8,
		paddingHorizontal: 12,
		paddingVertical: 8,
	},
});
