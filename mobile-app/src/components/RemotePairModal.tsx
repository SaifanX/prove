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
import { CheckCircle2, Flashlight, QrCode, Radio, RefreshCw, X } from "lucide-react-native";
import { loadSyncConfig } from "../lib/secure-config";
import { pairRemoteDesktopFast, parsePairingQr, syncWithDesktop } from "../lib/sync";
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
	const [manualUrl, setManualUrl] = useState("http://192.168.0.100:3000");
	const [manualCode, setManualCode] = useState("");
	const [busy, setBusy] = useState(false);
	// Captured QR state: hides CameraView immediately so user can put the phone down right after scanning
	const [capturedState, setCapturedState] = useState<{
		phase: "connecting" | "error";
		target: string;
		message?: string;
	} | null>(null);
	const scanLockRef = useRef(false);

	useEffect(() => {
		if (!visible) {
			scanLockRef.current = false;
			setTorch(false);
			setCapturedState(null);
			return;
		}
		scanLockRef.current = false;
		setCapturedState(null);
		void loadSyncConfig().then((cfg) => {
			if (cfg.serverUrl) setManualUrl(cfg.serverUrl);
		});
	}, [visible]);

	const completePairingAndBackgroundSync = (serverUrl: string) => {
		haptic.success();
		dialog.toast(`Connected to ${serverUrl.replace(/^https?:\/\//, "")}`, "success");
		onPaired(serverUrl);
		void syncWithDesktop(serverUrl).catch(() => {});
	};

	const handleBarcode = async ({ data }: { data: string }) => {
		if (scanLockRef.current || busy) return;
		const parsed = parsePairingQr(data);
		if (!parsed) return; // Ignore non-Prove QR codes without locking camera
		scanLockRef.current = true;
		setTorch(false);
		setBusy(true);
		haptic.tap();
		setCapturedState({ phase: "connecting", target: parsed.urls[0] ?? parsed.serverUrl });
		setManualUrl(parsed.urls[0] ?? parsed.serverUrl);
		setManualCode(parsed.code);

		try {
			const res = await pairRemoteDesktopFast(parsed.urls, parsed.code);
			completePairingAndBackgroundSync(res.serverUrl);
		} catch (err) {
			haptic.warning();
			const msg = err instanceof Error ? err.message : "Could not connect to computer.";
			setCapturedState({ phase: "error", target: parsed.urls.join(", "), message: msg });
			dialog.toast(msg, "error");
		} finally {
			setBusy(false);
		}
	};

	const handleManualPair = async () => {
		if (busy) return;
		setBusy(true);
		haptic.tap();
		try {
			const res = await pairRemoteDesktopFast([manualUrl], manualCode);
			completePairingAndBackgroundSync(res.serverUrl);
		} catch (err) {
			haptic.warning();
			dialog.toast(err instanceof Error ? err.message : "Pairing failed", "error");
		} finally {
			setBusy(false);
		}
	};

	const resetScan = () => {
		haptic.tap();
		scanLockRef.current = false;
		setCapturedState(null);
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
					<View style={[styles.scanWrap, capturedState && { backgroundColor: theme.background }]}>
						{capturedState ? (
							<View style={[styles.capturedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
								{capturedState.phase === "connecting" ? (
									<>
										<CheckCircle2 color={theme.success} size={34} />
										<Text style={[styles.permTitle, { color: theme.text }]}>QR captured — connecting…</Text>
										<Text style={{ color: theme.textMuted, fontSize: 12, textAlign: "center" }} numberOfLines={2}>
											{capturedState.target}
										</Text>
										<ActivityIndicator color={theme.accent} style={{ marginTop: 4 }} />
									</>
								) : (
									<>
										<Text style={[styles.permTitle, { color: theme.error }]}>Could not reach computer</Text>
										<Text style={{ color: theme.textMuted, fontSize: 12, textAlign: "center", lineHeight: 18 }}>
											{capturedState.message}
										</Text>
										<View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
											<Pressable
												onPress={resetScan}
												style={[styles.secondaryBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
											>
												<RefreshCw color={theme.text} size={14} />
												<Text style={{ color: theme.text, fontWeight: "600", fontSize: 13 }}>Scan again</Text>
											</Pressable>
											<Pressable
												onPress={() => {
													setCapturedState(null);
													scanLockRef.current = false;
													setTab("manual");
												}}
												style={[styles.secondaryBtn, { backgroundColor: theme.primaryBg, borderColor: theme.primaryBg }]}
											>
												<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 13 }}>Edit URL</Text>
											</Pressable>
										</View>
									</>
								)}
							</View>
						) : !permission ? (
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
									<Text style={styles.hudText}>Point at Desktop Remote Control QR — captures automatically</Text>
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
									placeholder="https://xxx.trycloudflare.com or http://192.168.0.100:3000"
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
	capturedCard: { width: "86%", borderWidth: 1, borderRadius: 16, padding: 22, alignItems: "center", gap: 10 },
	permCard: { padding: 24, alignItems: "center", gap: 12 },
	permTitle: { fontSize: 16, fontWeight: "600" },
	hudOverlay: { flex: 1, alignItems: "center", justifyContent: "center", gap: 22, backgroundColor: "rgba(0,0,0,0.28)" },
	reticle: { width: 220, height: 220, borderWidth: 2, borderColor: "#ffffff", borderRadius: 20 },
	hudText: { color: "#ffffff", fontSize: 12, fontWeight: "600", backgroundColor: "rgba(0,0,0,0.58)", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99, textAlign: "center" },
	torchBtn: { width: 44, height: 44, borderRadius: 99, borderWidth: 1, borderColor: "#ffffff", backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
	secondaryBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
	manualWrap: { padding: 18, gap: 14 },
	label: { fontSize: 10, fontWeight: "700", letterSpacing: 1.0 },
	input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14 },
	primaryBtn: { borderRadius: 10, paddingVertical: 13, alignItems: "center", justifyContent: "center" },
});
