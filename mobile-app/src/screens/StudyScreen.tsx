import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Notifications from "expo-notifications";
import { Bell, Flame, Pause, Play, RotateCcw } from "lucide-react-native";
import { getMeta, getStudyActivityDates, setMeta } from "../db/store";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";

function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function StudyScreen() {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [dates, setDates] = useState<string[]>([]);
	const [restDays, setRestDays] = useState<string[]>([]);
	const [mode, setMode] = useState<"focus" | "break">("focus");
	const [seconds, setSeconds] = useState(25 * 60);
	const [running, setRunning] = useState(false);

	useEffect(() => {
		void (async () => {
			setDates(await getStudyActivityDates());
			const raw = await getMeta("rest_days");
			if (raw) setRestDays(JSON.parse(raw) as string[]);
		})();
	}, []);

	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => {
			setSeconds((s) => {
				if (s <= 1) {
					setRunning(false);
					const nextMode = mode === "focus" ? "break" : "focus";
					setMode(nextMode);
					dialog.toast(
						mode === "focus" ? "Focus block complete — take a break" : "Break over — ready to focus",
						"success",
					);
					return (nextMode === "focus" ? 25 : 5) * 60;
				}
				return s - 1;
			});
		}, 1000);
		return () => clearInterval(id);
	}, [running, mode, dialog]);

	const stats = useMemo(() => {
		const counts = new Map<string, number>();
		for (const iso of dates) {
			const d = new Date(iso);
			if (!Number.isNaN(d.getTime())) {
				const k = dateKey(d);
				counts.set(k, (counts.get(k) ?? 0) + 1);
			}
		}
		const restSet = new Set(restDays);
		const today = new Date();
		const cells: { key: string; count: number; rest: boolean }[] = [];
		for (let i = 83; i >= 0; i--) {
			const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
			const k = dateKey(d);
			cells.push({ key: k, count: counts.get(k) ?? 0, rest: restSet.has(k) });
		}
		let activeDays = 0;
		let longest = 0;
		let run = 0;
		for (const c of cells) {
			if (c.count > 0) activeDays += 1;
			if (c.count > 0 || c.rest) {
				run += 1;
				if (run > longest) longest = run;
			} else {
				run = 0;
			}
		}
		let streak = 0;
		for (let i = cells.length - 1; i >= 0; i--) {
			const c = cells[i]!;
			if (i === cells.length - 1 && c.count === 0 && !c.rest) continue;
			if (c.count > 0 || c.rest) streak += 1;
			else break;
		}
		const todayKey = dateKey(today);
		return { cells, streak, longest, activeDays, restToday: restSet.has(todayKey), todayKey };
	}, [dates, restDays]);

	const toggleRestToday = async () => {
		const next = stats.restToday
			? restDays.filter((d) => d !== stats.todayKey)
			: [...restDays, stats.todayKey];
		setRestDays(next);
		await setMeta("rest_days", JSON.stringify(next));
		dialog.toast(stats.restToday ? "Rest day removed" : "Rest day active — streak protected");
	};

	const switchMode = (next: "focus" | "break") => {
		setRunning(false);
		setMode(next);
		setSeconds((next === "focus" ? 25 : 5) * 60);
	};

	const scheduleReminder = async () => {
		const perm = await Notifications.requestPermissionsAsync();
		if (!perm.granted) {
			dialog.toast("Enable notifications in Android settings", "error");
			return;
		}
		await Notifications.cancelAllScheduledNotificationsAsync();
		await Notifications.scheduleNotificationAsync({
			content: {
				title: "LearnHarness Study Reminder",
				body:
					stats.streak > 1
						? `Keep your ${stats.streak}-day streak alive with a quick session.`
						: "Time for a quick study session — flashcards work offline.",
			},
			trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 19, minute: 0 },
		});
		dialog.toast("Daily reminder set for 7:00 PM", "success");
	};

	const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

	return (
		<ScrollView style={[styles.root, { backgroundColor: theme.background }]} contentContainerStyle={{ padding: 14, gap: 12 }}>
			<View style={styles.statGrid}>
				{[
					["CURRENT", stats.streak],
					["LONGEST", stats.longest],
					["ACTIVE DAYS", stats.activeDays],
				].map(([label, val]) => (
					<View key={String(label)} style={[styles.statBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.statNum, { color: theme.text }]}>{val}</Text>
						<Text style={[styles.statLabel, { color: theme.textMuted }]}>{label}</Text>
					</View>
				))}
			</View>

			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.rowBetween}>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
						<Flame color={stats.streak > 0 ? theme.warning : theme.textMuted} size={15} />
						<Text style={[styles.label, { color: theme.textMuted }]}>LAST 12 WEEKS</Text>
					</View>
					<Pressable
						style={[styles.restBtn, { borderColor: theme.border, backgroundColor: stats.restToday ? theme.surfaceAlt : "transparent" }]}
						onPress={() => void toggleRestToday()}
					>
						<Text style={[styles.restText, { color: theme.text }]}>
							{stats.restToday ? "Undo rest day" : "Rest day today"}
						</Text>
					</Pressable>
				</View>
				<View style={styles.grid}>
					{stats.cells.map((c) => (
						<View
							key={c.key}
							style={[
								styles.cell,
								{
									backgroundColor:
										c.count >= 3
											? theme.primaryBg
											: c.count >= 1
												? theme.textMuted
												: c.rest
													? `${theme.warning}88`
													: theme.surfaceAlt,
								},
							]}
						/>
					))}
				</View>
			</View>

			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.rowBetween}>
					<Text style={[styles.label, { color: theme.textMuted }]}>STUDY TIMER</Text>
					<View style={{ flexDirection: "row", gap: 4 }}>
						{(["focus", "break"] as const).map((m) => (
							<Pressable
								key={m}
								onPress={() => switchMode(m)}
								style={[
									styles.modeChip,
									mode === m && { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
								]}
							>
								<Text style={[styles.modeText, { color: mode === m ? theme.text : theme.textMuted }]}>
									{m === "focus" ? "Focus 25m" : "Break 5m"}
								</Text>
							</Pressable>
						))}
					</View>
				</View>
				<Text style={[styles.clock, { color: theme.text }]}>{clock}</Text>
				<View style={styles.timerRow}>
					<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => setRunning((r) => !r)}>
						{running ? <Pause color={theme.primaryFg} size={15} /> : <Play color={theme.primaryFg} size={15} />}
						<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
							{running ? "Pause" : "Start"}
						</Text>
					</Pressable>
					<Pressable
						style={[styles.resetBtn, { borderColor: theme.border }]}
						onPress={() => switchMode(mode)}
					>
						<RotateCcw color={theme.text} size={15} />
					</Pressable>
				</View>
			</View>

			<Pressable
				style={[styles.reminderBtn, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
				onPress={() => void scheduleReminder()}
			>
				<Bell color={theme.textMuted} size={16} />
				<Text style={{ color: theme.text, fontSize: 13, fontWeight: "500" }}>
					Schedule daily 7:00 PM reminder
				</Text>
			</Pressable>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	statGrid: { flexDirection: "row", gap: 8 },
	statBox: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 14, alignItems: "center", gap: 2 },
	statNum: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
	statLabel: { fontSize: 9, fontWeight: "600", letterSpacing: 1.0 },
	card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	label: { fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
	restBtn: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 5 },
	restText: { fontSize: 11, fontWeight: "500" },
	grid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
	cell: { width: 15, height: 15, borderRadius: 3 },
	modeChip: { borderWidth: 1, borderColor: "transparent", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
	modeText: { fontSize: 11, fontWeight: "500" },
	clock: { fontSize: 44, fontWeight: "700", textAlign: "center", fontVariant: ["tabular-nums"] },
	timerRow: { flexDirection: "row", gap: 8 },
	primaryBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 11, borderRadius: 8 },
	resetBtn: { width: 44, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	reminderBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingVertical: 13 },
});
