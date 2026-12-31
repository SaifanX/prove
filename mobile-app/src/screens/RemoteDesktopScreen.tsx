import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

const RemoteWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;
import { ArrowLeft, Power, RefreshCw, Unplug } from "lucide-react-native";
import { disconnectRemoteDesktop, syncWithDesktop } from "../lib/sync";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "../components/DialogProvider";
import type { DesktopSyncConfig } from "../types";

export function RemoteDesktopScreen({
	config,
	onCloseToNative,
	onDisconnected,
	onSynced,
}: {
	config: DesktopSyncConfig;
	onCloseToNative: () => void;
	onDisconnected: () => void;
	onSynced: () => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const webRef = useRef<{ goBack: () => void; reload: () => void } | null>(null);
	const [canGoBack, setCanGoBack] = useState(false);
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [disconnecting, setDisconnecting] = useState(false);

	const base = config.serverUrl.trim().replace(/\/+$/, "");
	const token = config.deviceToken ?? "";
	const entryUrl = `${base}/companion/connect?companion=1&token=${encodeURIComponent(token)}#token=${encodeURIComponent(token)}`;
	const hostLabel = (() => {
		try {
			return new URL(base).host;
		} catch {
			return base;
		}
	})();

	useEffect(() => {
		const sub = BackHandler.addEventListener("hardwareBackPress", () => {
			if (canGoBack && webRef.current) {
				webRef.current.goBack();
				return true;
			}
			onCloseToNative();
			return true;
		});
		return () => sub.remove();
	}, [canGoBack, onCloseToNative]);

	// Prevent loading spinner from spinning forever if LAN drops or WebView stalls
	useEffect(() => {
		if (!loading) return;
		const timer = setTimeout(() => {
			setLoading(false);
		}, 9000);
		return () => clearTimeout(timer);
	}, [loading]);

	const handleSyncNow = async () => {
		if (syncing) return;
		setSyncing(true);
		haptic.tap();
		try {
			const res = await syncWithDesktop(base, token);
			haptic.success();
			onSynced();
			dialog.toast(`Synced ↓${res.pulledChats}/${res.pulledNodes}/${res.pulledCards}`, "success");
		} catch (err) {
			haptic.warning();
			dialog.toast(err instanceof Error ? err.message : "Sync failed", "error");
		} finally {
			setSyncing(false);
		}
	};

	const handleDisconnect = async () => {
		if (disconnecting) return;
		setDisconnecting(true);
		haptic.tap();
		try {
			const res = await disconnectRemoteDesktop(true);
			onSynced();
			if (res.synced) {
				dialog.toast("Synced latest lessons offline · Disconnected", "success");
			} else {
				dialog.toast("Switched back to offline standalone mode");
			}
			onDisconnected();
		} finally {
			setDisconnecting(false);
		}
	};

	return (
		<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
			<View style={[styles.bar, { backgroundColor: theme.surface, borderBottomColor: theme.hairline }]}>
				<Pressable onPress={onCloseToNative} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Return to native mode">
					<ArrowLeft color={theme.text} size={18} />
				</Pressable>
				<View style={styles.statusWrap}>
					<View style={[styles.dot, { backgroundColor: loadError ? theme.error : theme.success }]} />
					<View style={{ flex: 1 }}>
						<Text style={[styles.hostTitle, { color: theme.text }]} numberOfLines={1}>
							Remote · {hostLabel}
						</Text>
						<Text style={[styles.hostSub, { color: theme.textMuted }]} numberOfLines={1}>
							All PC plugins, Claude/ACP &amp; PDFs active
						</Text>
					</View>
				</View>
				<Pressable onPress={() => void handleSyncNow()} disabled={syncing} style={styles.pillBtn} hitSlop={6}>
					{syncing ? <ActivityIndicator size="small" color={theme.text} /> : <RefreshCw color={theme.text} size={14} />}
					<Text style={{ color: theme.text, fontSize: 11, fontWeight: "600" }}>Sync</Text>
				</Pressable>
				<Pressable
					onPress={() => {
						setLoadError(null);
						setLoading(true);
						webRef.current?.reload();
					}}
					style={styles.iconBtn}
					hitSlop={6}
					accessibilityLabel="Reload remote desktop"
				>
					<Power color={theme.textMuted} size={16} />
				</Pressable>
				<Pressable
					onPress={() => void handleDisconnect()}
					disabled={disconnecting}
					style={[styles.disconnectBtn, { borderColor: theme.border }]}
					hitSlop={6}
				>
					{disconnecting ? (
						<ActivityIndicator size="small" color={theme.error} />
					) : (
						<>
							<Unplug color={theme.error} size={13} />
							<Text style={{ color: theme.error, fontSize: 11, fontWeight: "600" }}>Disconnect</Text>
						</>
					)}
				</Pressable>
			</View>

			<View style={{ flex: 1, position: "relative" }}>
				<RemoteWebView
					ref={webRef}
					source={{ uri: entryUrl }}
					sharedCookiesEnabled
					thirdPartyCookiesEnabled
					domStorageEnabled
					javaScriptEnabled
					allowFileAccess
					mixedContentMode="always"
					originWhitelist={["*"]}
					injectedJavaScriptBeforeContentLoaded={`
						try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch {}
						true;
					`}
					onNavigationStateChange={(nav: WebViewNavigation) => setCanGoBack(nav.canGoBack)}
					onLoadStart={() => {
						setLoadError(null);
						setLoading(true);
					}}
					onLoadEnd={() => setLoading(false)}
					onError={(e: { nativeEvent?: { description?: string } }) => {
						setLoading(false);
						setLoadError(e?.nativeEvent?.description || `Could not reach ${hostLabel}. Ensure PC & phone share Wi-Fi (or use a Tunnel URL).`);
					}}
					onHttpError={(e: { nativeEvent?: { statusCode?: number } }) => {
						if ((e?.nativeEvent?.statusCode ?? 200) >= 500) {
							setLoading(false);
							setLoadError(`Desktop host returned HTTP ${e.nativeEvent?.statusCode}.`);
						}
					}}
					style={{ flex: 1, backgroundColor: theme.background }}
				/>
				{loading && !loadError && (
					<View style={styles.loaderOverlay} pointerEvents="none">
						<ActivityIndicator color={theme.accent} size="large" />
					</View>
				)}
				{loadError && (
					<View style={[styles.errorOverlay, { backgroundColor: theme.background }]}>
						<Text style={{ color: theme.error, fontSize: 15, fontWeight: "600" }}>Remote view unavailable</Text>
						<Text style={{ color: theme.textMuted, fontSize: 13, textAlign: "center", lineHeight: 19, maxWidth: 300 }}>
							{loadError}
						</Text>
						<View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
							<Pressable
								onPress={() => {
									setLoadError(null);
									setLoading(true);
									webRef.current?.reload();
								}}
								style={[styles.retryBtn, { backgroundColor: theme.primaryBg }]}
							>
								<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>Retry</Text>
							</Pressable>
							<Pressable
								onPress={onCloseToNative}
								style={[styles.retryBtn, { borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface }]}
							>
								<Text style={{ color: theme.text, fontWeight: "600", fontSize: 13 }}>Use Offline Mode</Text>
							</Pressable>
						</View>
					</View>
				)}
			</View>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	bar: { height: 52, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, borderBottomWidth: 1 },
	iconBtn: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
	statusWrap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7, minWidth: 0 },
	dot: { width: 8, height: 8, borderRadius: 99 },
	hostTitle: { fontSize: 13, fontWeight: "600" },
	hostSub: { fontSize: 10 },
	pillBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 7 },
	disconnectBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
	loaderOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.22)" },
	errorOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
	retryBtn: { borderRadius: 9, paddingHorizontal: 16, paddingVertical: 10 },
});
