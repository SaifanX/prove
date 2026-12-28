import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { QrCode, RefreshCw, Unlink } from "lucide-react-native";
import {
	DEFAULT_PROVIDER_CONFIG,
	loadProviderConfig,
	loadSyncConfig,
	saveProviderConfig,
} from "../lib/secure-config";
import { pairAndSyncWithQr, syncWithDesktop, unpairDesktop } from "../lib/sync";
import { BUILTIN_THEMES, useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import { QrPairModal } from "../components/QrPairModal";
import type { ProviderConfig, ProviderId } from "../types";

const PROVIDERS: { id: ProviderId; label: string }[] = [
	{ id: "gemini", label: "Gemini" },
	{ id: "openai", label: "OpenAI" },
	{ id: "anthropic", label: "Anthropic" },
	{ id: "custom", label: "Custom" },
];

export function SettingsScreen() {
	const { theme, setThemeId } = useTheme();
	const dialog = useDialog();
	const [cfg, setCfg] = useState<ProviderConfig>(DEFAULT_PROVIDER_CONFIG);
	const [serverUrl, setServerUrl] = useState("http://192.168.0.100:3456");
	const [paired, setPaired] = useState(false);
	const [lastSync, setLastSync] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [scannerOpen, setScannerOpen] = useState(false);

	const refreshSyncState = async () => {
		const s = await loadSyncConfig();
		setServerUrl(s.serverUrl);
		setPaired(Boolean(s.deviceToken));
		setLastSync(s.lastSyncedAt);
	};

	useEffect(() => {
		void (async () => {
			setCfg(await loadProviderConfig());
			await refreshSyncState();
		})();
	}, []);

	const save = async () => {
		await saveProviderConfig(cfg);
		dialog.toast("Keys saved securely on device", "success");
	};

	const handleQrScanned = async (data: string) => {
		setScannerOpen(false);
		setSyncing(true);
		try {
			const res = await pairAndSyncWithQr(data);
			await refreshSyncState();
			dialog.toast(
				`Paired & synced ↑${res.sync.pushedChats}/${res.sync.pushedNodes}/${res.sync.pushedCards} ↓${res.sync.pulledChats}/${res.sync.pulledNodes}/${res.sync.pulledCards}`,
				"success",
			);
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not pair from QR", "error");
		} finally {
			setSyncing(false);
		}
	};

	const runSync = async () => {
		setSyncing(true);
		try {
			const res = await syncWithDesktop(serverUrl);
			setLastSync(res.syncedAt);
			dialog.toast(
				`Synced ↑${res.pushedChats}/${res.pushedNodes}/${res.pushedCards} ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`,
				"success",
			);
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Could not reach desktop", "error");
		} finally {
			setSyncing(false);
		}
	};

	const handleUnpair = async () => {
		const ok = await dialog.confirm({
			title: "Unpair desktop?",
			message: "Your local data stays on your phone, but you'll need to scan the QR code again to sync.",
			confirmLabel: "Unpair",
			destructive: true,
		});
		if (!ok) return;
		await unpairDesktop();
		await refreshSyncState();
		dialog.toast("Desktop unpaired");
	};

	return (
		<ScrollView style={[styles.root, { backgroundColor: theme.background }]} contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 32 }}>
			{/* Desktop QR Pairing & Authenticated Sync */}
			<View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
				<View style={styles.rowBetween}>
					<Text style={[styles.groupLabel, { color: theme.textMuted }]}>DESKTOP COMPANION SYNC</Text>
					<View
						style={[
							styles.pill,
							{ borderColor: paired ? theme.success : theme.hairline, backgroundColor: theme.background },
						]}
					>
						<Text style={{ fontSize: 10, fontWeight: "600", color: paired ? theme.success : theme.textMuted }}>
							{paired ? "PAIRED" : "NOT PAIRED"}
						</Text>
					</View>
				</View>

				<Text style={[styles.hint, { color: theme.textMuted }]}>
					Scan the exact same QR code in Desktop Settings → Mobile to pair this phone and sync both ways automatically.
				</Text>

				<Pressable
					style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
					onPress={() => setScannerOpen(true)}
					disabled={syncing}
				>
					<QrCode color={theme.primaryFg} size={16} />
					<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>
						{paired ? "Re-scan QR Code" : "Scan QR to Pair & Sync"}
					</Text>
				</Pressable>

				{paired && (
					<>
						<Pressable
							style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
							onPress={() => void runSync()}
							disabled={syncing}
						>
							{syncing ? <ActivityIndicator color={theme.text} size="small" /> : <RefreshCw color={theme.text} size={15} />}
							<Text style={{ color: theme.text, fontWeight: "600", fontSize: 13 }}>
								{syncing ? "Syncing…" : "Sync Now"}
							</Text>
						</Pressable>
						<View style={styles.rowBetween}>
							<Text style={[styles.meta, { color: theme.textMuted, flex: 1 }]} numberOfLines={1}>
								{serverUrl}
								{lastSync ? ` · ${new Date(lastSync).toLocaleTimeString()}` : ""}
							</Text>
							<Pressable onPress={() => void handleUnpair()} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
								<Unlink color={theme.error} size={12} />
								<Text style={{ color: theme.error, fontSize: 11, fontWeight: "600" }}>Unpair</Text>
							</Pressable>
						</View>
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

			<QrPairModal
				visible={scannerOpen}
				onClose={() => setScannerOpen(false)}
				onScanned={(data) => void handleQrScanned(data)}
			/>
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
