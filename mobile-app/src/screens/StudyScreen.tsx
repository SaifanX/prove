import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Notifications from "expo-notifications";
import { BarChart3, Bell, Flame, Lock, Pause, Play, RotateCcw, Shield } from "lucide-react-native";
import {
	getAnalyticsRawData,
	getMeta,
	getRestDays,
	getStudyActivityDates,
	logStudyEvent,
	setMeta,
	setRestDays as persistRestDays,
	subscribeStoreChanges,
} from "../db/store";
import { computeLearningAnalytics, type LearningAnalyticsSummary } from "../lib/learning-analytics";
import {
	clearOngoingFocusNotification,
	sendFocusCompleteNotification,
	updateOngoingFocusNotification,
} from "../lib/focus-notifications";
import { scheduleCloudSync } from "../lib/convex-auth";
import { haptic } from "../lib/haptics";
import {
	engageFocusLock,
	loadFocusShieldConfig,
	releaseFocusLock,
	syncNativeInterceptsToSqlite,
} from "../native/focusShield";
import { WheelPicker } from "../components/WheelPicker";
import { ProgressAnalyticsPanels } from "../components/ProgressAnalyticsPanels";
import { FocusShieldPanel } from "../components/FocusShieldPanel";
import { useTheme } from "../theme/themes";
import { TYPE } from "../theme/typography";
import { useDialog } from "../components/DialogProvider";

const MINUTES_1_TO_180 = Array.from({ length: 180 }, (_, i) => i + 1);
const HOURS_1_TO_12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINS_0_TO_59 = Array.from({ length: 60 }, (_, i) => i);
const AMPM_OPTS = ["AM", "PM"] as const;

type TimerPreset = "sprint5" | "focus25" | "break5" | "custom";
type ProgressTab = "overview" | "patterns" | "shield";

interface PersistedTimerState {
	preset: TimerPreset;
	durationSec: number;
	remainingSec: number;
	endAtMs: number | null;
	lastCompletedEndAtMs: number | null;
	notifId: string | null;
}

const TIMER_META_KEY = "focus_timer_state";

const PRESET_SECONDS: Record<Exclude<TimerPreset, "custom">, number> = {
	sprint5: 5 * 60,
	focus25: 25 * 60,
	break5: 5 * 60,
};

function dateKey(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function StudyScreen({
	onStudyChange,
	onStartWeakPractice,
	onOpenCards,
}: {
	onStudyChange?: () => void;
	onStartWeakPractice?: (promptText: string) => void;
	onOpenCards?: () => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [subTab, setSubTab] = useState<ProgressTab>("overview");
	const [dates, setDates] = useState<string[]>([]);
	const [restDays, setRestDays] = useState<string[]>([]);
	const [analytics, setAnalytics] = useState<LearningAnalyticsSummary | null>(null);
	const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
	const [lockShieldWithTimer, setLockShieldWithTimer] = useState(true);

	const [preset, setPreset] = useState<TimerPreset>("focus25");
	const [durationSec, setDurationSec] = useState(PRESET_SECONDS.focus25);
	const [customMinutes, setCustomMinutes] = useState(25);
	const [remainingSec, setRemainingSec] = useState(PRESET_SECONDS.focus25);
	const [endAtMs, setEndAtMs] = useState<number | null>(null);
	const [remHour, setRemHour] = useState(19);
	const [remMinute, setRemMinute] = useState(0);
	const [remEnabled, setRemEnabled] = useState(false);
	const notifIdRef = useRef<string | null>(null);
	const lastCompletedEndAtMsRef = useRef<number | null>(null);
	const running = endAtMs !== null;

	const persistTimer = useCallback(async (patch: Partial<PersistedTimerState>, snapshot?: {
		preset: TimerPreset;
		durationSec: number;
		remainingSec: number;
		endAtMs: number | null;
	}) => {
		const next: PersistedTimerState = {
			preset: patch.preset ?? snapshot?.preset ?? "focus25",
			durationSec: patch.durationSec ?? snapshot?.durationSec ?? PRESET_SECONDS.focus25,
			remainingSec: patch.remainingSec ?? snapshot?.remainingSec ?? PRESET_SECONDS.focus25,
			endAtMs: patch.endAtMs !== undefined ? patch.endAtMs : (snapshot?.endAtMs ?? null),
			lastCompletedEndAtMs: patch.lastCompletedEndAtMs !== undefined ? patch.lastCompletedEndAtMs : lastCompletedEndAtMsRef.current,
			notifId: patch.notifId !== undefined ? patch.notifId : notifIdRef.current,
		};
		await setMeta(TIMER_META_KEY, JSON.stringify(next));
	}, []);

	const refreshActivity = useCallback(async () => {
		await syncNativeInterceptsToSqlite();
		const [activity, restList, remRaw, rawAnalytics, shieldCfg] = await Promise.all([
			getStudyActivityDates(),
			getRestDays(),
			getMeta("reminder_config"),
			getAnalyticsRawData(),
			loadFocusShieldConfig(),
		]);
		setDates(activity);
		setRestDays(restList);
		setAnalytics(computeLearningAnalytics(rawAnalytics));
		setLockShieldWithTimer(shieldCfg.lockDuringTimer);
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
		return subscribeStoreChanges((area) => {
			if (area === "study" || area === "flashcards" || area === "graph" || area === "chats" || area === "sync") {
				void refreshActivity();
			}
		});
	}, [refreshActivity]);

	const logFocusSession = useCallback(async (
		finishedPreset: TimerPreset,
		resetToSec: number,
		completedEndAtMs: number,
	) => {
		if (lastCompletedEndAtMsRef.current === completedEndAtMs) return;
		lastCompletedEndAtMsRef.current = completedEndAtMs;
		notifIdRef.current = null;
		setEndAtMs(null);
		setRemainingSec(resetToSec);
		await persistTimer({
			preset: finishedPreset,
			durationSec: resetToSec,
			remainingSec: resetToSec,
			endAtMs: null,
			lastCompletedEndAtMs: completedEndAtMs,
			notifId: null,
		});
		void releaseFocusLock();
		if (finishedPreset === "break5") {
			void clearOngoingFocusNotification();
			dialog.toast("Break finished — ready to focus", "info");
			return;
		}
		const finishedMins = Math.max(1, Math.round(resetToSec / 60));
		void sendFocusCompleteNotification(finishedMins);
		await logStudyEvent("focus", finishedMins);
		scheduleCloudSync();
		await refreshActivity();
		onStudyChange?.();
		dialog.toast("Focus block logged to your streak", "success");
	}, [dialog, persistTimer, refreshActivity, onStudyChange]);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			await refreshActivity();
			const rawTimer = await getMeta(TIMER_META_KEY);
			if (cancelled || !rawTimer) return;
			try {
				const saved = JSON.parse(rawTimer) as Partial<PersistedTimerState>;
				const sPreset: TimerPreset =
					saved.preset === "sprint5" || saved.preset === "focus25" || saved.preset === "break5" || saved.preset === "custom"
						? saved.preset
						: "focus25";
				const sDuration = typeof saved.durationSec === "number" && saved.durationSec > 0 ? saved.durationSec : PRESET_SECONDS.focus25;
				lastCompletedEndAtMsRef.current = typeof saved.lastCompletedEndAtMs === "number" ? saved.lastCompletedEndAtMs : null;
				notifIdRef.current = typeof saved.notifId === "string" ? saved.notifId : null;

				setPreset(sPreset);
				setDurationSec(sDuration);
				setCustomMinutes(Math.max(1, Math.min(180, Math.round(sDuration / 60))));

				if (typeof saved.endAtMs === "number" && saved.endAtMs > 0) {
					const left = Math.ceil((saved.endAtMs - Date.now()) / 1000);
					if (left <= 0) {
						await logFocusSession(sPreset, sDuration, saved.endAtMs);
					} else {
						setEndAtMs(saved.endAtMs);
						setRemainingSec(left);
					}
				} else {
					setEndAtMs(null);
					setRemainingSec(typeof saved.remainingSec === "number" && saved.remainingSec > 0 ? saved.remainingSec : sDuration);
				}
			} catch { /* ignore corrupt timer json */ }
		})();
		return () => { cancelled = true; };
	}, [refreshActivity, logFocusSession]);

	const cancelNotif = async () => {
		if (notifIdRef.current) {
			await Notifications.cancelScheduledNotificationAsync(notifIdRef.current).catch(() => {});
			notifIdRef.current = null;
		}
	};

	useEffect(() => {
		if (!endAtMs) return;
		const tick = () => {
			const left = Math.ceil((endAtMs - Date.now()) / 1000);
			if (left <= 0) {
				void logFocusSession(preset, durationSec, endAtMs);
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
	}, [endAtMs, preset, durationSec, logFocusSession]);

	const toggleTimer = async () => {
		if (running) {
			const pausedLeft = Math.max(1, Math.ceil((endAtMs! - Date.now()) / 1000));
			setRemainingSec(pausedLeft);
			setEndAtMs(null);
			await cancelNotif();
			void clearOngoingFocusNotification();
			await releaseFocusLock();
			await persistTimer({ preset, durationSec, remainingSec: pausedLeft, endAtMs: null, notifId: null });
			return;
		}
		const target = Date.now() + Math.max(1, remainingSec) * 1000;
		setEndAtMs(target);
		await cancelNotif();
		if (lockShieldWithTimer && preset !== "break5") {
			await engageFocusLock(Math.max(1, Math.ceil(remainingSec / 60)));
		}
		void updateOngoingFocusNotification(
			Math.max(1, remainingSec) * 1000,
			preset === "break5" ? "Break active" : "Focus Lock active",
		);
		let newNotifId: string | null = null;
		try {
			newNotifId = await Notifications.scheduleNotificationAsync({
				content: {
					title: preset === "break5" ? "Break over" : "Focus block complete",
					body: preset === "break5" ? "Ready for your next block." : "Logged to your Prove streak.",
				},
				trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(target) },
			});
			notifIdRef.current = newNotifId;
		} catch { /* notification optional */ }
		await persistTimer({ preset, durationSec, remainingSec, endAtMs: target, notifId: newNotifId });
	};

	const selectPreset = async (next: Exclude<TimerPreset, "custom">) => {
		haptic.select();
		await cancelNotif();
		void clearOngoingFocusNotification();
		await releaseFocusLock();
		const nextSec = PRESET_SECONDS[next];
		setEndAtMs(null);
		setPreset(next);
		setDurationSec(nextSec);
		setCustomMinutes(Math.round(nextSec / 60));
		setRemainingSec(nextSec);
		await persistTimer({ preset: next, durationSec: nextSec, remainingSec: nextSec, endAtMs: null, notifId: null });
	};

	const resetTimer = async () => {
		haptic.select();
		await cancelNotif();
		void clearOngoingFocusNotification();
		await releaseFocusLock();
		setEndAtMs(null);
		setRemainingSec(durationSec);
		await persistTimer({ preset, durationSec, remainingSec: durationSec, endAtMs: null, notifId: null });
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
		await persistRestDays(next);
		scheduleCloudSync();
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
		if (!enabled) {
			if (prevId) await Notifications.cancelScheduledNotificationAsync(prevId).catch(() => {});
			setRemEnabled(false);
			await setMeta("reminder_config", JSON.stringify({ hour, minute, enabled: false }));
			await setMeta("reminder_notif_id", "");
			dialog.toast("Daily reminder turned off");
			return;
		}
		const perm = await Notifications.requestPermissionsAsync();
		if (!perm.granted) {
			dialog.toast("Enable notifications in Android settings — existing reminder unchanged", "error");
			return;
		}
		try {
			const id = await Notifications.scheduleNotificationAsync({
				content: {
					title: "Prove Study Reminder",
					body:
						stats.streak > 1
							? `Keep your ${stats.streak}-day streak alive with a quick 5m sprint.`
							: "Time for a quick study session — flashcards work offline.",
				},
				trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
			});
			if (prevId && prevId !== id) {
				await Notifications.cancelScheduledNotificationAsync(prevId).catch(() => {});
			}
			setRemHour(hour);
			setRemMinute(minute);
			setRemEnabled(true);
			await setMeta("reminder_config", JSON.stringify({ hour, minute, enabled: true }));
			await setMeta("reminder_notif_id", id);
			dialog.toast(`Daily reminder set for ${formatReminderTime(hour, minute)}`, "success");
		} catch {
			dialog.toast("Could not schedule reminder", "error");
		}
	};

	const clock = `${String(Math.floor(remainingSec / 60)).padStart(2, "0")}:${String(remainingSec % 60).padStart(2, "0")}`;
	const selectedDayBucket = selectedDayKey ? analytics?.dailyBuckets[selectedDayKey] : undefined;

	return (
		<View style={[styles.root, { backgroundColor: theme.background }]}>
			{/* Segmented Header Tabs */}
			<View style={[styles.topSegWrap, { borderBottomColor: theme.hairline }]}>
				{(
					[
						{ id: "overview", label: "Overview", Icon: Flame },
						{ id: "patterns", label: "Patterns", Icon: BarChart3 },
						{ id: "shield", label: "Shield", Icon: Shield },
					] as const
				).map(({ id, label, Icon }) => {
					const active = subTab === id;
					return (
						<Pressable
							key={id}
							onPress={() => {
								haptic.select();
								setSubTab(id);
							}}
							style={[
								styles.topSegBtn,
								{
									backgroundColor: active ? theme.primaryBg : theme.surface,
									borderColor: active ? theme.primaryBg : theme.hairline,
								},
							]}
						>
							<Icon color={active ? theme.primaryFg : theme.textMuted} size={13} />
							<Text style={{ color: active ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "700" }}>
								{label}
							</Text>
						</Pressable>
					);
				})}
			</View>

			<ScrollView style={styles.root} contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 18, gap: 22 }}>
				{subTab === "patterns" && analytics ? (
					<ProgressAnalyticsPanels
						analytics={analytics}
						onInsightAction={(kind) => {
							if (kind === "enable_shield") setSubTab("shield");
							else if (kind === "review_due") onOpenCards?.();
							else if (kind === "focus_sprint") {
								setSubTab("overview");
								void selectPreset("sprint5");
							} else if (kind === "practice_weak") {
								const weak = analytics.retention.weakestCards[0];
								const prompt = weak
									? `Practice weak concepts around "${weak.deck}": ${weak.front}`
									: "Run a quick diagnostic practice drill on my high-confidence mistakes and weakest topics.";
								onStartWeakPractice?.(prompt);
							}
						}}
						onPracticeDeck={(deck) => {
							onStartWeakPractice?.(`Practice due & struggling concepts from my "${deck}" flashcard deck.`);
						}}
					/>
				) : subTab === "shield" ? (
					<FocusShieldPanel
						interceptsToday={analytics?.focusResilience.interceptsToday ?? 0}
						onShieldUpdated={() => void refreshActivity()}
					/>
				) : (
					<>
						{/* Compact Today Hero Row */}
						<View style={styles.statGrid}>
							<View style={[styles.statBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
								<Text style={[styles.statNum, { color: theme.text }]}>{analytics?.todayMinutes ?? 0}m</Text>
								<Text style={[styles.statLabel, { color: theme.textMuted }]}>TODAY</Text>
							</View>
							<View style={[styles.statBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
								<Text style={[styles.statNum, { color: stats.streak > 0 ? theme.warning : theme.text }]}>{stats.streak}d</Text>
								<Text style={[styles.statLabel, { color: theme.textMuted }]}>STREAK</Text>
							</View>
							<View style={[styles.statBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
								<Text style={[styles.statNum, { color: theme.accent }]}>{analytics?.focusResilience.interceptsToday ?? 0}</Text>
								<Text style={[styles.statLabel, { color: theme.textMuted }]}>BLOCKED</Text>
							</View>
							<Pressable
								onPress={() => onOpenCards?.()}
								style={[styles.statBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
							>
								<Text style={[styles.statNum, { color: theme.text }]}>{analytics?.retention.dueCount ?? 0}</Text>
								<Text style={[styles.statLabel, { color: theme.textMuted }]}>DUE</Text>
							</Pressable>
						</View>

						{/* Focus Timer */}
						<View style={{ gap: 14, paddingBottom: 22, borderBottomWidth: 1, borderBottomColor: theme.hairline }}>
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
							{running ? (
								<Text style={[TYPE.monoTimer, { color: theme.text, textAlign: "center", marginVertical: 4 }]}>{clock}</Text>
							) : (
								<View style={styles.wheelStage}>
									<WheelPicker
										items={MINUTES_1_TO_180}
										selectedValue={customMinutes}
										onValueChange={(m) => {
											const nextSec = m * 60;
											setPreset("custom");
											setCustomMinutes(m);
											setDurationSec(nextSec);
											setRemainingSec(nextSec);
											void persistTimer({ preset: "custom", durationSec: nextSec, remainingSec: nextSec, endAtMs: null, notifId: null });
										}}
										formatLabel={(m) => String(m).padStart(2, "0")}
										width={92}
									/>
									<Text style={[TYPE.monoLabel, { color: theme.textMuted }]}>MIN</Text>
								</View>
							)}
							<View style={styles.timerRow}>
								<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void toggleTimer()}>
									{running ? <Pause color={theme.primaryFg} size={15} /> : <Play color={theme.primaryFg} size={15} />}
									<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
										{running ? "Pause" : "Start"}
									</Text>
								</Pressable>
								<Pressable style={[styles.resetBtn, { borderColor: theme.border }]} onPress={() => void resetTimer()}>
									<RotateCcw color={theme.text} size={15} />
								</Pressable>
							</View>
							<Pressable
								onPress={() => setSubTab("shield")}
								style={[styles.shieldLinkPill, { backgroundColor: theme.surface, borderColor: lockShieldWithTimer ? theme.accent : theme.hairline }]}
							>
								<Lock color={lockShieldWithTimer ? theme.accent : theme.textMuted} size={12} />
								<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600", flex: 1 }}>
									{lockShieldWithTimer
										? "Focus Shield auto-locks distractions during Focus blocks"
										: "Focus Shield auto-lock is off"}
								</Text>
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>Configure →</Text>
							</Pressable>
						</View>

						{/* Tappable 12-week heatmap */}
						<View style={{ gap: 12, paddingBottom: 22, borderBottomWidth: 1, borderBottomColor: theme.hairline }}>
							<View style={styles.rowBetween}>
								<Text style={[TYPE.monoLabel, { color: theme.textMuted }]}>
									{`${stats.streak}D STREAK · BEST ${stats.longest} · ${stats.activeDays} ACTIVE`}
								</Text>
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
											{week.map((c) => {
												const isSel = selectedDayKey === c.key;
												return (
													<Pressable
														key={c.key}
														onPress={() => {
															haptic.select();
															setSelectedDayKey(isSel ? null : c.key);
														}}
														style={[
															styles.cell,
															{
																borderWidth: isSel ? 1.5 : 0,
																borderColor: theme.accent,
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
												);
											})}
										</View>
									))}
								</View>
							</ScrollView>
							{selectedDayKey ? (
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>
									{selectedDayKey}: {selectedDayBucket ? `${selectedDayBucket.minutes}m studied · ${selectedDayBucket.actions} actions · ${selectedDayBucket.intercepts} blocked` : "No study activity logged"}
								</Text>
							) : null}
						</View>

						{/* Clean Daily Reminder */}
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

							<View style={styles.wheelStage}>
								<WheelPicker
									items={HOURS_1_TO_12}
									selectedValue={remHour % 12 === 0 ? 12 : remHour % 12}
									onValueChange={(h12) => {
										const isPm = remHour >= 12;
										setRemHour(isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12);
									}}
									formatLabel={(h) => String(h).padStart(2, "0")}
									width={64}
								/>
								<Text style={{ color: theme.textMuted, fontSize: 20, fontWeight: "700" }}>:</Text>
								<WheelPicker
									items={MINS_0_TO_59}
									selectedValue={remMinute}
									onValueChange={(m) => setRemMinute(m)}
									formatLabel={(m) => String(m).padStart(2, "0")}
									width={64}
								/>
								<WheelPicker
									items={AMPM_OPTS}
									selectedValue={remHour >= 12 ? "PM" : "AM"}
									onValueChange={(ap) => {
										const h12 = remHour % 12;
										setRemHour(ap === "PM" ? h12 + 12 : h12);
									}}
									width={62}
								/>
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
					</>
				)}
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	topSegWrap: { flexDirection: "row", gap: 8, paddingHorizontal: 18, paddingVertical: 10, borderBottomWidth: 1 },
	topSegBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderRadius: 9, paddingVertical: 8 },
	statGrid: { flexDirection: "row", gap: 8 },
	statBox: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: "center", gap: 2 },
	statNum: { fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] },
	statLabel: { fontSize: 9, fontWeight: "600", letterSpacing: 0.9 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	label: { fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
	restBtn: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 5 },
	restText: { fontSize: 11, fontWeight: "500" },
	weeksRow: { flexDirection: "row", gap: 5 },
	weekCol: { flexDirection: "column", gap: 5 },
	cell: { width: 14, height: 14, borderRadius: 3 },
	modeChip: { borderWidth: 1, borderColor: "transparent", borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 },
	modeText: { fontSize: 11, fontWeight: "500" },
	timerRow: { flexDirection: "row", gap: 8 },
	primaryBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 11, borderRadius: 8 },
	resetBtn: { width: 44, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	wheelStage: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 6 },
	shieldLinkPill: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8 },
});
