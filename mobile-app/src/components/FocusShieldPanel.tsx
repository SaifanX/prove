import React, { useCallback, useEffect, useState } from "react";
import {
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import {
	CheckCircle2,
	ExternalLink,
	Globe,
	Lock,
	Plus,
	Shield,
	ShieldAlert,
	ShieldCheck,
	Smartphone,
	Trash2,
	Unlock,
	X,
} from "lucide-react-native";
import { haptic } from "../lib/haptics";
import {
	DEFAULT_SHIELD_CONFIG,
	engageFocusLock,
	getFocusPermissionStatus,
	getInstalledUserApps,
	getTodayAppUsageStats,
	isShieldCurrentlyLocked,
	loadFocusShieldConfig,
	normalizeUrlRule,
	openShieldPermission,
	PRESET_DISTRACTION_APPS,
	releaseFocusLock,
	saveFocusShieldConfig,
	syncNativeInterceptsToSqlite,
} from "../native/focusShield";
import { useTheme } from "../theme/themes";
import type {
	AppUsageStat,
	FocusPermissionStatus,
	FocusShieldConfig,
	InstalledAppInfo,
} from "../types";
import { useDialog } from "./DialogProvider";

export function FocusShieldPanel({
	interceptsToday,
	onShieldUpdated,
}: {
	interceptsToday: number;
	onShieldUpdated?: () => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [cfg, setCfg] = useState<FocusShieldConfig>(DEFAULT_SHIELD_CONFIG);
	const [perms, setPerms] = useState<FocusPermissionStatus>(() => getFocusPermissionStatus());
	const [usage, setUsage] = useState<AppUsageStat[]>([]);
	const [installed, setInstalled] = useState<InstalledAppInfo[]>(PRESET_DISTRACTION_APPS);
	const [appPickerOpen, setAppPickerOpen] = useState(false);
	const [appQuery, setAppQuery] = useState("");
	const [newUrl, setNewUrl] = useState("");

	const refreshShield = useCallback(async () => {
		const [loaded] = await Promise.all([
			loadFocusShieldConfig(),
			syncNativeInterceptsToSqlite(),
		]);
		setCfg(loaded);
		setPerms(getFocusPermissionStatus());
		const [u, apps] = await Promise.all([getTodayAppUsageStats(), getInstalledUserApps()]);
		setUsage(u);
		setInstalled(apps);
	}, []);

	useEffect(() => {
		void refreshShield();
	}, [refreshShield]);

	const patchCfg = async (patch: Partial<FocusShieldConfig>) => {
		haptic.select();
		const next = await saveFocusShieldConfig({ ...cfg, ...patch });
		setCfg(next);
		onShieldUpdated?.();
	};

	const togglePkg = async (pkg: string) => {
		const exists = cfg.blockedPackages.includes(pkg);
		const nextPkgs = exists
			? cfg.blockedPackages.filter((p) => p !== pkg)
			: [...cfg.blockedPackages, pkg];
		await patchCfg({ blockedPackages: nextPkgs });
	};

	const addUrlRule = async () => {
		const clean = normalizeUrlRule(newUrl);
		if (!clean) return;
		if (!cfg.blockedUrls.includes(clean)) {
			await patchCfg({ blockedUrls: [...cfg.blockedUrls, clean] });
		}
		setNewUrl("");
	};

	const removeUrlRule = async (rule: string) => {
		await patchCfg({ blockedUrls: cfg.blockedUrls.filter((u) => u !== rule) });
	};

	const lockedNow = isShieldCurrentlyLocked(cfg);
	const remainingMins =
		cfg.activeUntilMs && cfg.activeUntilMs > Date.now()
			? Math.max(1, Math.ceil((cfg.activeUntilMs - Date.now()) / 60_000))
			: null;

	const pkgLabelMap = new Map(installed.map((a) => [a.packageName, a.label]));
	for (const p of PRESET_DISTRACTION_APPS) {
		if (!pkgLabelMap.has(p.packageName)) pkgLabelMap.set(p.packageName, p.label);
	}

	const permItems: {
		key: keyof Omit<FocusPermissionStatus, "nativeAvailable">;
		openType: "accessibility" | "overlay" | "usageStats" | "battery";
		title: string;
		desc: string;
	}[] = [
		{
			key: "accessibility",
			openType: "accessibility",
			title: "Accessibility Service",
			desc: "Detects blocked apps, Reels/Shorts & browser URLs instantly",
		},
		{
			key: "overlay",
			openType: "overlay",
			title: "Display Over Other Apps",
			desc: "Draws the 0ms Focus Shield block screen cleanly",
		},
		{
			key: "usageStats",
			openType: "usageStats",
			title: "Usage Access",
			desc: "Measures real foreground time per distracting app",
		},
		{
			key: "batteryUnrestricted",
			openType: "battery",
			title: "Unrestricted Battery",
			desc: "Prevents Samsung/Xiaomi/Android from killing the blocker",
		},
	];

	return (
		<View style={{ gap: 18 }}>
			{/* Expo Go vs Native APK status banner */}
			{!perms.nativeAvailable ? (
				<View style={[styles.banner, { backgroundColor: theme.surface, borderColor: theme.border }]}>
					<ShieldAlert color={theme.warning} size={16} />
					<View style={{ flex: 1, gap: 2 }}>
						<Text style={{ color: theme.text, fontSize: 12, fontWeight: "700" }}>
							Expo Go Preview Mode
						</Text>
						<Text style={{ color: theme.textMuted, fontSize: 11, lineHeight: 16 }}>
							Configure your block rules here now. System-wide Android Accessibility + Overlay blocking requires the EAS Build APK.
						</Text>
					</View>
				</View>
			) : null}

			{/* Master Shield Lock Card */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: lockedNow ? theme.accent : theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						{lockedNow ? (
							<ShieldCheck color={theme.accent} size={16} />
						) : (
							<Shield color={theme.textMuted} size={16} />
						)}
						<Text style={[styles.sectionKicker, { color: lockedNow ? theme.accent : theme.textMuted }]}>
							{lockedNow ? "SHIELD ARMED" : "FOCUS SHIELD"}
						</Text>
					</View>
					<Text style={{ color: theme.textMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
						{interceptsToday} intercept{interceptsToday === 1 ? "" : "s"} today
					</Text>
				</View>

				<Text style={{ color: theme.text, fontSize: 15, fontWeight: "700" }}>
					{lockedNow
						? remainingMins
							? `Blocking distractions for ${remainingMins}m`
							: "Always-on Shield is active"
						: "Lock distractions on your phone"}
				</Text>

				<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
					{lockedNow ? (
						<Pressable
							disabled={cfg.strictMode}
							onPress={async () => {
								haptic.tap();
								const next = await releaseFocusLock();
								setCfg(next);
								onShieldUpdated?.();
								dialog.toast("Focus Shield unlocked");
							}}
							style={[
								styles.actionBtn,
								{
									backgroundColor: cfg.strictMode ? theme.surfaceAlt : theme.primaryBg,
									opacity: cfg.strictMode ? 0.5 : 1,
								},
							]}
						>
							<Unlock color={cfg.strictMode ? theme.textMuted : theme.primaryFg} size={14} />
							<Text style={{ color: cfg.strictMode ? theme.textMuted : theme.primaryFg, fontSize: 12, fontWeight: "700" }}>
								{cfg.strictMode ? "Strict Mode Locked" : "Turn Off Shield"}
							</Text>
						</Pressable>
					) : (
						<>
							{([25, 60, 120] as const).map((mins) => (
								<Pressable
									key={mins}
									onPress={async () => {
										haptic.medium();
										const next = await engageFocusLock(mins);
										setCfg(next);
										onShieldUpdated?.();
										dialog.toast(`Shield active for ${mins}m`, "success");
									}}
									style={[styles.actionBtn, { backgroundColor: theme.primaryBg }]}
								>
									<Lock color={theme.primaryFg} size={13} />
									<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "700" }}>
										{mins >= 60 ? `${mins / 60}h Lock` : `${mins}m Lock`}
									</Text>
								</Pressable>
							))}
						</>
					)}
				</View>

				{/* Quick Behavior Toggles */}
				<View style={{ gap: 8, marginTop: 2 }}>
					{(
						[
							{
								key: "lockDuringTimer" as const,
								label: "Auto-arm during Focus Timer",
								sub: "Automatically blocks selected apps whenever Focus Timer runs",
							},
							{
								key: "blockShortsReels" as const,
								label: "Block Reels & Shorts Feeds Only",
								sub: "Intercepts YT Shorts, IG Reels & Spotlight while leaving DMs & search open",
							},
							{
								key: "strictMode" as const,
								label: "Invincible Strict Mode",
								sub: "Locks Android Settings & Play Store until the focus block expires",
							},
						] as const
					).map((item) => {
						const on = cfg[item.key];
						return (
							<Pressable
								key={item.key}
								onPress={() => void patchCfg({ [item.key]: !on })}
								style={[
									styles.toggleRow,
									{
										backgroundColor: theme.background,
										borderColor: on ? theme.text : theme.hairline,
									},
								]}
							>
								<View style={{ flex: 1, gap: 2 }}>
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{item.label}</Text>
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>{item.sub}</Text>
								</View>
								<View
									style={[
										styles.switchPill,
										{ backgroundColor: on ? theme.primaryBg : theme.surfaceAlt },
									]}
								>
									<Text style={{ color: on ? theme.primaryFg : theme.textMuted, fontSize: 10, fontWeight: "700" }}>
										{on ? "ON" : "OFF"}
									</Text>
								</View>
							</Pressable>
						);
					})}

					{/* Hard vs Typing Friction Selector */}
					<View style={[styles.toggleRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
						<View style={{ flex: 1 }}>
							<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Unlock Gate</Text>
							<Text style={{ color: theme.textMuted, fontSize: 11 }}>
								{cfg.frictionMode === "hard"
									? "Hard lock — Return to Prove only"
									: "Typing friction — type exact phrase for 5m grace"}
							</Text>
						</View>
						<Pressable
							onPress={() =>
								void patchCfg({ frictionMode: cfg.frictionMode === "hard" ? "typing" : "hard" })
							}
							style={[styles.switchPill, { backgroundColor: theme.surfaceAlt, borderWidth: 1, borderColor: theme.border }]}
						>
							<Text style={{ color: theme.text, fontSize: 10, fontWeight: "700" }}>
								{cfg.frictionMode === "hard" ? "HARD" : "TYPING"}
							</Text>
						</Pressable>
					</View>
				</View>
			</View>

			{/* Blocked Apps */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowBetween}>
					<View style={styles.rowCenter}>
						<Smartphone color={theme.textMuted} size={14} />
						<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>
							BLOCKED APPS ({cfg.blockedPackages.length})
						</Text>
					</View>
					<Pressable
						onPress={() => {
							haptic.select();
							setAppPickerOpen(true);
						}}
						style={[styles.smallBtn, { borderColor: theme.border }]}
					>
						<Plus color={theme.text} size={12} />
						<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>Browse All</Text>
					</Pressable>
				</View>

				<View style={styles.chipWrap}>
					{PRESET_DISTRACTION_APPS.map((app) => {
						const active = cfg.blockedPackages.includes(app.packageName);
						return (
							<Pressable
								key={app.packageName}
								onPress={() => void togglePkg(app.packageName)}
								style={[
									styles.appChip,
									{
										backgroundColor: active ? theme.primaryBg : theme.background,
										borderColor: active ? theme.primaryBg : theme.hairline,
									},
								]}
							>
								<Text style={{ color: active ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>
									{app.label}
								</Text>
							</Pressable>
						);
					})}
					{cfg.blockedPackages
						.filter((pkg) => !PRESET_DISTRACTION_APPS.some((p) => p.packageName === pkg))
						.map((pkg) => (
							<Pressable
								key={pkg}
								onPress={() => void togglePkg(pkg)}
								style={[styles.appChip, { backgroundColor: theme.primaryBg, borderColor: theme.primaryBg }]}
							>
								<Text style={{ color: theme.primaryFg, fontSize: 12, fontWeight: "600" }}>
									{pkgLabelMap.get(pkg) ?? pkg} ×
								</Text>
							</Pressable>
						))}
				</View>

				{usage.length > 0 && (
					<View style={{ gap: 6, marginTop: 4 }}>
						<Text style={{ fontSize: 10, fontWeight: "700", color: theme.textMuted, letterSpacing: 0.8 }}>
							SCREEN TIME TODAY
						</Text>
						{usage.slice(0, 4).map((u) => (
							<View key={u.packageName} style={styles.rowBetween}>
								<Text style={{ color: theme.text, fontSize: 12 }}>{u.label}</Text>
								<Text style={{ color: theme.textMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
									{u.minutesToday}m
								</Text>
							</View>
						))}
					</View>
				)}
			</View>

			{/* Blocked Sites / Browser URL Rules */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<View style={styles.rowCenter}>
					<Globe color={theme.textMuted} size={14} />
					<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>
						BLOCKED WEBSITES & KEYWORDS ({cfg.blockedUrls.length})
					</Text>
				</View>
				<View style={styles.urlInputRow}>
					<TextInput
						value={newUrl}
						onChangeText={setNewUrl}
						placeholder="e.g. youtube.com/shorts or x.com"
						placeholderTextColor={theme.textMuted}
						autoCapitalize="none"
						autoCorrect={false}
						onSubmitEditing={() => void addUrlRule()}
						style={[styles.urlInput, { color: theme.text, backgroundColor: theme.background, borderColor: theme.hairline }]}
					/>
					<Pressable
						onPress={() => void addUrlRule()}
						style={[styles.addBtn, { backgroundColor: theme.primaryBg }]}
					>
						<Plus color={theme.primaryFg} size={16} />
					</Pressable>
				</View>
				<View style={{ gap: 6 }}>
					{cfg.blockedUrls.map((u) => (
						<View key={u} style={[styles.urlRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
							<Text style={{ flex: 1, color: theme.text, fontSize: 12, fontFamily: "monospace" }} numberOfLines={1}>
								{u}
							</Text>
							<Pressable onPress={() => void removeUrlRule(u)} hitSlop={8}>
								<Trash2 color={theme.textMuted} size={14} />
							</Pressable>
						</View>
					))}
				</View>
			</View>

			{/* Required Android Permissions */}
			<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<Text style={[styles.sectionKicker, { color: theme.textMuted }]}>ANDROID GUARDIAN PERMISSIONS</Text>
				<View style={{ gap: 8 }}>
					{permItems.map((p) => {
						const granted = perms[p.key];
						return (
							<Pressable
								key={p.key}
								onPress={() => {
									const opened = openShieldPermission(p.openType);
									if (!opened) {
										dialog.toast("Requires native EAS Build APK for OS permissions", "info");
									}
								}}
								style={[styles.toggleRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}
							>
								<View style={{ flex: 1, gap: 2 }}>
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{p.title}</Text>
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>{p.desc}</Text>
								</View>
								{granted ? (
									<CheckCircle2 color={theme.success} size={18} />
								) : (
									<ExternalLink color={theme.textMuted} size={16} />
								)}
							</Pressable>
						);
					})}
				</View>
				<Text style={{ color: theme.textMuted, fontSize: 11, lineHeight: 16 }}>
					Android 13+ note: If Accessibility is greyed out for sideloaded APKs, open App Info → ⋮ → Allow restricted settings.
				</Text>
			</View>

			{/* Full Installed Apps Picker Modal */}
			<Modal visible={appPickerOpen} transparent animationType="fade" onRequestClose={() => setAppPickerOpen(false)}>
				<Pressable style={styles.modalOverlay} onPress={() => setAppPickerOpen(false)}>
					<Pressable
						style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<View style={styles.rowBetween}>
							<Text style={{ color: theme.text, fontSize: 16, fontWeight: "700" }}>Select Distracting Apps</Text>
							<Pressable onPress={() => setAppPickerOpen(false)} hitSlop={8}>
								<X color={theme.textMuted} size={18} />
							</Pressable>
						</View>
						<TextInput
							value={appQuery}
							onChangeText={setAppQuery}
							placeholder="Search installed apps…"
							placeholderTextColor={theme.textMuted}
							style={[styles.urlInput, { color: theme.text, backgroundColor: theme.background, borderColor: theme.hairline }]}
						/>
						<ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 6 }}>
							{installed
								.filter((a) => {
									const q = appQuery.trim().toLowerCase();
									return !q || a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q);
								})
								.map((app) => {
									const active = cfg.blockedPackages.includes(app.packageName);
									return (
										<Pressable
											key={app.packageName}
											onPress={() => void togglePkg(app.packageName)}
											style={[
												styles.toggleRow,
												{
													backgroundColor: theme.background,
													borderColor: active ? theme.text : theme.hairline,
												},
											]}
										>
											<View style={{ flex: 1 }}>
												<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{app.label}</Text>
												<Text style={{ color: theme.textMuted, fontSize: 10, fontFamily: "monospace" }}>
													{app.packageName}
												</Text>
											</View>
											<Text style={{ color: active ? theme.accent : theme.textMuted, fontSize: 11, fontWeight: "700" }}>
												{active ? "BLOCKED" : "ALLOW"}
											</Text>
										</Pressable>
									);
								})}
						</ScrollView>
					</Pressable>
				</Pressable>
			</Modal>
		</View>
	);
}

const styles = StyleSheet.create({
	sectionKicker: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	banner: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
	card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	rowCenter: { flexDirection: "row", alignItems: "center", gap: 6 },
	actionBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9 },
	toggleRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
	switchPill: { borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 },
	smallBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 4 },
	chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	appChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
	urlInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
	urlInput: { flex: 1, borderWidth: 1, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8, fontSize: 13 },
	addBtn: { width: 38, height: 38, borderRadius: 9, alignItems: "center", justifyContent: "center" },
	urlRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
	modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.68)", justifyContent: "center", padding: 20 },
	modalCard: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
});
