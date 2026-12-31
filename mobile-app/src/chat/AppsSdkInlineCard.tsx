import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Maximize2 } from "lucide-react-native";
import { useTheme } from "../theme/themes";

export interface AppsSdkCardAction {
	label: string;
	onPress: () => void;
	variant?: "primary" | "secondary";
	disabled?: boolean;
}

/**
 * OpenAI Apps SDK-aligned Inline Card for Android:
 * - Single-purpose header (icon + title + optional Expand trigger)
 * - Auto-fitting content (no nested scrolling)
 * - Up to 2 bottom actions (1 primary CTA + 1 optional secondary CTA)
 */
export function AppsSdkInlineCard({
	title,
	subtitle,
	icon,
	onExpand,
	actions,
	children,
}: {
	title: string;
	subtitle?: string;
	icon?: React.ReactNode;
	onExpand?: () => void;
	actions?: AppsSdkCardAction[];
	children: React.ReactNode;
}) {
	const { theme } = useTheme();
	const cappedActions = (actions ?? []).slice(0, 2);

	return (
		<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
			<View style={[styles.header, { borderBottomColor: theme.hairline }]}>
				<View style={styles.headerLeft}>
					{icon ? <View style={styles.iconWrap}>{icon}</View> : null}
					<View style={styles.titleWrap}>
						<Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
							{title}
						</Text>
						{subtitle ? (
							<Text style={[styles.subtitle, { color: theme.textMuted }]} numberOfLines={1}>
								{subtitle}
							</Text>
						) : null}
					</View>
				</View>
				{onExpand ? (
					<Pressable
						onPress={onExpand}
						style={[styles.expandBtn, { backgroundColor: theme.surfaceAlt }]}
						hitSlop={8}
						accessibilityRole="button"
						accessibilityLabel={`Expand ${title}`}
					>
						<Maximize2 color={theme.textMuted} size={13} />
					</Pressable>
				) : null}
			</View>

			<View style={styles.body}>{children}</View>

			{cappedActions.length > 0 ? (
				<View style={[styles.footer, { borderTopColor: theme.hairline }]}>
					{cappedActions.map((act, idx) => {
						const isPrimary = act.variant === "primary" || (act.variant === undefined && idx === 0);
						return (
							<Pressable
								key={act.label}
								onPress={act.onPress}
								disabled={act.disabled}
								style={[
									styles.actionBtn,
									isPrimary
										? { backgroundColor: theme.primaryBg }
										: { backgroundColor: theme.surfaceAlt, borderColor: theme.hairline, borderWidth: 1 },
									act.disabled && { opacity: 0.5 },
								]}
								accessibilityRole="button"
								accessibilityLabel={act.label}
							>
								<Text
									style={[
										styles.actionText,
										{ color: isPrimary ? theme.primaryFg : theme.text },
									]}
									numberOfLines={1}
								>
									{act.label}
								</Text>
							</Pressable>
						);
					})}
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderRadius: 14,
		borderWidth: 1,
		overflow: "hidden",
		marginVertical: 4,
	},
	header: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 12,
		paddingVertical: 9,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	headerLeft: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		flex: 1,
	},
	iconWrap: {
		width: 22,
		height: 22,
		borderRadius: 6,
		alignItems: "center",
		justifyContent: "center",
	},
	titleWrap: {
		flex: 1,
		gap: 1,
	},
	title: {
		fontSize: 12,
		fontWeight: "600",
	},
	subtitle: {
		fontSize: 10,
	},
	expandBtn: {
		width: 26,
		height: 26,
		borderRadius: 7,
		alignItems: "center",
		justifyContent: "center",
		marginLeft: 8,
	},
	body: {
		padding: 12,
	},
	footer: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		paddingHorizontal: 12,
		paddingVertical: 9,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	actionBtn: {
		flex: 1,
		paddingVertical: 8,
		paddingHorizontal: 12,
		borderRadius: 9,
		alignItems: "center",
		justifyContent: "center",
	},
	actionText: {
		fontSize: 12,
		fontWeight: "600",
	},
});
