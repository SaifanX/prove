import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Cloud, LogIn, LogOut, RefreshCw } from "lucide-react-native";
import {
	DEFAULT_PROVIDER_CONFIG,
	loadProviderConfig,
	saveProviderConfig,
} from "../lib/secure-config";
import {
	convexSyncBundle,
	loadLastCloudSync,
	type ConvexSession,
} from "../lib/convex-auth";
import { BUILTIN_THEMES, useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import type { ProviderConfig, ProviderId } from "../types";

const PROVIDERS: { id: ProviderId; label: string }[] = [
	{ id: "gemini", label: "Gemini" },
	{ id: "openai", label: "OpenAI" },
	{ id: "anthropic", label: "Anthropic" },
	{ id: "custom", label: "Custom" },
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
	const [cfg, setCfg] = useState<ProviderConfig>(DEFAULT_PROVIDER_CONFIG);
	const [lastSync, setLastSync] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);

	useEffect(() => {
		void (async () => {
			setCfg(await loadProviderConfig());
			setLastSync(await loadLastCloudSync());
		})();
	}, []);

	const save = async () => {
		await saveProviderConfig(cfg);
		dialog.toast("Keys saved securely on device", "success");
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

	return (
		<ScrollView style={[styles.root, { backgroundColor: theme.background }]} contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 32 }}>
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

			{/* BYOK AI Providers */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<Text style={[styles.groupLabel, { color: theme.textMuted }]}>PROVIDERS (BYOK)</Text>
				<View style={styles.chipRow}>
					{PROVIDERS.map((p) => {
						const active = cfg.activeProvider === p.id;
						return (
							<Pressable
								key={p.id}
								onPress={() => setCfg({ ...cfg, activeProvider: p.id })}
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

				{cfg.activeProvider === "gemini" && (
					<>
						<TextInput
							value={cfg.geminiKey}
							onChangeText={(v) => setCfg({ ...cfg, geminiKey: v })}
							placeholder="Gemini API key"
							placeholderTextColor={theme.textMuted}
							secureTextEntry
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.geminiModel}
							onChangeText={(v) => setCfg({ ...cfg, geminiModel: v })}
							placeholder="gemini-2.5-flash"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
					</>
				)}
				{cfg.activeProvider === "openai" && (
					<>
						<TextInput
							value={cfg.openaiKey}
							onChangeText={(v) => setCfg({ ...cfg, openaiKey: v })}
							placeholder="OpenAI API key"
							placeholderTextColor={theme.textMuted}
							secureTextEntry
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.openaiModel}
							onChangeText={(v) => setCfg({ ...cfg, openaiModel: v })}
							placeholder="gpt-4o-mini"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
					</>
				)}
				{cfg.activeProvider === "anthropic" && (
					<>
						<TextInput
							value={cfg.anthropicKey}
							onChangeText={(v) => setCfg({ ...cfg, anthropicKey: v })}
							placeholder="Anthropic API key"
							placeholderTextColor={theme.textMuted}
							secureTextEntry
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.anthropicModel}
							onChangeText={(v) => setCfg({ ...cfg, anthropicModel: v })}
							placeholder="claude-3-5-sonnet-latest"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
					</>
				)}
				{cfg.activeProvider === "custom" && (
					<>
						<TextInput
							value={cfg.customBaseUrl}
							onChangeText={(v) => setCfg({ ...cfg, customBaseUrl: v })}
							placeholder="https://api.example.com/v1"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.customKey}
							onChangeText={(v) => setCfg({ ...cfg, customKey: v })}
							placeholder="API key (optional)"
							placeholderTextColor={theme.textMuted}
							secureTextEntry
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<TextInput
							value={cfg.customModel}
							onChangeText={(v) => setCfg({ ...cfg, customModel: v })}
							placeholder="Model ID"
							placeholderTextColor={theme.textMuted}
							autoCapitalize="none"
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
					</>
				)}

				<Pressable style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]} onPress={() => void save()}>
					<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>Save Keys Securely</Text>
				</Pressable>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	group: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
	groupLabel: { fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
	pill: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
	hint: { fontSize: 12, lineHeight: 17 },
	input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
	primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 8, paddingVertical: 11 },
	secondaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 8, borderWidth: 1, paddingVertical: 10 },
	meta: { fontSize: 11 },
	chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	chip: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 11, paddingVertical: 6 },
	themeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	themeCard: { width: "48%", borderRadius: 9, padding: 10, gap: 6 },
	swatches: { flexDirection: "row", gap: 5 },
	dot: { width: 10, height: 10, borderRadius: 99 },
	themeName: { fontSize: 11, fontWeight: "600" },
});
