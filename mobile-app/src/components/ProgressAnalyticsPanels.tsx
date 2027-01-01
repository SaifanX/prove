import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
	AlertTriangle,
	ArrowRight,
	Brain,
	Clock,
	Flame,
	Layers,
	Shield,
	TrendingDown,
	TrendingUp,
} from "lucide-react-native";
import { haptic } from "../lib/haptics";
import type { LearningAnalyticsSummary, PatternInsight } from "../lib/learning-analytics";
import { useTheme } from "../theme/themes";

export function ProgressAnalyticsPanels({
	analytics,
	onInsightAction,
	onPracticeDeck,
}: {
	analytics: LearningAnalyticsSummary;
	onInsightAction: (kind: NonNullable<PatternInsight["ctaKind"]>) => void;
	onPracticeDeck: (deck: string) => void;
}) {
	const { theme } = useTheme();
	const maxWindowLoad = Math.max(
		1,
		...analytics.peakWindows.map((w) => w.minutes + w.actions * 2),
	);
	const mixTotal = Math.max(1, analytics.modeMix.total);

	const calVerdictColor =
		analytics.calibration.verdict === "Overconfident"
			? theme.error
			: analytics.calibration.verdict === "Calibrated"
				? theme.success
				: theme.textMuted;

	return (
		<View style={{ gap: 18 }}>
			{/* Actionable Coaching Insights */}
			{analytics.insights.length > 0 && (
				<View style={{ gap: 10 }}>
					<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>KEY INSIGHTS</Text>
					{analytics.insights.map((ins) => (
						<View
							key={ins.id}
							style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
						>
							<Text style={[styles.cardTitle, { color: theme.text }]}>{ins.title}</Text>
							<Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 17 }}>
								{ins.detail}
							</Text>
							{ins.ctaKind && ins.ctaLabel ? (
								<Pressable
									onPress={() => {
										haptic.tap();
										onInsightAction(ins.ctaKind!);
									}}
									style={[styles.ctaBtn, { backgroundColor: theme.primaryBg }]}
								>
									<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "700" }}>
										{ins.ctaLabel}
									</Text>
									<ArrowRight color={theme.primaryFg} size={13} />
								</Pressable>
							) : null}
						</View>
					))}
				</View>
			)}

			{/* Study Time & Focus Velocity */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Clock color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>STUDY VELOCITY (7D)</Text>
					</View>
					{analytics.weekDeltaPct !== null ? (
						<View style={styles.rowCenter}>
							{analytics.weekDeltaPct >= 0 ? (
								<TrendingUp color={theme.success} size={13} />
							) : (
								<TrendingDown color={theme.error} size={13} />
							)}
							<Text
								style={{
									color: analytics.weekDeltaPct >= 0 ? theme.success : theme.error,
									fontSize: 11,
									fontWeight: "700",
									fontVariant: ["tabular-nums"],
								}}
							>
								{analytics.weekDeltaPct >= 0 ? `+${analytics.weekDeltaPct}%` : `${analytics.weekDeltaPct}%`} vs prev 7d
							</Text>
						</View>
					) : null}
				</View>

				<View style={styles.metricRow}>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>{analytics.todayMinutes}m</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>TODAY</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>{analytics.weekMinutes}m</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>LAST 7D</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>
							{analytics.focusResilience.completedBlocks}
						</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>BLOCKS</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text
							style={[
								styles.metricVal,
								{ color: analytics.focusResilience.appLeavesToday > 0 ? theme.warning : theme.success },
							]}
						>
							{analytics.focusResilience.appLeavesToday}
						</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>LEAVES</Text>
					</View>
				</View>
			</View>

			{/* Peak Study Windows */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Flame color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>PEAK FOCUS WINDOWS</Text>
					</View>
					<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>
						{analytics.bestWindowLabel ?? "No data yet"}
					</Text>
				</View>

				<View style={styles.barsChart}>
					{analytics.peakWindows.map((w) => {
						const load = w.minutes + w.actions * 2;
						const pct = Math.max(8, Math.round((load / maxWindowLoad) * 100));
						const isPeak = analytics.bestWindowLabel?.startsWith(w.label);
						return (
							<View key={w.id} style={styles.barCol}>
								<Text style={[styles.barTopNum, { color: theme.textMuted }]}>
									{w.minutes > 0 ? `${w.minutes}m` : `${w.actions}`}
								</Text>
								<View style={[styles.barTrack, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
									<View
										style={[
											styles.barFill,
											{
												height: `${load === 0 ? 4 : pct}%`,
												backgroundColor: isPeak ? theme.primaryBg : theme.textMuted,
											},
										]}
									/>
								</View>
								<Text style={[styles.barLbl, { color: isPeak ? theme.text : theme.textMuted }]}>
									{w.label}
								</Text>
								<Text style={{ fontSize: 9, color: theme.textMuted }}>
									{w.accuracyPct !== null ? `${w.accuracyPct}% acc` : w.hoursRange}
								</Text>
							</View>
						);
					})}
				</View>
			</View>

			{/* Confidence Calibration Matrix */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Brain color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>CONFIDENCE CALIBRATION</Text>
					</View>
					<Text style={{ color: calVerdictColor, fontSize: 11, fontWeight: "700" }}>
						{analytics.calibration.verdict}
					</Text>
				</View>

				{analytics.calibration.total === 0 ? (
					<Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 17 }}>
						Answer questions using the Confidence Slider to map calibrated mastery vs overconfidence gaps.
					</Text>
				) : (
					<View style={{ gap: 8 }}>
						{analytics.calibration.buckets.map((b) => (
							<View key={b.label} style={{ gap: 4 }}>
								<View style={styles.rowBetween}>
									<Text style={{ color: theme.text, fontSize: 12, fontWeight: "500" }}>{b.label}</Text>
									<Text style={{ color: theme.textMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
										{b.total > 0 ? `${b.correct}/${b.total} (${b.accuracyPct}%)` : "—"}
									</Text>
								</View>
								<View style={[styles.horizTrack, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
									<View
										style={[
											styles.horizFill,
											{
												width: `${b.accuracyPct ?? 0}%`,
												backgroundColor:
													b.label.startsWith("High") && (b.accuracyPct ?? 100) < 65
														? theme.error
														: theme.primaryBg,
											},
										]}
									/>
								</View>
							</View>
						))}
					</View>
				)}
			</View>

			{/* Study Mode Mix */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Layers color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>STUDY MODE BALANCE</Text>
					</View>
					<Text style={{ color: theme.textMuted, fontSize: 11 }}>{analytics.modeMix.total} actions</Text>
				</View>

				<View style={[styles.stackedBar, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
					<View
						style={{
							flex: Math.max(0.01, analytics.modeMix.teachTurns / mixTotal),
							backgroundColor: theme.primaryBg,
						}}
					/>
					<View
						style={{
							flex: Math.max(0.01, analytics.modeMix.practiceTurns / mixTotal),
							backgroundColor: theme.accent,
						}}
					/>
					<View
						style={{
							flex: Math.max(0.01, analytics.modeMix.reviewCount / mixTotal),
							backgroundColor: theme.success,
						}}
					/>
				</View>

				<View style={styles.legendRow}>
					<Text style={{ color: theme.text, fontSize: 11 }}>Teach {analytics.modeMix.teachTurns}</Text>
					<Text style={{ color: theme.accent, fontSize: 11 }}>Practice {analytics.modeMix.practiceTurns}</Text>
					<Text style={{ color: theme.success, fontSize: 11 }}>Review {analytics.modeMix.reviewCount}</Text>
					<Text style={{ color: theme.textMuted, fontSize: 11 }}>Focus {analytics.modeMix.focusBlocks}</Text>
				</View>
			</View>

			{/* Retention & Struggling Areas */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Shield color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>MEMORY & GRAPH HEALTH</Text>
					</View>
					<Text style={{ color: theme.textMuted, fontSize: 11 }}>
						{analytics.graphHealth.connectedRatioPct}% linked
					</Text>
				</View>

				<View style={styles.metricRow}>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>{analytics.retention.masteredCount}</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>MASTERED</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>{analytics.retention.dueCount}</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>DUE</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text
							style={[
								styles.metricVal,
								{ color: analytics.retention.leechCount > 0 ? theme.warning : theme.text },
							]}
						>
							{analytics.retention.leechCount}
						</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>LEECHES</Text>
					</View>
					<View style={[styles.metricCell, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<Text style={[styles.metricVal, { color: theme.text }]}>{analytics.graphHealth.nodeCount}</Text>
						<Text style={[styles.metricLbl, { color: theme.textMuted }]}>NODES</Text>
					</View>
				</View>

				{analytics.retention.weakestDecks.length > 0 && (
					<View style={{ gap: 6, marginTop: 4 }}>
						<Text style={{ fontSize: 11, fontWeight: "600", color: theme.textMuted }}>
							NEEDS ATTENTION BY DECK
						</Text>
						{analytics.retention.weakestDecks.map((d) => (
							<Pressable
								key={d.deck}
								onPress={() => {
									haptic.select();
									onPracticeDeck(d.deck);
								}}
								style={[styles.weakRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
							>
								<AlertTriangle color={d.leechCount > 0 ? theme.warning : theme.textMuted} size={13} />
								<Text style={{ flex: 1, color: theme.text, fontSize: 12, fontWeight: "600" }} numberOfLines={1}>
									{d.deck}
								</Text>
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>
									{d.dueCount} due{d.leechCount > 0 ? ` · ${d.leechCount} leech` : ""}
								</Text>
							</Pressable>
						))}
					</View>
				)}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	sectionKicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
	cardTitle: { fontSize: 14, fontWeight: "700", lineHeight: 19 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	rowCenter: { flexDirection: "row", alignItems: "center", gap: 6 },
	ctaBtn: {
		flexDirection: "row",
		alignItems: "center",
		alignSelf: "flex-start",
		gap: 6,
		borderRadius: 8,
		paddingHorizontal: 12,
		paddingVertical: 8,
	},
	metricRow: { flexDirection: "row", gap: 6 },
	metricCell: {
		flex: 1,
		borderWidth: 1,
		borderRadius: 10,
		paddingVertical: 10,
		alignItems: "center",
		gap: 2,
	},
	metricVal: { fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
	metricLbl: { fontSize: 9, fontWeight: "600", letterSpacing: 0.7 },
	barsChart: { flexDirection: "row", gap: 10, alignItems: "flex-end", paddingTop: 4 },
	barCol: { flex: 1, alignItems: "center", gap: 4 },
	barTopNum: { fontSize: 10, fontWeight: "600", fontVariant: ["tabular-nums"] },
	barTrack: {
		width: "100%",
		height: 76,
		borderWidth: 1,
		borderRadius: 8,
		justifyContent: "flex-end",
		overflow: "hidden",
		padding: 3,
	},
	barFill: { width: "100%", borderRadius: 5 },
	barLbl: { fontSize: 11, fontWeight: "600" },
	horizTrack: { height: 7, borderWidth: 1, borderRadius: 99, overflow: "hidden" },
	horizFill: { height: "100%", borderRadius: 99 },
	stackedBar: {
		height: 10,
		borderWidth: 1,
		borderRadius: 99,
		overflow: "hidden",
		flexDirection: "row",
		gap: 2,
	},
	legendRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
	weakRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		borderWidth: 1,
		borderRadius: 9,
		paddingHorizontal: 10,
		paddingVertical: 8,
	},
});
