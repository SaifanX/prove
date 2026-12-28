import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { CheckCircle2, Cloud, Eye, EyeOff, List, LogIn, LogOut, RefreshCw, Sparkles, XCircle } from "lucide-react-native";
import {
	DEFAULT_AGENT_CONFIG,
	DEFAULT_PROVIDER_CONFIG,
	loadProviderConfig,
	saveProviderConfig,
} from "../lib/secure-config";
import {
	convexSyncBundle,
	loadLastCloudSync,
	type ConvexSession,
} from "../lib/convex-auth";
import { listProviderModels, testProviderConnection } from "../ai/providers";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";
import { BUILTIN_THEMES, useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import type { AgentConfig, ProviderConfig, ProviderId, TutorStyle } from "../types";

const TUTOR_STYLES: { id: TutorStyle; label: string }[] = [
	{ id: "balanced", label: "Balanced" },
	{ id: "socratic", label: "Socratic" },
	{ id: "concise", label: "Concise" },
	{ id: "deep", label: "Deep" },
];

const CONTEXT_CHOICES = [8, 16, 24, 40] as const;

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

export function SettingsScreen({
	session,
	onSynced,
	onSignOut,
	onRequestAuth,
}: {
	session: ConvexSession | null;
	onSynced?: () => void;
	onSignOut?: () => void;
	onRequestAuth?: () => void;
}) {
	const { theme, setThemeId } = useTheme();
	const dialog = useDialog();
	const keyboardHeight = useKeyboardHeight();

	const [cfg, setCfg] = useState<ProviderConfig>(DEFAULT_PROVIDER_CONFIG);
	const [lastSync, setLastSync] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [showKey, setShowKey] = useState(false);
	const [testing, setTesting] = useState(false);
	const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
	const [fetchingModels, setFetchingModels] = useState(false);
	const [availableModels, setAvailableModels] = useState<string[]>([]);

	useEffect(() => {
		void (async () => {
			setCfg(await loadProviderConfig());
			setLastSync(await loadLastCloudSync());
		})();
	}, []);

	const save = async (nextCfg = cfg) => {
		await saveProviderConfig(nextCfg);
		dialog.toast("Provider settings saved", "success");
	};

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
			await saveProviderConfig(cfg);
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
			await saveProviderConfig(cfg);
			const models = await listProviderModels(cfg);
			setAvailableModels(models);
			if (models.length === 0) dialog.toast("No chat models returned", "error");
			else dialog.toast(`Found ${models.length} models`, "success");
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not fetch models", "error");
		} finally {
			setFetchingModels(false);
		}
	};

	const runSync = async () => {
		setSyncing(true);
		try {
			const res = await convexSyncBundle();
			setLastSync(res.syncedAt);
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

	const handleSignOut = async () => {
		const ok = await dialog.confirm({
			title: "Sign out?",
			message: "Your local data stays on this device, and you can sign back in anytime to resume cloud sync.",
			confirmLabel: "Sign Out",
			destructive: true,
		});
		if (!ok) return;
		onSignOut?.();
	};

	const updateAgent = (patch: Partial<AgentConfig>) => {
		const next: ProviderConfig = {
			...cfg,
			agent: { ...(cfg.agent ?? DEFAULT_AGENT_CONFIG), ...patch },
		};
		setCfg(next);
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

	return (
		<ScrollView
			style={[styles.root, { backgroundColor: theme.background }]}
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 32 + keyboardHeight }}
		>
			{/* Account & Convex Cloud Sync */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.rowBetween}>
					<Text style={[styles.groupLabel, { color: theme.textMuted }]}>ACCOUNT & CLOUD SYNC</Text>
					<View
						style={[
							styles.pill,
							{ borderColor: session ? theme.success : theme.hairline, backgroundColor: theme.background },
						]}
					>
						<Text style={{ fontSize: 10, fontWeight: "600", color: session ? theme.success : theme.textMuted }}>
							{session ? "SIGNED IN" : "OFFLINE"}
						</Text>
					</View>
				</View>

				{session ? (
					<>
						<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
							<Cloud color={theme.text} size={16} />
							<Text style={{ color: theme.text, fontSize: 14, fontWeight: "600" }}>
								{session.username}
							</Text>
						</View>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							Your lessons, knowledge graph, and flashcards sync securely to your private Convex account.
						</Text>
						<Pressable
							style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
							onPress={() => void runSync()}
							disabled={syncing}
						>
							{syncing ? <ActivityIndicator color={theme.primaryFg} size="small" /> : <RefreshCw color={theme.primaryFg} size={15} />}
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								{syncing ? "Syncing…" : "Sync Now"}
							</Text>
						</Pressable>
						<View style={styles.rowBetween}>
							<Text style={[styles.meta, { color: theme.textMuted, flex: 1 }]} numberOfLines={1}>
								{lastSync ? `Last synced ${new Date(lastSync).toLocaleTimeString()}` : "Not synced yet"}
							</Text>
							<Pressable onPress={() => void handleSignOut()} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
								<LogOut color={theme.error} size={12} />
								<Text style={{ color: theme.error, fontSize: 11, fontWeight: "600" }}>Sign Out</Text>
							</Pressable>
						</View>
					</>
				) : (
					<>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							You are using LearnHarness offline. Create an account or sign in to back up and sync across devices.
						</Text>
						<Pressable
							style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
							onPress={() => onRequestAuth?.()}
						>
							<LogIn color={theme.primaryFg} size={15} />
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
								Sign In / Create Account
							</Text>
						</Pressable>
					</>
				)}
			</View>

			{/* BYOK AI Providers */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.rowBetween}>
					<Text style={[styles.groupLabel, { color: theme.textMuted }]}>AI PROVIDER & MODEL</Text>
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

				{/* Quick Preset Model Chips */}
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

				{/* Live Fetched Models from API Key */}
				{availableModels.length > 0 && (
					<View style={{ gap: 6 }}>
						<Text style={[styles.meta, { color: theme.textMuted }]}>AVAILABLE FROM YOUR KEY (TAP TO SELECT)</Text>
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

				<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save()}>
					<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>Save Keys Securely</Text>
				</Pressable>
			</View>

			{/* Agent Settings (mirrors desktop Agent tab) */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Text style={[styles.groupLabel, { color: theme.textMuted }]}>AGENT & TUTOR SETTINGS</Text>

				<Text style={[styles.meta, { color: theme.textMuted }]}>TEACHING STYLE</Text>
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

				<Text style={[styles.meta, { color: theme.textMuted }]}>CONTEXT WINDOW (MESSAGES SENT)</Text>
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

				<Pressable
					onPress={() => updateAgent({ autoExtractNodes: !currentAgent.autoExtractNodes })}
					style={[styles.toggleRow, { borderColor: theme.hairline, backgroundColor: theme.background }]}
				>
					<View style={{ flex: 1 }}>
						<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Auto-extract graph nodes</Text>
						<Text style={{ color: theme.textMuted, fontSize: 11 }}>Save concepts from tutor replies automatically</Text>
					</View>
					<View
						style={[
							styles.pill,
							{ borderColor: currentAgent.autoExtractNodes ? theme.success : theme.hairline },
						]}
					>
						<Text style={{ fontSize: 10, fontWeight: "700", color: currentAgent.autoExtractNodes ? theme.success : theme.textMuted }}>
							{currentAgent.autoExtractNodes ? "ON" : "OFF"}
						</Text>
					</View>
				</Pressable>

				<TextInput
					value={currentAgent.customPrompt}
					onChangeText={(v) => updateAgent({ customPrompt: v })}
					placeholder="Custom tutor instructions (optional)…"
					placeholderTextColor={theme.textMuted}
					multiline
					style={[styles.input, { minHeight: 74, textAlignVertical: "top", backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
				/>

				<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save()}>
					<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>Save Agent Settings</Text>
				</Pressable>
			</View>

			{/* Appearance / Themes (all 11 desktop themes) */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Text style={[styles.groupLabel, { color: theme.textMuted }]}>APPEARANCE</Text>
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
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	group: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	btnRow: { flexDirection: "row", gap: 8 },
	groupLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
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
