import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Notifications from "expo-notifications";
import * as ImagePicker from "expo-image-picker";
import { haptic } from "../lib/haptics";
import {
	Bot,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	Clock,
	Cloud,
	Eye,
	EyeOff,
	KeyRound,
	List,
	LogIn,
	LogOut,
	Palette,
	QrCode,
	Radio,
	RefreshCw,
	ShieldCheck,
	Sparkles,
	Unplug,
	User,
	Waypoints,
	XCircle,
} from "lucide-react-native";
import {
	getCalibrationStats,
	getTotalUsageStats,
	listSyncConflicts,
	resolveSyncConflict,
	subscribeStoreChanges,
	type CalibrationStats,
	type UsageStats,
} from "../db/store";
import type { SyncConflictRecord } from "../types";
import {
	DEFAULT_AGENT_CONFIG,
	DEFAULT_PROVIDER_CONFIG,
	DEFAULT_SYNC_CONFIG,
	loadProviderConfig,
	loadSyncConfig,
	saveProviderConfig,
	saveSyncConfig,
} from "../lib/secure-config";
import { pingRemoteDesktop, syncWithDesktop, unpairDesktop } from "../lib/sync";
import {
	convexDeleteAccount,
	convexSyncBundle,
	getCloudSyncStatus,
	loadLastCloudSync,
	pushCloudProviderConfig,
	subscribeCloudSyncStatus,
	type CloudSyncSnapshot,
	type ConvexSession,
} from "../lib/convex-auth";
import { listProviderModels, testProviderConnection } from "../ai/providers";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import {
	getFocusPermissionStatus,
	openShieldPermission,
} from "../native/focusShield";
import type { FocusPermissionStatus } from "../types";
import { BUILTIN_THEMES, useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import type { AgentConfig, DesktopSyncConfig, ProviderConfig, ProviderId, ThinkingLevel, TutorStyle } from "../types";

const THINKING_LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high"];

type SectionId = "menu" | "profile" | "remote" | "usage" | "providers" | "agent" | "appearance" | "graph" | "permissions";

const PROVIDERS: { id: ProviderId; label: string }[] = [
	{ id: "gemini", label: "Gemini" },
	{ id: "openai", label: "OpenAI" },
	{ id: "anthropic", label: "Anthropic" },
	{ id: "custom", label: "Custom" },
];

const MODEL_PRESETS: Record<Exclude<ProviderId, "custom">, string[]> = {
	gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
	openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
	anthropic: ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest"],
};

const CUSTOM_URL_PRESETS: { label: string; url: string; model: string }[] = [
	{ label: "OpenRouter", url: "https://openrouter.ai/api/v1", model: "google/gemini-2.5-flash" },
	{ label: "Groq", url: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
];

const TUTOR_STYLES: { id: TutorStyle; label: string }[] = [
	{ id: "balanced", label: "Balanced" },
	{ id: "socratic", label: "Socratic" },
	{ id: "concise", label: "Concise" },
	{ id: "deep", label: "Deep" },
];

const CONTEXT_CHOICES = [8, 16, 24, 40] as const;

export function SettingsScreen({
	session,
	backHandlerRef,
	onSynced,
	onSignOut,
	onRequestAuth,
	onExitSettings,
	onOpenRemote,
	onOpenPairModal,
	onRemoteChanged,
}: {
	session: ConvexSession | null;
	backHandlerRef?: React.MutableRefObject<(() => boolean) | null>;
	onSynced?: () => void;
	onSignOut?: () => void;
	onRequestAuth?: () => void;
	onExitSettings?: () => void;
	onOpenRemote?: () => void;
	onOpenPairModal?: () => void;
	onRemoteChanged?: () => void;
}) {
	const { theme, setThemeId } = useTheme();
	const dialog = useDialog();
	const keyboardHeight = useKeyboardHeight();

	const [section, setSection] = useState<SectionId>("menu");
	const [pickingSlot, setPickingSlot] = useState<"strongModel" | "cheapModel" | "visionModel" | null>(null);
	const [cfg, setCfg] = useState<ProviderConfig>(DEFAULT_PROVIDER_CONFIG);
	const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
	const [lastSync, setLastSync] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [cloudStatus, setCloudStatus] = useState<CloudSyncSnapshot>(() => getCloudSyncStatus());

	useEffect(() => subscribeCloudSyncStatus(setCloudStatus), []);
	const [remoteCfg, setRemoteCfg] = useState<DesktopSyncConfig>(DEFAULT_SYNC_CONFIG);
	const [remoteUrlDraft, setRemoteUrlDraft] = useState("");
	const [remoteReachable, setRemoteReachable] = useState<boolean | null>(null);
	const [remoteBusy, setRemoteBusy] = useState(false);
	const [showKey, setShowKey] = useState(false);
	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
	const [fetchingModels, setFetchingModels] = useState(false);
	const [availableModels, setAvailableModels] = useState<string[]>([]);
	const [usage, setUsage] = useState<UsageStats | null>(null);
	const [calibration, setCalibration] = useState<CalibrationStats | null>(null);
	const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
	const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null);
	const [perms, setPerms] = useState<{ notif: string; camera: string; media: string }>({
		notif: "unknown",
		camera: "unknown",
		media: "unknown",
	});
	const [shieldPerms, setShieldPerms] = useState<FocusPermissionStatus>(() => getFocusPermissionStatus());

	const isDirty = savedSnapshot !== null && JSON.stringify(cfg) !== savedSnapshot;

	const refreshPerms = async () => {
		try {
			const [n, c, m] = await Promise.all([
				Notifications.getPermissionsAsync(),
				ImagePicker.getCameraPermissionsAsync(),
				ImagePicker.getMediaLibraryPermissionsAsync(),
			]);
			setPerms({ notif: n.status, camera: c.status, media: m.status });
		} catch { /* ignore */ }
		setShieldPerms(getFocusPermissionStatus());
	};

	useEffect(() => {
		void (async () => {
			const loaded = await loadProviderConfig();
			setCfg(loaded);
			setSavedSnapshot(JSON.stringify(loaded));
			setLastSync(await loadLastCloudSync());
			const rCfg = await loadSyncConfig();
			setRemoteCfg(rCfg);
			setRemoteUrlDraft(rCfg.serverUrl);
			if (rCfg.deviceToken) {
				const ping = await pingRemoteDesktop(rCfg);
				setRemoteReachable(ping.reachable && ping.authorized);
			}
			setUsage(await getTotalUsageStats());
			setCalibration(await getCalibrationStats());
			setConflicts(await listSyncConflicts());
			await refreshPerms();
		})();
	}, []);

	const save = useCallback(async (nextCfg = cfg, label = "Settings saved") => {
		const stamped: ProviderConfig = { ...nextCfg, updatedAt: new Date().toISOString() };
		setCfg(stamped);
		await saveProviderConfig(stamped);
		setSavedSnapshot(JSON.stringify(stamped));
		let pushedCloud = false;
		if (session) {
			pushedCloud = await pushCloudProviderConfig(stamped).catch(() => false);
		}
		dialog.toast(pushedCloud ? `${label} · Cloud` : label, "success");
	}, [cfg, dialog, session]);

	const promptUnsavedThen = useCallback((proceed: () => void) => {
		if (!isDirty) {
			proceed();
			return;
		}
		haptic.warning();
		dialog.actionSheet({
			title: "Save your settings?",
			subtitle: "You edited settings that haven't been saved yet.",
			actions: [
				{
					label: "Save changes",
					onPress: async () => {
						await save(cfg, "Settings saved");
						proceed();
					},
				},
				{
					label: "Discard edits",
					destructive: true,
					onPress: () => {
						if (savedSnapshot) {
							try {
								setCfg(JSON.parse(savedSnapshot) as ProviderConfig);
							} catch { /* ignore */ }
						}
						proceed();
					},
				},
			],
		});
	}, [isDirty, dialog, save, cfg, savedSnapshot]);

	useEffect(() => {
		if (!backHandlerRef) return;
		backHandlerRef.current = () => {
			if (pickingSlot) {
				setPickingSlot(null);
				return true;
			}
			if (section !== "menu") {
				promptUnsavedThen(() => setSection("menu"));
				return true;
			}
			if (isDirty) {
				promptUnsavedThen(() => onExitSettings?.());
				return true;
			}
			return false;
		};
		return () => {
			if (backHandlerRef) backHandlerRef.current = null;
		};
	}, [backHandlerRef, section, pickingSlot, isDirty, promptUnsavedThen, onExitSettings]);

	const updateAgent = (patch: Partial<AgentConfig>) => {
		setCfg((prev) => ({
			...prev,
			agent: { ...(prev.agent ?? DEFAULT_AGENT_CONFIG), ...patch },
		}));
	};

	const currentAgent = cfg.agent ?? DEFAULT_AGENT_CONFIG;

	const currentModelValue =
		cfg.activeProvider === "gemini"
			? cfg.geminiModel
			: cfg.activeProvider === "openai"
				? cfg.openaiModel
				: cfg.activeProvider === "anthropic"
					? cfg.anthropicModel
					: cfg.customModel;

	const setActiveModel = (model: string) => {
		if (cfg.activeProvider === "gemini") setCfg({ ...cfg, geminiModel: model });
		else if (cfg.activeProvider === "openai") setCfg({ ...cfg, openaiModel: model });
		else if (cfg.activeProvider === "anthropic") setCfg({ ...cfg, anthropicModel: model });
		else setCfg({ ...cfg, customModel: model });
		setTestResult(null);
	};

	const runTest = async () => {
		setTesting(true);
		setTestResult(null);
		try {
			const res = await testProviderConnection(cfg);
			if (res.ok) {
				setTestResult({ ok: true, text: `Connected to ${res.model} (${res.latencyMs}ms)` });
				dialog.toast(`Model ready: ${res.model}`, "success");
			} else {
				setTestResult({ ok: false, text: res.error || "Connection failed" });
				dialog.toast("Model test failed", "error");
			}
		} finally {
			setTesting(false);
		}
	};

	const runFetchModels = async () => {
		setFetchingModels(true);
		setAvailableModels([]);
		try {
			const models = await listProviderModels(cfg);
			setAvailableModels(models);
			if (models.length > 0) {
				const updated: ProviderConfig = {
					...cfg,
					cachedModels: { ...(cfg.cachedModels ?? {}), [cfg.activeProvider]: models },
				};
				setCfg(updated);
			}
			if (models.length === 0) dialog.toast("No chat models returned", "error");
			else dialog.toast(`Found ${models.length} models`, "success");
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not fetch models", "error");
		} finally {
			setFetchingModels(false);
		}
	};

	useEffect(() => {
		return subscribeStoreChanges((area) => {
			if (area === "sync") {
				void listSyncConflicts().then(setConflicts).catch(() => {});
			}
		});
	}, []);

	const runSync = async () => {
		setSyncing(true);
		try {
			const res = await convexSyncBundle();
			setLastSync(res.syncedAt);
			setConflicts(await listSyncConflicts());
			onSynced?.();
			dialog.toast(
				`Synced ↑${res.pushedChats}/${res.pushedNodes}/${res.pushedCards} ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`,
				"success",
			);
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not sync to cloud", "error");
		} finally {
			setSyncing(false);
		}
	};

	const handleResolveConflict = async (
		conflict: SyncConflictRecord,
		resolution: "keep_local" | "keep_remote" | "merge_both",
	) => {
		setResolvingConflictId(conflict.id);
		try {
			await resolveSyncConflict(conflict.id, resolution);
			setConflicts(await listSyncConflicts());
			onSynced?.();
			if (resolution !== "keep_remote") {
				await convexSyncBundle().catch(() => {});
			}
			dialog.toast("Conflict resolved", "success");
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not resolve conflict", "error");
		} finally {
			setResolvingConflictId(null);
		}
	};

	const handleSignOut = async () => {
		const ok = await dialog.confirm({
			title: "Sign out?",
			message: "Local cached data and keys on this device will be cleared so another account won't see your data.",
			confirmLabel: "Sign Out",
			destructive: true,
		});
		if (!ok) return;
		onSignOut?.();
	};

	const handleDeleteAccount = async () => {
		const ok = await dialog.confirm({
			title: "Delete account permanently?",
			message: "This immediately deletes your account and ALL synced chats, knowledge graph nodes, flashcards, notes, study history, and cloud keys. This cannot be undone.",
			confirmLabel: "Delete Forever",
			destructive: true,
		});
		if (!ok) return;
		try {
			await convexDeleteAccount();
			dialog.toast("Account & all data deleted", "success");
			onSignOut?.();
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not delete account", "error");
		}
	};

	const renderBackHeader = (title: string) => (
		<View style={styles.rowBetween}>
			<Pressable onPress={() => promptUnsavedThen(() => setSection("menu"))} style={styles.backRow} hitSlop={8}>
				<ChevronLeft color={theme.textMuted} size={18} />
				<Text style={[styles.backText, { color: theme.textMuted }]}>Settings</Text>
				<Text style={[styles.sectionTitle, { color: theme.text }]}>/ {title}</Text>
			</Pressable>
			{isDirty && (
				<Pressable
					onPress={() => void save(cfg, "Settings saved")}
					style={[styles.unsavedPill, { borderColor: theme.warning, backgroundColor: `${theme.warning}22` }]}
					hitSlop={6}
				>
					<Text style={{ fontSize: 10, fontWeight: "700", color: theme.warning }}>SAVE EDITS</Text>
				</Pressable>
			)}
		</View>
	);

	// ── Level 1: Grouped Dark Settings (matches Screenshot 4) ─────────────────
	if (section === "menu") {
		const topItems = [
			{
				id: "profile" as const,
				label: session ? session.username : "Manage account",
				sub: session ? "Profile, storage & sync" : "Sign in or create an account",
				Icon: User,
			},
			{
				id: "remote" as const,
				label: "Remote Computer",
				sub: remoteCfg.deviceToken
					? remoteReachable
						? `Connected · ${remoteCfg.serverUrl}`
						: `Paired · ${remoteCfg.serverUrl}`
					: "Pair via QR for plugins, Claude/ACP & PDFs",
				Icon: Radio,
			},
			{
				id: "usage" as const,
				label: "Usage & calibration",
				sub: usage ? `${usage.messages} msgs · ~${usage.estTokens.toLocaleString()} tokens` : "Stats & accuracy mirror",
				Icon: Clock,
			},
		];
		const prefItems = [
			{ id: "providers" as const, label: "Providers", sub: `${cfg.activeProvider.toUpperCase()}`, Icon: KeyRound },
			{ id: "agent" as const, label: "Agent", sub: currentAgent.style, Icon: Bot },
			{ id: "appearance" as const, label: "Theme", sub: theme.name, Icon: Palette },
			{ id: "graph" as const, label: "Graph", sub: currentAgent.autoExtractNodes ? "Auto-extract ON" : "Manual", Icon: Waypoints },
			{ id: "permissions" as const, label: "Permissions", sub: "Notifications, camera, files", Icon: ShieldCheck },
		];

		return (
			<ScrollView
				style={[styles.root, { backgroundColor: theme.background }]}
				contentContainerStyle={{ padding: 14, gap: 16, paddingBottom: 32 }}
			>
				<View style={[styles.iosGroup, { backgroundColor: theme.surface }]}>
					{topItems.map(({ id, label, sub, Icon }, idx) => (
						<Pressable
							key={id}
							onPress={() => setSection(id)}
							style={[
								styles.iosRow,
								idx < topItems.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.hairline },
							]}
						>
							<Icon color={theme.text} size={19} />
							<View style={{ flex: 1 }}>
								<Text style={[styles.menuLabel, { color: theme.text }]}>{label}</Text>
								<Text style={[styles.menuSub, { color: theme.textMuted }]} numberOfLines={1}>{sub}</Text>
							</View>
							<ChevronRight color={theme.textMuted} size={17} />
						</Pressable>
					))}
				</View>

				<View style={{ gap: 8 }}>
					<Text style={[styles.groupSectionLabel, { color: theme.textMuted }]}>Preferences</Text>
					<View style={[styles.iosGroup, { backgroundColor: theme.surface }]}>
						{prefItems.map(({ id, label, sub, Icon }, idx) => (
							<Pressable
								key={id}
								onPress={() => setSection(id)}
								style={[
									styles.iosRow,
									idx < prefItems.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.hairline },
								]}
							>
								<Icon color={theme.text} size={19} />
								<Text style={[styles.menuLabel, { color: theme.text, flex: 1 }]}>{label}</Text>
								<Text style={[styles.menuSub, { color: theme.textMuted, marginRight: 2 }]}>{sub}</Text>
								<ChevronRight color={theme.textMuted} size={17} />
							</Pressable>
						))}
					</View>
				</View>

				<Text style={[styles.footnote, { color: theme.textMuted }]}>
					Core plugins, community plugins, and desktop CLI integrations are desktop-only.
				</Text>
			</ScrollView>
		);
	}

	// ── Level 2: Focused Sub-Screen ───────────────────────────────────────────
	return (
		<>
		<ScrollView
			style={[styles.root, { backgroundColor: theme.background }]}
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 32 + keyboardHeight }}
		>
			{section === "providers" && (
				<>
					{renderBackHeader("Providers")}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: session ? theme.border : theme.hairline }]}>
						<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
							<Cloud color={session ? theme.success : theme.textMuted} size={15} />
							<Text style={[styles.hint, { color: session ? theme.text : theme.textMuted, flex: 1 }]}>
								{session
									? `Cloud Key Vault active for ${session.username}. Keys save to Prove Cloud and sync across devices.`
									: "Offline mode — sign in to store and sync API keys in Prove Cloud."}
							</Text>
						</View>
					</View>
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<View style={styles.rowBetween}>
							<Text style={[styles.groupLabel, { color: theme.textMuted }]}>MODEL API KEYS</Text>
							<Pressable onPress={() => setShowKey((v) => !v)} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
								{showKey ? <EyeOff color={theme.textMuted} size={13} /> : <Eye color={theme.textMuted} size={13} />}
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>{showKey ? "Hide" : "Show"}</Text>
							</Pressable>
						</View>

						<View style={styles.chipRow}>
							{PROVIDERS.map((p) => {
								const active = cfg.activeProvider === p.id;
								return (
									<Pressable
										key={p.id}
										onPress={() => {
											setCfg({ ...cfg, activeProvider: p.id });
											setAvailableModels([]);
											setTestResult(null);
										}}
										style={[
											styles.chip,
											{
												borderColor: active ? theme.text : theme.hairline,
												backgroundColor: active ? theme.primaryBg : theme.background,
											},
										]}
									>
										<Text style={{ color: active ? theme.primaryFg : theme.textMuted, fontSize: 12, fontWeight: "600" }}>
											{p.label}
										</Text>
									</Pressable>
								);
							})}
						</View>

						{cfg.activeProvider === "custom" && (
							<>
								<View style={styles.chipRow}>
									{CUSTOM_URL_PRESETS.map((p) => (
										<Pressable
											key={p.label}
											onPress={() => setCfg({ ...cfg, customBaseUrl: p.url, customModel: p.model })}
											style={[styles.presetChip, { borderColor: theme.hairline, backgroundColor: theme.background }]}
										>
											<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "600" }}>{p.label}</Text>
										</Pressable>
									))}
								</View>
								<TextInput
									value={cfg.customBaseUrl}
									onChangeText={(v) => setCfg({ ...cfg, customBaseUrl: v })}
									placeholder="https://api.example.com/v1"
									placeholderTextColor={theme.textMuted}
									autoCapitalize="none"
									autoCorrect={false}
									style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
								/>
							</>
						)}

						<TextInput
							value={
								cfg.activeProvider === "gemini"
									? cfg.geminiKey
									: cfg.activeProvider === "openai"
										? cfg.openaiKey
										: cfg.activeProvider === "anthropic"
											? cfg.anthropicKey
											: cfg.customKey
							}
							onChangeText={(v) => {
								if (cfg.activeProvider === "gemini") setCfg({ ...cfg, geminiKey: v });
								else if (cfg.activeProvider === "openai") setCfg({ ...cfg, openaiKey: v });
								else if (cfg.activeProvider === "anthropic") setCfg({ ...cfg, anthropicKey: v });
								else setCfg({ ...cfg, customKey: v });
							}}
							placeholder={
								cfg.activeProvider === "custom"
									? "API key (optional for local)"
									: `${cfg.activeProvider.charAt(0).toUpperCase() + cfg.activeProvider.slice(1)} API key`
							}
							placeholderTextColor={theme.textMuted}
							secureTextEntry={!showKey}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>

						<TextInput
							value={currentModelValue}
							onChangeText={setActiveModel}
							placeholder="Model ID"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>

						{cfg.activeProvider !== "custom" && (
							<View style={styles.chipRow}>
								{MODEL_PRESETS[cfg.activeProvider].map((m) => {
									const active = currentModelValue.trim() === m;
									return (
										<Pressable
											key={m}
											onPress={() => setActiveModel(m)}
											style={[
												styles.presetChip,
												{
													borderColor: active ? theme.text : theme.hairline,
													backgroundColor: active ? theme.surfaceAlt : theme.background,
												},
											]}
										>
											<Text style={{ color: active ? theme.text : theme.textMuted, fontSize: 11 }}>{m}</Text>
										</Pressable>
									);
								})}
							</View>
						)}

						{availableModels.length > 0 && (
							<View style={{ gap: 6 }}>
								<Text style={[styles.meta, { color: theme.textMuted }]}>AVAILABLE FROM YOUR KEY</Text>
								<View style={styles.chipRow}>
									{availableModels.map((m) => {
										const active = currentModelValue.trim() === m;
										return (
											<Pressable
												key={m}
												onPress={() => setActiveModel(m)}
												style={[
													styles.presetChip,
													{
														borderColor: active ? theme.text : theme.hairline,
														backgroundColor: active ? theme.surfaceAlt : theme.background,
													},
												]}
											>
												<Text style={{ color: active ? theme.text : theme.textMuted, fontSize: 11 }}>{m}</Text>
											</Pressable>
										);
									})}
								</View>
							</View>
						)}

						<View style={styles.btnRow}>
							<Pressable
								style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border, backgroundColor: theme.background }]}
								onPress={() => void runFetchModels()}
								disabled={fetchingModels}
							>
								{fetchingModels ? <ActivityIndicator color={theme.text} size="small" /> : <List color={theme.text} size={14} />}
								<Text style={{ color: theme.text, fontWeight: "600", fontSize: 12 }}>Fetch Models</Text>
							</Pressable>
							<Pressable
								style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border, backgroundColor: theme.background }]}
								onPress={() => void runTest()}
								disabled={testing}
							>
								{testing ? <ActivityIndicator color={theme.text} size="small" /> : <Sparkles color={theme.text} size={14} />}
								<Text style={{ color: theme.text, fontWeight: "600", fontSize: 12 }}>Test Model</Text>
							</Pressable>
						</View>

						{testResult && (
							<View
								style={[
									styles.resultBox,
									{ borderColor: testResult.ok ? theme.success : theme.error, backgroundColor: theme.background },
								]}
							>
								{testResult.ok ? <CheckCircle2 color={theme.success} size={14} /> : <XCircle color={theme.error} size={14} />}
								<Text style={{ flex: 1, fontSize: 12, color: testResult.ok ? theme.success : theme.error }}>
									{testResult.text}
								</Text>
							</View>
						)}

						<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save(cfg, "Keys saved securely")}>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								{isDirty ? "Save Keys Securely *" : "Save Keys Securely"}
							</Text>
						</Pressable>
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>VOICE DICTATION & WEB SEARCH</Text>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							Pick your preferred voice-to-text engine (Groq Whisper, OpenAI Whisper, or Deepgram) and add a Tavily key for live web search in chat.
						</Text>
						<View style={styles.chipRow}>
							{([
								["groq", "Groq Whisper"],
								["openai", "OpenAI Whisper"],
								["deepgram", "Deepgram"],
							] as const).map(([id, lbl]) => {
								const active = (cfg.sttProvider ?? "groq") === id;
								return (
									<Pressable
										key={id}
										onPress={() => setCfg({ ...cfg, sttProvider: id })}
										style={[
											styles.chip,
											{
												borderColor: active ? theme.text : theme.hairline,
												backgroundColor: active ? theme.primaryBg : theme.background,
											},
										]}
									>
										<Text style={{ color: active ? theme.primaryFg : theme.textMuted, fontSize: 11, fontWeight: "600" }}>
											{lbl}
										</Text>
									</Pressable>
								);
							})}
						</View>
						<TextInput
							value={cfg.groqKey ?? ""}
							onChangeText={(v) => setCfg({ ...cfg, groqKey: v })}
							placeholder="Groq API key (for Whisper)"
							placeholderTextColor={theme.textMuted}
							secureTextEntry={!showKey}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.deepgramKey ?? ""}
							onChangeText={(v) => setCfg({ ...cfg, deepgramKey: v })}
							placeholder="Deepgram API key (for Nova-2)"
							placeholderTextColor={theme.textMuted}
							secureTextEntry={!showKey}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.tavilyKey ?? ""}
							onChangeText={(v) => setCfg({ ...cfg, tavilyKey: v })}
							placeholder="Tavily API key (for live Web Search)"
							placeholderTextColor={theme.textMuted}
							secureTextEntry={!showKey}
							autoCapitalize="none"
							autoCorrect={false}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save(cfg, "Voice & Search keys saved")}>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								{isDirty ? "Save Voice & Search Keys *" : "Save Voice & Search Keys"}
							</Text>
						</Pressable>
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>SUBSCRIPTIONS & EXTERNAL CLI</Text>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							ChatGPT, GitHub Copilot, Grok OAuth, Claude Code, and Antigravity (ACP) require desktop browser sessions or local CLI binaries, so they are available on the Desktop app only. On mobile, use API keys above (Gemini, OpenAI, Anthropic, OpenRouter, or Groq).
						</Text>
					</View>
				</>
			)}

			{section === "agent" && (
				<>
					{renderBackHeader("Agent")}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>MODELS</Text>

						{([
							{ label: "Strong", hint: "The main model for your sessions", modelKey: "strongModel" as const, thinkKey: "strongThinking" as const },
							{ label: "Cheap", hint: "The assistants that research, build demos, and grade your work", modelKey: "cheapModel" as const, thinkKey: "cheapThinking" as const },
							{ label: "Vision", hint: "The assistants that draw and read PDFs", modelKey: "visionModel" as const, thinkKey: "visionThinking" as const },
						]).map((slot) => (
							<View key={slot.modelKey} style={{ gap: 6, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: theme.hairline }}>
								<Text style={[styles.fieldTitle, { color: theme.text }]}>{slot.label}</Text>
								<Text style={[styles.hint, { color: theme.textMuted }]}>{slot.hint}</Text>
								<Pressable
									onPress={() => {
										haptic.select();
										setPickingSlot(slot.modelKey);
									}}
									style={[styles.dropdownBtn, { backgroundColor: theme.background, borderColor: theme.border }]}
								>
									<Text style={{ color: currentAgent[slot.modelKey] ? theme.text : theme.textMuted, fontSize: 14, flex: 1 }} numberOfLines={1}>
										{currentAgent[slot.modelKey] || `${currentModelValue || "Provider default"} (default)`}
									</Text>
									<ChevronRight color={theme.textMuted} size={15} />
								</Pressable>
								<View style={styles.chipRow}>
									{THINKING_LEVELS.map((lvl) => {
										const active = (currentAgent[slot.thinkKey] ?? "medium") === lvl;
										return (
											<Pressable
												key={lvl}
												onPress={() => updateAgent({ [slot.thinkKey]: lvl })}
												style={[
													styles.presetChip,
													{
														borderColor: active ? theme.text : theme.hairline,
														backgroundColor: active ? theme.surfaceAlt : theme.background,
													},
												]}
											>
												<Text style={{ fontSize: 10, fontWeight: "600", color: active ? theme.text : theme.textMuted }}>
													{lvl}
												</Text>
											</Pressable>
										);
									})}
								</View>
							</View>
						))}

						<View style={styles.rowBetween}>
							<View style={{ flex: 1 }}>
								<Text style={[styles.fieldTitle, { color: theme.text }]}>Model catalog</Text>
								<Text style={[styles.hint, { color: theme.textMuted }]}>Check provider for available models</Text>
							</View>
							<Pressable
								onPress={() => void runFetchModels()}
								disabled={fetchingModels}
								style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.background, paddingHorizontal: 12 }]}
							>
								{fetchingModels ? <ActivityIndicator color={theme.text} size="small" /> : <RefreshCw color={theme.text} size={14} />}
							</Pressable>
						</View>

						<View style={styles.rowBetween}>
							<View style={{ flex: 1 }}>
								<Text style={[styles.fieldTitle, { color: theme.text }]}>Concurrent worker requests</Text>
								<Text style={[styles.hint, { color: theme.textMuted }]}>Max simultaneous background requests</Text>
							</View>
							<TextInput
								value={String(currentAgent.concurrentWorkers ?? 8)}
								onChangeText={(v) => {
									const n = parseInt(v.replace(/[^0-9]/g, ""), 10);
									updateAgent({ concurrentWorkers: Number.isFinite(n) && n > 0 ? Math.min(32, n) : 8 });
								}}
								keyboardType="number-pad"
								style={[styles.input, { width: 58, textAlign: "center", backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
							/>
						</View>
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>TOOLS</Text>

						{([
							{ key: "graphTools" as const, title: "Graph tools", sub: "Lets the tutor consult your knowledge map between sessions" },
							{ key: "sessionTools" as const, title: "Session tools", sub: "Lets the main agent search and query saved learning sessions" },
							{ key: "toolResearch" as const, title: "Research", sub: "Background web research worker" },
							{ key: "toolDemo" as const, title: "Demo", sub: "Interactive demo builder" },
							{ key: "toolVisual" as const, title: "Visual", sub: "Diagram & visual generator" },
							{ key: "toolPdf" as const, title: "PDF", sub: "PDF reading and extraction" },
						]).map((t) => {
							const on = currentAgent[t.key] !== false;
							return (
								<Pressable
									key={t.key}
									onPress={() => updateAgent({ [t.key]: !on })}
									style={[styles.toggleRow, { borderColor: theme.hairline, backgroundColor: theme.background }]}
								>
									<View style={{ flex: 1 }}>
										<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{t.title}</Text>
										<Text style={{ color: theme.textMuted, fontSize: 11 }}>{t.sub}</Text>
									</View>
									<View style={[styles.pill, { borderColor: on ? theme.success : theme.hairline }]}>
										<Text style={{ fontSize: 10, fontWeight: "700", color: on ? theme.success : theme.textMuted }}>
											{on ? "ON" : "OFF"}
										</Text>
									</View>
								</Pressable>
							);
						})}
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>TEACHING STYLE & CONTEXT</Text>
						<View style={styles.chipRow}>
							{TUTOR_STYLES.map((s) => {
								const active = currentAgent.style === s.id;
								return (
									<Pressable
										key={s.id}
										onPress={() => updateAgent({ style: s.id })}
										style={[
											styles.chip,
											{
												borderColor: active ? theme.text : theme.hairline,
												backgroundColor: active ? theme.primaryBg : theme.background,
											},
										]}
									>
										<Text style={{ color: active ? theme.primaryFg : theme.textMuted, fontSize: 12, fontWeight: "600" }}>
											{s.label}
										</Text>
									</Pressable>
								);
							})}
						</View>

						<View style={styles.chipRow}>
							{CONTEXT_CHOICES.map((n) => {
								const active = currentAgent.maxContextTurns === n;
								return (
									<Pressable
										key={n}
										onPress={() => updateAgent({ maxContextTurns: n })}
										style={[
											styles.presetChip,
											{
												borderColor: active ? theme.text : theme.hairline,
												backgroundColor: active ? theme.surfaceAlt : theme.background,
											},
										]}
									>
										<Text style={{ color: active ? theme.text : theme.textMuted, fontSize: 11, fontWeight: "600" }}>
											{n} msgs
										</Text>
									</Pressable>
								);
							})}
						</View>

						<TextInput
							value={currentAgent.customPrompt}
							onChangeText={(v) => updateAgent({ customPrompt: v })}
							placeholder="Custom tutor instructions (optional)…"
							placeholderTextColor={theme.textMuted}
							multiline
							style={[styles.input, { minHeight: 74, textAlignVertical: "top", backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>

						<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save(cfg, "Agent settings saved")}>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								{isDirty ? "Save Agent Settings *" : "Save Agent Settings"}
							</Text>
						</Pressable>
					</View>
				</>
			)}

			{section === "appearance" && (
				<>
					{renderBackHeader("Appearance")}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>THEMES</Text>
						<View style={styles.themeGrid}>
							{BUILTIN_THEMES.map((t) => {
								const active = t.id === theme.id;
								return (
									<Pressable
										key={t.id}
										onPress={() => setThemeId(t.id)}
										style={[
											styles.themeCard,
											{
												backgroundColor: t.background,
												borderColor: active ? theme.text : t.border,
												borderWidth: active ? 2 : 1,
											},
										]}
									>
										<View style={styles.swatches}>
											<View style={[styles.dot, { backgroundColor: t.surface }]} />
											<View style={[styles.dot, { backgroundColor: t.accent }]} />
											<View style={[styles.dot, { backgroundColor: t.text }]} />
										</View>
										<Text style={[styles.themeName, { color: t.text }]} numberOfLines={1}>
											{t.name}
										</Text>
									</Pressable>
								);
							})}
						</View>
					</View>
				</>
			)}

			{section === "graph" && (
				<>
					{renderBackHeader("Graph")}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>KNOWLEDGE GRAPH</Text>

						<Pressable
							onPress={() => updateAgent({ autoExtractNodes: !currentAgent.autoExtractNodes })}
							style={[styles.toggleRow, { borderColor: theme.hairline, backgroundColor: theme.background }]}
						>
							<View style={{ flex: 1 }}>
								<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Auto-extract graph nodes</Text>
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>Save new concepts from tutor replies automatically</Text>
							</View>
							<View style={[styles.pill, { borderColor: currentAgent.autoExtractNodes ? theme.success : theme.hairline }]}>
								<Text style={{ fontSize: 10, fontWeight: "700", color: currentAgent.autoExtractNodes ? theme.success : theme.textMuted }}>
									{currentAgent.autoExtractNodes ? "ON" : "OFF"}
								</Text>
							</View>
						</Pressable>

						<Pressable
							onPress={() => updateAgent({ graphShowLabels: currentAgent.graphShowLabels === false })}
							style={[styles.toggleRow, { borderColor: theme.hairline, backgroundColor: theme.background }]}
						>
							<View style={{ flex: 1 }}>
								<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Show node labels</Text>
								<Text style={{ color: theme.textMuted, fontSize: 11 }}>Display proposition names on the mobile canvas</Text>
							</View>
							<View style={[styles.pill, { borderColor: currentAgent.graphShowLabels !== false ? theme.success : theme.hairline }]}>
								<Text style={{ fontSize: 10, fontWeight: "700", color: currentAgent.graphShowLabels !== false ? theme.success : theme.textMuted }}>
									{currentAgent.graphShowLabels !== false ? "ON" : "OFF"}
								</Text>
							</View>
						</Pressable>

						<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save(cfg, "Graph settings saved")}>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								{isDirty ? "Save Graph Settings *" : "Save Graph Settings"}
							</Text>
						</Pressable>
					</View>
				</>
			)}

			{section === "profile" && (
				<>
					{renderBackHeader("Account")}
					{/* Profile header (matches Screenshot 5) */}
					<View style={styles.profileHeader}>
						<View style={[styles.avatarCircle, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
							<Text style={{ color: theme.text, fontSize: 28, fontWeight: "700" }}>
								{(session?.username ?? "LH").slice(0, 2).toUpperCase()}
							</Text>
						</View>
						<Text style={[styles.profileName, { color: theme.text }]}>
							{session ? session.username : "Offline Learner"}
						</Text>
					</View>

					<View style={[styles.iosGroup, { backgroundColor: theme.surface }]}>
						<View style={[styles.iosRow, { borderBottomWidth: 1, borderBottomColor: theme.hairline }]}>
							<Cloud color={theme.textMuted} size={18} />
							<View style={{ flex: 1 }}>
								<Text style={[styles.menuLabel, { color: theme.text }]}>Cloud Sync</Text>
								<Text style={[styles.menuSub, { color: session ? theme.success : theme.textMuted }]}>
									{session ? "Convex connected" : "Offline (local SQLite only)"}
								</Text>
							</View>
						</View>
						<View style={styles.iosRow}>
							<Waypoints color={theme.textMuted} size={18} />
							<Text style={[styles.menuLabel, { color: theme.text, flex: 1 }]}>Local data</Text>
							<Text style={[styles.menuSub, { color: theme.textMuted }]}>
								{usage ? `${usage.chats} chats · ${usage.nodes} nodes · ${usage.cards} cards` : "—"}
							</Text>
						</View>
					</View>

					{session ? (
						<View style={{ gap: 10 }}>
							<Pressable
								style={[styles.iosGroup, { backgroundColor: theme.surface }]}
								onPress={() => void handleSignOut()}
							>
								<View style={styles.iosRow}>
									<LogOut color={theme.text} size={18} />
									<Text style={[styles.menuLabel, { color: theme.text }]}>Log out</Text>
								</View>
							</Pressable>
							<Pressable
								style={[styles.iosGroup, { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.error }]}
								onPress={() => void handleDeleteAccount()}
							>
								<View style={styles.iosRow}>
									<LogOut color={theme.error} size={18} />
									<Text style={[styles.menuLabel, { color: theme.error }]}>Delete Account</Text>
								</View>
							</Pressable>
						</View>
					) : (
						<Pressable
							style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
							onPress={() => onRequestAuth?.()}
						>
							<LogIn color={theme.primaryFg} size={16} />
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
								Sign In / Create Account
							</Text>
						</Pressable>
					)}

					{/* Big SYNC bar at bottom with explicit 6-state live status + Conflict Resolver */}
					{conflicts.length > 0 && (
						<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.warning, borderWidth: 1, marginTop: 12 }]}>
							<Text style={[styles.groupLabel, { color: theme.warning }]}>
								CONFLICTS DETECTED ({conflicts.length})
							</Text>
							<Text style={[styles.hint, { color: theme.textMuted }]}>
								Same fields were edited offline on two devices. Pick which version to keep or merge both:
							</Text>
							{conflicts.map((c) => (
								<View
									key={c.id}
									style={{
										borderTopWidth: 1,
										borderTopColor: theme.hairline,
										paddingTop: 10,
										gap: 6,
									}}
								>
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "700" }}>
										{c.entityKind.toUpperCase()} · {c.title}
									</Text>
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>
										Changed fields: {c.conflictFields.join(", ")}
									</Text>
									<View style={styles.btnRow}>
										<Pressable
											onPress={() => void handleResolveConflict(c, "keep_local")}
											disabled={resolvingConflictId === c.id}
											style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border }]}
										>
											<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>Keep Local</Text>
										</Pressable>
										<Pressable
											onPress={() => void handleResolveConflict(c, "keep_remote")}
											disabled={resolvingConflictId === c.id}
											style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border }]}
										>
											<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>Keep Cloud</Text>
										</Pressable>
										<Pressable
											onPress={() => void handleResolveConflict(c, "merge_both")}
											disabled={resolvingConflictId === c.id}
											style={[styles.primaryBtn, { flex: 1, backgroundColor: theme.primaryBg, paddingVertical: 8 }]}
										>
											<Text style={{ color: theme.primaryFg, fontSize: 11, fontWeight: "700" }}>Merge Both</Text>
										</Pressable>
									</View>
								</View>
							))}
						</View>
					)}
					{session && (
						<View style={{ gap: 6, marginTop: 12 }}>
							<Pressable
								style={[styles.syncBarBtn, { backgroundColor: theme.primaryBg }]}
								onPress={() => void runSync()}
								disabled={syncing || cloudStatus.state === "syncing"}
							>
								{syncing || cloudStatus.state === "syncing" ? (
									<ActivityIndicator color={theme.primaryFg} size="small" />
								) : (
									<RefreshCw color={theme.primaryFg} size={16} />
								)}
								<Text style={{ color: theme.primaryFg, fontWeight: "700", fontSize: 15, letterSpacing: 0.6 }}>
									{syncing || cloudStatus.state === "syncing"
										? "SYNCING…"
										: cloudStatus.state === "failed" || cloudStatus.state === "offline"
											? "RETRY SYNC"
											: cloudStatus.state === "conflict"
												? "RESOLVE CONFLICTS ABOVE"
												: "SYNC"}
								</Text>
							</Pressable>
							<Text
								style={[
									styles.meta,
									{
										color:
											cloudStatus.state === "conflict"
												? theme.warning
												: cloudStatus.state === "failed"
													? theme.error
													: cloudStatus.state === "offline" || cloudStatus.state === "saved_local"
														? theme.warning
														: theme.textMuted,
										textAlign: "center",
									},
								]}
							>
								{cloudStatus.state === "synced" && (cloudStatus.lastSyncedAt || lastSync)
									? `Synced · Last synced ${new Date(cloudStatus.lastSyncedAt ?? lastSync!).toLocaleTimeString()}`
									: cloudStatus.label}
							</Text>
							<Text style={[styles.meta, { color: theme.textMuted, textAlign: "center" }]}>
								Chats, Knowledge Graph, Flashcards &amp; Study activity sync cross-device
							</Text>
						</View>
					)}
				</>
			)}

			{section === "remote" && (
				<>
					{renderBackHeader("Remote Computer")}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<View style={styles.rowBetween}>
							<Text style={[styles.groupLabel, { color: theme.textMuted }]}>DESKTOP HYBRID REMOTE CONTROL</Text>
							<Text
								style={{
									fontSize: 11,
									fontWeight: "700",
									color: !remoteCfg.deviceToken
										? theme.textMuted
										: remoteReachable
											? theme.success
											: theme.warning,
								}}
							>
								{!remoteCfg.deviceToken ? "NOT PAIRED" : remoteReachable ? "ONLINE" : "OFFLINE"}
							</Text>
						</View>
						<Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 18 }}>
							When connected to your computer, access all Desktop core &amp; community plugins, Antigravity (ACP), Claude Code CLI, ChatGPT/Copilot, and PDF tools. Disconnecting keeps all local capabilities &amp; synced lessons intact.
						</Text>
						{remoteCfg.deviceToken && remoteReachable && onOpenRemote && (
							<Pressable
								onPress={() => {
									haptic.tap();
									onOpenRemote();
								}}
								style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
							>
								<Radio color={theme.primaryFg} size={16} />
								<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
									Open Full Remote Workspace
								</Text>
							</Pressable>
						)}
						<Pressable
							onPress={() => {
								haptic.tap();
								onOpenPairModal?.();
							}}
							style={[
								remoteCfg.deviceToken && remoteReachable ? styles.secondaryBtn : styles.primaryBtn,
								{
									borderColor: theme.border,
									backgroundColor:
										remoteCfg.deviceToken && remoteReachable ? theme.background : theme.primaryBg,
								},
							]}
						>
							<QrCode
								color={remoteCfg.deviceToken && remoteReachable ? theme.text : theme.primaryFg}
								size={16}
							/>
							<Text
								style={{
									color: remoteCfg.deviceToken && remoteReachable ? theme.text : theme.primaryFg,
									fontWeight: "600",
									fontSize: 14,
								}}
							>
								{remoteCfg.deviceToken ? "Scan New QR / Re-pair" : "Scan QR / Pair Computer"}
							</Text>
						</Pressable>
					</View>

					{remoteCfg.deviceToken && (
						<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Text style={[styles.groupLabel, { color: theme.textMuted }]}>SERVER / TUNNEL ADDRESS</Text>
							<TextInput
								value={remoteUrlDraft}
								onChangeText={setRemoteUrlDraft}
								placeholder="https://xxx.trycloudflare.com or http://192.168.0.100:3456"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="none"
								autoCorrect={false}
								style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
							/>
							<View style={{ flexDirection: "row", gap: 8 }}>
								<Pressable
									disabled={remoteBusy}
									onPress={() => {
										void (async () => {
											setRemoteBusy(true);
											try {
												const cleanUrl = remoteUrlDraft.trim().replace(/\/+$/, "");
												const nextCfg = { ...remoteCfg, serverUrl: cleanUrl };
												await saveSyncConfig(nextCfg);
												setRemoteCfg(nextCfg);
												const ping = await pingRemoteDesktop(nextCfg);
												const ok = ping.reachable && ping.authorized;
												setRemoteReachable(ok);
												onRemoteChanged?.();
												dialog.toast(
													ok ? `Connected (${ping.latencyMs ?? 0}ms)` : ping.error || "Desktop unreachable",
													ok ? "success" : "error",
												);
											} finally {
												setRemoteBusy(false);
											}
										})();
									}}
									style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border, backgroundColor: theme.background }]}
								>
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>
										{remoteBusy ? "Checking…" : "Test & Save URL"}
									</Text>
								</Pressable>
								<Pressable
									disabled={remoteBusy}
									onPress={() => {
										void (async () => {
											setRemoteBusy(true);
											try {
												const res = await syncWithDesktop(remoteUrlDraft.trim());
												onSynced?.();
												onRemoteChanged?.();
												dialog.toast(`Synced ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`, "success");
											} catch (err) {
												dialog.toast(err instanceof Error ? err.message : "Sync failed", "error");
											} finally {
												setRemoteBusy(false);
											}
										})();
									}}
									style={[styles.secondaryBtn, { flex: 1, borderColor: theme.border, backgroundColor: theme.background }]}
								>
									<RefreshCw color={theme.text} size={14} />
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Sync with PC</Text>
								</Pressable>
							</View>
							<Pressable
								disabled={remoteBusy}
								onPress={() => {
									void (async () => {
										const ok = await dialog.confirm({
											title: "Unpair computer?",
											message: "Your local lessons, flashcards, and standalone features will stay on your phone.",
											confirmLabel: "Unpair",
											destructive: true,
										});
										if (!ok) return;
										await unpairDesktop();
										const updated = await loadSyncConfig();
										setRemoteCfg(updated);
										setRemoteReachable(false);
										onRemoteChanged?.();
										dialog.toast("Computer unpaired");
									})();
								}}
								style={[styles.secondaryBtn, { borderColor: theme.error, backgroundColor: theme.background }]}
							>
								<Unplug color={theme.error} size={15} />
								<Text style={{ color: theme.error, fontSize: 13, fontWeight: "600" }}>Unpair Computer</Text>
							</Pressable>
						</View>
					)}
				</>
			)}

			{section === "usage" && (
				<>
					{renderBackHeader("Usage")}
					{/* Visual usage breakdown bars */}
					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>ACTIVITY MIX</Text>
						{(() => {
							const userM = usage?.userMessages ?? 0;
							const aiM = usage?.assistantMessages ?? 0;
							const totalM = Math.max(1, userM + aiM);
							const userPct = (userM / totalM) * 100;
							return (
								<View style={{ gap: 6 }}>
									<View style={styles.rowBetween}>
										<Text style={{ color: theme.textMuted, fontSize: 12 }}>{`You (${userM})`}</Text>
										<Text style={{ color: theme.textMuted, fontSize: 12 }}>{`Tutor (${aiM})`}</Text>
									</View>
									<View style={[styles.barTrack, { backgroundColor: theme.surfaceAlt }]}>
										<View style={{ width: `${userPct}%`, height: "100%", backgroundColor: theme.primaryBg }} />
									</View>
								</View>
							);
						})()}
						{(() => {
							const items: [string, number][] = [
								["Sessions", usage?.chats ?? 0],
								["Nodes", usage?.nodes ?? 0],
								["Flashcards", usage?.cards ?? 0],
							];
							const max = Math.max(1, ...items.map((x) => x[1]));
							return items.map(([label, val]) => (
								<View key={label} style={{ gap: 4 }}>
									<View style={styles.rowBetween}>
										<Text style={{ color: theme.text, fontSize: 12, fontWeight: "500" }}>{label}</Text>
										<Text style={{ color: theme.textMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{val}</Text>
									</View>
									<View style={[styles.barTrack, { backgroundColor: theme.background }]}>
										<View style={{ width: `${Math.max(val > 0 ? 4 : 0, (val / max) * 100)}%`, height: "100%", backgroundColor: theme.textMuted, borderRadius: 99 }} />
									</View>
								</View>
							));
						})()}
						<View style={[styles.rowBetween, { borderTopWidth: 1, borderTopColor: theme.hairline, paddingTop: 10 }]}>
							<Text style={{ color: theme.textMuted, fontSize: 12 }}>Estimated total tokens</Text>
							<Text style={{ color: theme.text, fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
								{(usage?.estTokens ?? 0).toLocaleString()}
							</Text>
						</View>
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<Text style={[styles.groupLabel, { color: theme.textMuted }]}>CALIBRATION MIRROR</Text>
						{calibration && calibration.total > 0 ? (
							<>
								<Text style={{ color: theme.text, fontSize: 15, fontWeight: "600", lineHeight: 22 }}>
									{calibration.highConfTotal > 0
										? `When you say 75%+, you're right ${Math.round((calibration.highConfCorrect / calibration.highConfTotal) * 100)}% of the time (${calibration.highConfCorrect}/${calibration.highConfTotal}).`
										: `Overall quiz accuracy: ${Math.round((calibration.correct / calibration.total) * 100)}% (${calibration.correct}/${calibration.total}).`}
								</Text>
								<View style={{ gap: 4 }}>
									<View style={styles.rowBetween}>
										<Text style={{ color: theme.textMuted, fontSize: 11 }}>Overall accuracy</Text>
										<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>
											{`${Math.round((calibration.correct / calibration.total) * 100)}%`}
										</Text>
									</View>
									<View style={[styles.barTrack, { backgroundColor: theme.background }]}>
										<View style={{ width: `${(calibration.correct / calibration.total) * 100}%`, height: "100%", backgroundColor: theme.success, borderRadius: 99 }} />
									</View>
								</View>
								<Text style={[styles.hint, { color: theme.textMuted }]}>
									Tracked automatically whenever you submit a quiz with a confidence rating.
								</Text>
							</>
						) : (
							<Text style={[styles.hint, { color: theme.textMuted }]}>
								Answer a few quiz questions with confidence ratings to see how well your confidence matches reality.
							</Text>
						)}
					</View>
				</>
			)}

			{section === "permissions" && (
				<>
					{renderBackHeader("Permissions")}
					<View style={[styles.iosGroup, { backgroundColor: theme.surface }]}>
						{([
							{
								label: "Notifications",
								status: perms.notif,
								onRequest: async () => {
									await Notifications.requestPermissionsAsync();
									await refreshPerms();
								},
								onTest: async () => {
									haptic.tap();
									const p = await Notifications.requestPermissionsAsync();
									if (!p.granted) {
										dialog.toast("Allow notifications first", "error");
										return;
									}
									await Notifications.scheduleNotificationAsync({
										content: {
											title: "Prove Test",
											body: "Notifications are working on this phone.",
										},
										trigger: null,
									});
									await refreshPerms();
									haptic.success();
									dialog.toast("Test notification sent!", "success");
								},
							},
							{
								label: "Camera",
								status: perms.camera,
								onRequest: async () => {
									await ImagePicker.requestCameraPermissionsAsync();
									await refreshPerms();
								},
								onTest: async () => {
									haptic.tap();
									const p = await ImagePicker.requestCameraPermissionsAsync();
									await refreshPerms();
									if (!p.granted) {
										dialog.toast("Camera permission denied", "error");
										return;
									}
									dialog.toast("Camera permission OK", "success");
								},
							},
							{
								label: "Photos & files",
								status: perms.media,
								onRequest: async () => {
									await ImagePicker.requestMediaLibraryPermissionsAsync();
									await refreshPerms();
								},
								onTest: async () => {
									haptic.tap();
									const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
									await refreshPerms();
									if (!p.granted) {
										dialog.toast("Photos permission denied", "error");
										return;
									}
									dialog.toast("Photos & files permission OK", "success");
								},
							},
						]).map((p, idx, arr) => (
							<View
								key={p.label}
								style={[
									styles.iosRow,
									idx < arr.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.hairline },
								]}
							>
								<Pressable onPress={() => void p.onRequest()} style={{ flex: 1 }}>
									<Text style={[styles.menuLabel, { color: theme.text }]}>{p.label}</Text>
									<Text style={{ fontSize: 11, fontWeight: "600", color: p.status === "granted" ? theme.success : theme.textMuted }}>
										{p.status === "granted" ? "Allowed" : "Tap to allow"}
									</Text>
								</Pressable>
								<Pressable
									onPress={() => void p.onTest()}
									style={[styles.presetChip, { borderColor: theme.border, backgroundColor: theme.background, paddingHorizontal: 12, paddingVertical: 6 }]}
								>
									<Text style={{ color: theme.text, fontSize: 12, fontWeight: "600" }}>Test</Text>
								</Pressable>
							</View>
						))}
					</View>

					<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<View style={styles.rowBetween}>
							<Text style={[styles.groupLabel, { color: theme.textMuted }]}>FOCUS BLOCKER PERMISSIONS</Text>
							<Pressable onPress={() => void refreshPerms()} hitSlop={8}>
								<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>Refresh</Text>
							</Pressable>
						</View>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							{shieldPerms.nativeAvailable
								? "Grant these Android permissions so Focus Shield can block distracting apps and overlay during study sessions."
								: "Focus Shield native blocker requires the Prove Android APK (not Expo Go)."}
						</Text>
						{([
							{ key: "accessibility" as const, label: "Accessibility Service", desc: "Detects distracting apps & Shorts/Reels", granted: shieldPerms.accessibility },
							{ key: "overlay" as const, label: "Draw Over Apps", desc: "Shows instant 0ms focus lock overlay", granted: shieldPerms.overlay },
							{ key: "usageStats" as const, label: "Usage Access", desc: "Tracks daily app usage during study", granted: shieldPerms.usageStats },
							{ key: "battery" as const, label: "Unrestricted Battery", desc: "Keeps blocker active in background", granted: shieldPerms.batteryUnrestricted },
						]).map((item, idx, arr) => (
							<View
								key={item.key}
								style={[
									styles.iosRow,
									{ paddingHorizontal: 0 },
									idx < arr.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.hairline },
								]}
							>
								<View style={{ flex: 1 }}>
									<Text style={[styles.menuLabel, { color: theme.text }]}>{item.label}</Text>
									<Text style={{ fontSize: 11, color: item.granted ? theme.success : theme.textMuted }}>
										{item.granted ? "Enabled" : item.desc}
									</Text>
								</View>
								<Pressable
									onPress={() => {
										haptic.tap();
										openShieldPermission(item.key);
									}}
									style={[
										styles.presetChip,
										{
											borderColor: item.granted ? theme.success : theme.border,
											backgroundColor: theme.background,
											paddingHorizontal: 12,
											paddingVertical: 6,
										},
									]}
								>
									<Text style={{ color: item.granted ? theme.success : theme.text, fontSize: 12, fontWeight: "600" }}>
										{item.granted ? "OK" : "Enable"}
									</Text>
								</Pressable>
							</View>
						))}
					</View>
					<Pressable
						style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
						onPress={() => void Linking.openSettings()}
					>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>
							Open Android App Settings
						</Text>
					</Pressable>
				</>
			)}
		</ScrollView>

		<Modal visible={Boolean(pickingSlot)} transparent animationType="fade" onRequestClose={() => setPickingSlot(null)}>
			<Pressable style={styles.pickerBg} onPress={() => setPickingSlot(null)}>
				<Pressable style={[styles.pickerCard, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={(e) => e.stopPropagation()}>
					<Text style={[styles.fieldTitle, { color: theme.text, marginBottom: 4 }]}>
						Select {pickingSlot === "strongModel" ? "Strong" : pickingSlot === "cheapModel" ? "Cheap" : "Vision"} model
					</Text>
					<ScrollView style={{ maxHeight: 340 }}>
						{(() => {
							const presets =
								cfg.activeProvider === "custom"
									? [cfg.customModel.trim()].filter(Boolean)
									: MODEL_PRESETS[cfg.activeProvider];
							const list = [...new Set(["", ...availableModels, ...presets, currentModelValue.trim()])];
							return list.map((m) => {
								const label = m || "Use provider default";
								const active = pickingSlot ? (currentAgent[pickingSlot] ?? "") === m : false;
								return (
									<Pressable
										key={m || "__default__"}
										onPress={() => {
											if (pickingSlot) updateAgent({ [pickingSlot]: m });
											haptic.select();
											setPickingSlot(null);
										}}
										style={[
											styles.pickerRow,
											{ borderBottomColor: theme.hairline },
											active && { backgroundColor: theme.surfaceAlt },
										]}
									>
										<Text style={{ color: active ? theme.text : theme.textMuted, fontSize: 14, fontWeight: active ? "600" : "400" }}>
											{label}
										</Text>
									</Pressable>
								);
							});
						})()}
					</ScrollView>
				</Pressable>
			</Pressable>
		</Modal>
		</>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	iosGroup: { borderRadius: 18, overflow: "hidden" },
	iosRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 15 },
	groupSectionLabel: { fontSize: 13, fontWeight: "500", paddingHorizontal: 6 },
	profileHeader: { alignItems: "center", gap: 12, paddingVertical: 12 },
	avatarCircle: { width: 84, height: 84, borderRadius: 99, borderWidth: 1, alignItems: "center", justifyContent: "center" },
	profileName: { fontSize: 22, fontWeight: "700" },
	syncBarBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, paddingVertical: 15 },
	barTrack: { height: 7, borderRadius: 99, overflow: "hidden" },
	dropdownBtn: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 11 },
	pickerBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)", justifyContent: "center", padding: 20 },
	pickerCard: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 6 },
	pickerRow: { paddingVertical: 12, paddingHorizontal: 10, borderBottomWidth: 1 },
	menuRow: { flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, paddingVertical: 15 },
	menuLabel: { fontSize: 15, fontWeight: "600" },
	menuSub: { fontSize: 11, marginTop: 2 },
	footnote: { fontSize: 11, lineHeight: 16, textAlign: "center", paddingHorizontal: 16, marginTop: 12 },
	backRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 },
	unsavedPill: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
	backText: { fontSize: 13, fontWeight: "500" },
	sectionTitle: { fontSize: 14, fontWeight: "600" },
	group: { borderRadius: 18, padding: 15, gap: 10 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	btnRow: { flexDirection: "row", gap: 8 },
	groupLabel: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
	fieldTitle: { fontSize: 13, fontWeight: "600", marginTop: 2 },
	pill: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
	hint: { fontSize: 12, lineHeight: 17 },
	input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
	primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 8, paddingVertical: 11 },
	secondaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 8, borderWidth: 1, paddingVertical: 9 },
	resultBox: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
	meta: { fontSize: 11 },
	chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	chip: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 11, paddingVertical: 6 },
	presetChip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5 },
	toggleRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
	themeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	themeCard: { width: "48%", borderRadius: 9, padding: 10, gap: 6 },
	swatches: { flexDirection: "row", gap: 5 },
	dot: { width: 10, height: 10, borderRadius: 99 },
	themeName: { fontSize: 11, fontWeight: "600" },
});
