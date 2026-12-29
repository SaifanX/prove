import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Notifications from "expo-notifications";
import { Bell, Flame, Pause, Play, RotateCcw } from "lucide-react-native";
import { getMeta, getStudyActivityDates, logStudyEvent, setMeta } from "../db/store";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { TYPE } from "../theme/typography";
import { useDialog } from "../components/DialogProvider";

type TimerPreset = "sprint5" | "focus25" | "break5";

const PRESET_SECONDS: Record<TimerPreset, number> = {
	sprint5: 5 * 60,
	focus25: 25 * 60,
	break5: 5 * 60,
};

function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function StudyScreen({ onStudyChange }: { onStudyChange?: () => void }) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [dates, setDates] = useState<string[]>([]);
	const [restDays, setRestDays] = useState<string[]>([]);
	const [preset, setPreset] = useState<TimerPreset>("focus25");
	const [customMinutes, setCustomMinutes] = useState(25);
	const [remainingSec, setRemainingSec] = useState(PRESET_SECONDS.focus25);
	const [endAtMs, setEndAtMs] = useState<number | null>(null);
	const [remHour, setRemHour] = useState(19);
	const [remMinute, setRemMinute] = useState(0);
	const [remEnabled, setRemEnabled] = useState(false);
	const notifIdRef = useRef<string | null>(null);
	const running = endAtMs !== null;

	const loadData = useCallback(async () => {
		const [activity, restRaw, focusRaw, remRaw] = await Promise.all([
			getStudyActivityDates(),
			getMeta("rest_days"),
			getMeta("focus_dates"),
			getMeta("reminder_config"),
		]);
		let focusDates: string[] = [];
		try { if (focusRaw) focusDates = JSON.parse(focusRaw) as string[]; } catch { /* ignore */ }
		setDates([...activity, ...focusDates]);
		if (restRaw) {
			try { setRestDays(JSON.parse(restRaw) as string[]); } catch { /* ignore */ }
		}
		if (remRaw) {
			try {
				const rc = JSON.parse(remRaw) as { hour?: number; minute?: number; enabled?: boolean };
				if (typeof rc.hour === "number") setRemHour(rc.hour);
				if (typeof rc.minute === "number") setRemMinute(rc.minute);
				if (typeof rc.enabled === "boolean") setRemEnabled(rc.enabled);
			} catch { /* ignore */ }
		}
	}, []);

	useEffect(() => {
		void loadData();
	}, [loadData]);

	const cancelNotif = async () => {
		if (notifIdRef.current) {
			await Notifications.cancelScheduledNotificationAsync(notifIdRef.current).catch(() => {});
			notifIdRef.current = null;
		}
	};

	const logFocusSession = useCallback(async (finishedPreset: TimerPreset) => {
		if (finishedPreset === "break5") {
			dialog.toast("Break finished — ready to focus", "info");
			return;
		}
		const nowIso = new Date().toISOString();
		const raw = await getMeta("focus_dates");
		let list: string[] = [];
		try { if (raw) list = JSON.parse(raw) as string[]; } catch { /* ignore */ }
		const next = [...list, nowIso].slice(-500);
		await setMeta("focus_dates", JSON.stringify(next));
		await logStudyEvent("focus");
		await loadData();
		onStudyChange?.();
		dialog.toast("Focus block logged to your streak", "success");
	}, [dialog, loadData, onStudyChange]);

	// Wall-clock timer that stays accurate across screen lock and app switches
	useEffect(() => {
		if (!endAtMs) return;
		const tick = () => {
			const left = Math.ceil((endAtMs - Date.now()) / 1000);
			if (left <= 0) {
				setEndAtMs(null);
				setRemainingSec(PRESET_SECONDS[preset]);
				void logFocusSession(preset);
			} else {
				setRemainingSec(left);
			}
		};
		tick();
		const id = setInterval(tick, 500);
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "active") tick();
		});
		return () => {
			clearInterval(id);
			sub.remove();
		};
	}, [endAtMs, preset, logFocusSession]);

	const toggleTimer = async () => {
		if (running) {
			setRemainingSec(Math.max(0, Math.ceil((endAtMs! - Date.now()) / 1000)));
			setEndAtMs(null);
			await cancelNotif();
			return;
		}
		const target = Date.now() + Math.max(1, remainingSec) * 1000;
		setEndAtMs(target);
		await cancelNotif();
		try {
			notifIdRef.current = await Notifications.scheduleNotificationAsync({
				content: {
					title: preset === "break5" ? "Break over" : "Focus block complete",
					body: preset === "break5" ? "Ready for your next block." : "Logged to your LearnHarness streak.",
				},
				trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(target) },
			});
		} catch { /* notification optional if permission denied */ }
	};

	const selectPreset = async (next: TimerPreset) => {
		haptic.select();
		await cancelNotif();
		setEndAtMs(null);
		setPreset(next);
		setCustomMinutes(Math.round(PRESET_SECONDS[next] / 60));
		setRemainingSec(PRESET_SECONDS[next]);
	};

	const adjustMinutes = async (delta: number) => {
		if (running) return;
		haptic.tap();
		const nextMin = Math.min(180, Math.max(1, customMinutes + delta));
		setCustomMinutes(nextMin);
		setRemainingSec(nextMin * 60);
	};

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
		// True 12 vertical columns × 7 days
		const weeks: { key: string; count: number; rest: boolean }[][] = [];
		for (let i = 0; i < cells.length; i += 7) {
			weeks.push(cells.slice(i, i + 7));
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
		return { weeks, streak, longest, activeDays, restToday: restSet.has(todayKey), todayKey };
	}, [dates, restDays]);

	const toggleRestToday = async () => {
		const next = stats.restToday
			? restDays.filter((d) => d !== stats.todayKey)
			: [...restDays, stats.todayKey];
		setRestDays(next);
		await setMeta("rest_days", JSON.stringify(next));
		onStudyChange?.();
		dialog.toast(stats.restToday ? "Rest day removed" : "Rest day active — streak protected");
	};

	const formatReminderTime = (h: number, m: number) => {
		const ampm = h >= 12 ? "PM" : "AM";
		const hh = h % 12 === 0 ? 12 : h % 12;
		return `${hh}:${String(m).padStart(2, "0")} ${ampm}`;
	};

	const saveReminder = async (hour: number, minute: number, enabled: boolean) => {
		const prevId = await getMeta("reminder_notif_id");
		if (prevId) {
			await Notifications.cancelScheduledNotificationAsync(prevId).catch(() => {});
		}
		if (!enabled) {
			setRemEnabled(false);
			await setMeta("reminder_config", JSON.stringify({ hour, minute, enabled: false }));
			await setMeta("reminder_notif_id", "");
			dialog.toast("Daily reminder turned off");
			return;
		}
		const perm = await Notifications.requestPermissionsAsync();
		if (!perm.granted) {
			dialog.toast("Enable notifications in Android settings", "error");
			return;
		}
		const id = await Notifications.scheduleNotificationAsync({
			content: {
				title: "LearnHarness Study Reminder",
				body:
					stats.streak > 1
						? `Keep your ${stats.streak}-day streak alive with a quick 5m sprint.`
						: "Time for a quick study session — flashcards work offline.",
			},
			trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
		});
		setRemHour(hour);
		setRemMinute(minute);
		setRemEnabled(true);
		await setMeta("reminder_config", JSON.stringify({ hour, minute, enabled: true }));
		await setMeta("reminder_notif_id", id);
		dialog.toast(`Daily reminder set for ${formatReminderTime(hour, minute)}`, "success");
	};

	const clock = `${String(Math.floor(remainingSec / 60)).padStart(2, "0")}:${String(remainingSec % 60).padStart(2, "0")}`;

	return (
		<ScrollView style={[styles.root, { backgroundColor: theme.background }]} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 20, gap: 28 }}>
			{/* Bare poster-scale timer section (no card box) */}
			<View style={{ gap: 14, paddingBottom: 24, borderBottomWidth: 1, borderBottomColor: theme.hairline }}>
				<View style={styles.rowBetween}>
					<Text style={[TYPE.monoLabel, { color: theme.textMuted }]}>FOCUS TIMER</Text>
					<View style={{ flexDirection: "row", gap: 4 }}>
						{([
							["sprint5", "5m"],
							["focus25", "25m"],
							["break5", "Break"],
						] as const).map(([m, label]) => (
							<Pressable
								key={m}
								onPress={() => void selectPreset(m)}
								style={[
									styles.modeChip,
									preset === m && { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
								]}
							>
								<Text style={[styles.modeText, { color: preset === m ? theme.text : theme.textMuted }]}>
									{label}
								</Text>
							</Pressable>
						))}
					</View>
				</View>
				<Text style={[TYPE.monoTimer, { color: theme.text, textAlign: "center", marginVertical: 4 }]}>{clock}</Text>
				{!running && (
					<View style={styles.minAdjustRow}>
						<Pressable onPress={() => void adjustMinutes(-5)} style={[styles.minBtn, { borderColor: theme.hairline }]}>
							<Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: "600" }}>−5m</Text>
						</Pressable>
						<Pressable onPress={() => void adjustMinutes(-1)} style={[styles.minBtn, { borderColor: theme.hairline }]}>
							<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>−1m</Text>
						</Pressable>
						<TextInput
							value={String(customMinutes)}
							onChangeText={(v) => {
								const n = parseInt(v.replace(/[^0-9]/g, ""), 10);
								if (Number.isFinite(n) && n >= 1 && n <= 180) {
									setCustomMinutes(n);
									setRemainingSec(n * 60);
								}
							}}
							keyboardType="number-pad"
							style={[styles.minInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface }]}
						/>
						<Pressable onPress={() => void adjustMinutes(1)} style={[styles.minBtn, { borderColor: theme.hairline }]}>
							<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>+1m</Text>
						</Pressable>
						<Pressable onPress={() => void adjustMinutes(5)} style={[styles.minBtn, { borderColor: theme.hairline }]}>
							<Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: "600" }}>+5m</Text>
						</Pressable>
					</View>
				)}
				<View style={styles.timerRow}>
					<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void toggleTimer()}>
						{running ? <Pause color={theme.primaryFg} size={15} /> : <Play color={theme.primaryFg} size={15} />}
						<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
							{running ? "Pause" : "Start"}
						</Text>
					</Pressable>
					<Pressable style={[styles.resetBtn, { borderColor: theme.border }]} onPress={() => void selectPreset(preset)}>
						<RotateCcw color={theme.text} size={15} />
					</Pressable>
				</View>
			</View>

			{/* Bare streak & 12-week heatmap directly on background */}
			<View style={{ gap: 12, paddingBottom: 24, borderBottomWidth: 1, borderBottomColor: theme.hairline }}>
				<View style={styles.rowBetween}>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
						<Flame color={stats.streak > 0 ? theme.warning : theme.textMuted} size={15} />
						<Text style={[TYPE.monoLabel, { color: theme.textMuted }]}>
							{`${stats.streak}D STREAK · BEST ${stats.longest} · ${stats.activeDays} ACTIVE`}
						</Text>
					</View>
					<Pressable
						style={[styles.restBtn, { borderColor: theme.border, backgroundColor: stats.restToday ? theme.surfaceAlt : "transparent" }]}
						onPress={() => void toggleRestToday()}
					>
						<Text style={[styles.restText, { color: theme.text }]}>
							{stats.restToday ? "Undo rest" : "Rest day"}
						</Text>
					</Pressable>
				</View>
				<ScrollView horizontal showsHorizontalScrollIndicator={false}>
					<View style={styles.weeksRow}>
						{stats.weeks.map((week, wi) => (
							<View key={wi} style={styles.weekCol}>
								{week.map((c) => (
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
						))}
					</View>
				</ScrollView>
			</View>

			{/* Clean hairline reminder section */}
			<View style={{ gap: 14 }}>
				<View style={styles.rowBetween}>
					<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
						<Bell color={remEnabled ? theme.success : theme.textMuted} size={15} />
						<Text style={[styles.label, { color: theme.textMuted }]}>DAILY REMINDER</Text>
					</View>
					<Text style={{ color: remEnabled ? theme.success : theme.textMuted, fontSize: 11, fontWeight: "600" }}>
						{remEnabled ? formatReminderTime(remHour, remMinute) : "OFF"}
					</Text>
				</View>

				<View style={styles.timeRow}>
					<Pressable
						onPress={() => { haptic.tap(); setRemHour((h) => (h + 23) % 24); }}
						style={[styles.stepBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
					>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>−1h</Text>
					</Pressable>
					<Pressable
						onPress={() => { haptic.tap(); setRemMinute((m) => (m + 59) % 60); }}
						style={[styles.stepBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
					>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>−1m</Text>
					</Pressable>
					<Text style={[styles.timeDisplay, { color: theme.text }]}>
						{formatReminderTime(remHour, remMinute)}
					</Text>
					<Pressable
						onPress={() => { haptic.tap(); setRemMinute((m) => (m + 1) % 60); }}
						style={[styles.stepBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
					>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>+1m</Text>
					</Pressable>
					<Pressable
						onPress={() => { haptic.tap(); setRemHour((h) => (h + 1) % 24); }}
						style={[styles.stepBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
					>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>+1h</Text>
					</Pressable>
				</View>

				<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
					{([0, 15, 30, 45] as const).map((m) => (
						<Pressable
							key={m}
							onPress={() => setRemMinute(m)}
							style={[
								styles.modeChip,
								{
									borderColor: remMinute === m ? theme.text : theme.hairline,
									backgroundColor: remMinute === m ? theme.surfaceAlt : theme.background,
								},
							]}
						>
							<Text style={{ fontSize: 11, fontWeight: "600", color: remMinute === m ? theme.text : theme.textMuted }}>
								:{String(m).padStart(2, "0")}
							</Text>
						</Pressable>
					))}
					{([[8, "8 AM"], [12, "12 PM"], [17, "5 PM"], [20, "8 PM"], [22, "10 PM"]] as const).map(([h, lbl]) => (
						<Pressable
							key={h}
							onPress={() => { setRemHour(h); setRemMinute(0); }}
							style={[
								styles.modeChip,
								{
									borderColor: remHour === h && remMinute === 0 ? theme.text : theme.hairline,
									backgroundColor: remHour === h && remMinute === 0 ? theme.surfaceAlt : theme.background,
								},
							]}
						>
							<Text style={{ fontSize: 11, color: remHour === h && remMinute === 0 ? theme.text : theme.textMuted }}>
								{lbl}
							</Text>
						</Pressable>
					))}
				</View>

				<View style={styles.timerRow}>
					<Pressable
						style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
						onPress={() => void saveReminder(remHour, remMinute, true)}
					>
						<Bell color={theme.primaryFg} size={14} />
						<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
							{remEnabled ? "Update Reminder" : `Set ${formatReminderTime(remHour, remMinute)}`}
						</Text>
					</Pressable>
					{remEnabled && (
						<Pressable
							style={[styles.resetBtn, { width: 64, borderColor: theme.border }]}
							onPress={() => void saveReminder(remHour, remMinute, false)}
						>
							<Text style={{ color: theme.error, fontSize: 12, fontWeight: "600" }}>Off</Text>
						</Pressable>
					)}
				</View>
			</View>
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
	weeksRow: { flexDirection: "row", gap: 5 },
	weekCol: { flexDirection: "column", gap: 5 },
	cell: { width: 14, height: 14, borderRadius: 3 },
	modeChip: { borderWidth: 1, borderColor: "transparent", borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 },
	modeText: { fontSize: 11, fontWeight: "500" },
	clock: { fontSize: 44, fontWeight: "700", textAlign: "center", fontVariant: ["tabular-nums"] },
	timerRow: { flexDirection: "row", gap: 8 },
	primaryBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 11, borderRadius: 8 },
	resetBtn: { width: 44, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	minAdjustRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
	minBtn: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 6 },
	minInput: { width: 48, borderWidth: 1, borderRadius: 7, textAlign: "center", paddingVertical: 5, fontSize: 13, fontWeight: "600" },
	timeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
	stepBtn: { paddingHorizontal: 9, height: 36, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	timeDisplay: { fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
