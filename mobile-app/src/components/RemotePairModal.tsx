import React, { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Linking,
	Modal,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Flashlight, QrCode, Radio, X } from "lucide-react-native";
import { loadSyncConfig } from "../lib/secure-config";
import { pairAndSyncWithQr, pairRemoteDesktop } from "../lib/sync";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "./DialogProvider";

export function RemotePairModal({
	visible,
	onClose,
	onPaired,
}: {
	visible: boolean;
	onClose: () => void;
	onPaired: (serverUrl: string) => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [permission, requestPermission] = useCameraPermissions();
	const [tab, setTab] = useState<"scan" | "manual">("scan");
	const [torch, setTorch] = useState(false);
	const [manualUrl, setManualUrl] = useState("http://192.168.0.100:3456");
	const [manualCode, setManualCode] = useState("");
	const [busy, setBusy] = useState(false);
	const scanLockRef = useRef(false);

	useEffect(() => {
		if (!visible) {
			scanLockRef.current = false;
			setTorch(false);
			return;
		}
		scanLockRef.current = false;
		void loadSyncConfig().then((cfg) => {
			if (cfg.serverUrl) setManualUrl(cfg.serverUrl);
		});
	}, [visible]);

	const handleBarcode = async ({ data }: { data: string }) => {
		if (scanLockRef.current || busy) return;
		scanLockRef.current = true;
		setBusy(true);
		haptic.tap();
		try {
			const res = await pairAndSyncWithQr(data);
			haptic.success();
			dialog.toast(`Connected · ↓${res.sync.pulledChats}/${res.sync.pulledNodes}/${res.sync.pulledCards}`, "success");
			onPaired(res.serverUrl);
		} catch (err) {
			haptic.warning();
			dialog.toast(err instanceof Error ? err.message : "Could not pair from QR", "error");
			scanLockRef.current = false;
		} finally {
			setBusy(false);
		}
	};

	const handleManualPair = async () => {
		if (busy) return;
		setBusy(true);
		haptic.tap();
		try {
			const res = await pairRemoteDesktop([manualUrl], manualCode);
			haptic.success();
			dialog.toast(`Connected · ↓${res.sync.pulledChats}/${res.sync.pulledNodes}/${res.sync.pulledCards}`, "success");
			onPaired(res.serverUrl);
		} catch (err) {
			haptic.warning();
			dialog.toast(err instanceof Error ? err.message : "Pairing failed", "error");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onClose}>
			<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
				<View style={[styles.header, { borderBottomColor: theme.hairline }]}>
					<Radio color={theme.accent} size={18} />
					<Text style={[styles.title, { color: theme.text }]}>Connect to Computer</Text>
					<Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
						<X color={theme.text} size={20} />
					</Pressable>
				</View>

				<View style={[styles.tabs, { borderBottomColor: theme.hairline }]}>
					<Pressable
						onPress={() => setTab("scan")}
						style={[styles.tabBtn, tab === "scan" && { borderBottomWidth: 2, borderBottomColor: theme.primaryBg }]}
					>
						<QrCode color={tab === "scan" ? theme.text : theme.textMuted} size={15} />
						<Text style={{ color: tab === "scan" ? theme.text : theme.textMuted, fontWeight: "600", fontSize: 13 }}>
							Scan QR
						</Text>
					</Pressable>
					<Pressable
						onPress={() => setTab("manual")}
						style={[styles.tabBtn, tab === "manual" && { borderBottomWidth: 2, borderBottomColor: theme.primaryBg }]}
					>
						<Text style={{ color: tab === "manual" ? theme.text : theme.textMuted, fontWeight: "600", fontSize: 13 }}>
							URL &amp; Code
						</Text>
					</Pressable>
				</View>

				{tab === "scan" ? (
					<View style={styles.scanWrap}>
						{!permission ? (
							<ActivityIndicator color={theme.textMuted} />
						) : !permission.granted ? (
							<View style={styles.permCard}>
								<Text style={[styles.permTitle, { color: theme.text }]}>Camera permission needed</Text>
								<Text style={{ color: theme.textMuted, fontSize: 13, textAlign: "center", lineHeight: 19 }}>
									Point your camera at the QR code in Desktop Remote Control or Settings → Mobile.
								</Text>
								<Pressable
									onPress={() => {
										if (permission.canAskAgain) void requestPermission();
										else void Linking.openSettings();
									}}
									style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
								>
									<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
										{permission.canAskAgain ? "Allow Camera" : "Open Settings"}
									</Text>
								</Pressable>
								<Pressable onPress={() => setTab("manual")} style={{ paddingVertical: 8 }}>
									<Text style={{ color: theme.accent, fontSize: 13, fontWeight: "600" }}>
										Enter URL &amp; code instead
									</Text>
								</Pressable>
							</View>
						) : (
							<View style={{ flex: 1, width: "100%" }}>
								<CameraView
									style={StyleSheet.absoluteFill}
									facing="back"
									enableTorch={torch}
									barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
									onBarcodeScanned={(res) => void handleBarcode(res)}
								/>
								<View style={styles.hudOverlay}>
									<View style={styles.reticle} />
									<Text style={styles.hudText}>
										{busy ? "Pairing with computer…" : "Point at Desktop Remote Control QR"}
									</Text>
									<Pressable
										onPress={() => setTorch((v) => !v)}
										style={[styles.torchBtn, torch && { backgroundColor: "#ffffff" }]}
									>
										<Flashlight color={torch ? "#111111" : "#ffffff"} size={18} />
									</Pressable>
								</View>
							</View>
						)}
					</View>
				) : (
					<KeyboardAvoidingView
						style={{ flex: 1 }}
						behavior={Platform.OS === "ios" ? "padding" : "height"}
					>
						<View style={styles.manualWrap}>
							<Text style={{ color: theme.textMuted, fontSize: 13, lineHeight: 19 }}>
								Enter your computer&apos;s LAN, Tailscale, or Cloudflare/ngrok Tunnel URL and the 6-character code from Desktop Remote Control.
							</Text>
							<View style={{ gap: 6 }}>
								<Text style={[styles.label, { color: theme.textMuted }]}>SERVER / TUNNEL URL</Text>
								<TextInput
									value={manualUrl}
									onChangeText={setManualUrl}
									placeholder="https://xxx.trycloudflare.com or http://192.168.0.100:3456"
									placeholderTextColor={theme.textMuted}
									autoCapitalize="none"
									autoCorrect={false}
									style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }]}
								/>
							</View>
							<View style={{ gap: 6 }}>
								<Text style={[styles.label, { color: theme.textMuted }]}>6-CHARACTER PAIR CODE</Text>
								<TextInput
									value={manualCode}
									onChangeText={(t) => setManualCode(t.toUpperCase())}
									placeholder="ABC234"
									placeholderTextColor={theme.textMuted}
									autoCapitalize="characters"
									maxLength={8}
									style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text, letterSpacing: 4, fontWeight: "700" }]}
								/>
							</View>
							<Pressable
								disabled={busy || !manualUrl.trim() || !manualCode.trim()}
								onPress={() => void handleManualPair()}
								style={[
									styles.primaryBtn,
									{
										backgroundColor:
											!busy && manualUrl.trim() && manualCode.trim() ? theme.primaryBg : theme.hairline,
									},
								]}
							>
								{busy ? (
									<ActivityIndicator color={theme.primaryFg} size="small" />
								) : (
									<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
										Pair &amp; Connect
									</Text>
								)}
							</Pressable>
						</View>
					</KeyboardAvoidingView>
				)}
			</SafeAreaView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	header: { height: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderBottomWidth: 1 },
	title: { flex: 1, fontSize: 16, fontWeight: "600" },
	closeBtn: { padding: 6 },
	tabs: { flexDirection: "row", borderBottomWidth: 1 },
	tabBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12 },
	scanWrap: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#000000" },
	permCard: { padding: 24, alignItems: "center", gap: 12 },
	permTitle: { fontSize: 16, fontWeight: "600" },
	hudOverlay: { flex: 1, alignItems: "center", justifyContent: "center", gap: 22, backgroundColor: "rgba(0,0,0,0.28)" },
	reticle: { width: 220, height: 220, borderWidth: 2, borderColor: "#ffffff", borderRadius: 20 },
	hudText: { color: "#ffffff", fontSize: 13, fontWeight: "600", backgroundColor: "rgba(0,0,0,0.58)", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99 },
	torchBtn: { width: 44, height: 44, borderRadius: 99, borderWidth: 1, borderColor: "#ffffff", backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
	manualWrap: { padding: 18, gap: 14 },
	label: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
	primaryBtn: { borderRadius: 10, paddingVertical: 13, alignItems: "center", justifyContent: "center" },
});
