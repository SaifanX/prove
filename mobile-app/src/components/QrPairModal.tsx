import React, { useEffect, useRef, useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Flashlight, FlashlightOff, X } from "lucide-react-native";
import { useTheme } from "../theme/themes";

export function QrPairModal({
	visible,
	onClose,
	onScanned,
}: {
	visible: boolean;
	onClose: () => void;
	onScanned: (data: string) => void;
}) {
	const { theme } = useTheme();
	const [permission, requestPermission] = useCameraPermissions();
	const [torch, setTorch] = useState(false);
	const scanLockedRef = useRef(false);

	useEffect(() => {
		if (!visible) {
			scanLockedRef.current = false;
			setTorch(false);
		}
	}, [visible]);

	const handleBarcode = ({ data }: { data: string }) => {
		if (scanLockedRef.current || !data) return;
		scanLockedRef.current = true;
		onScanned(data);
	};

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onClose}>
			<SafeAreaView style={styles.root} edges={["top", "bottom"]}>
				<View style={styles.header}>
					<Text style={styles.title}>Scan Desktop QR Code</Text>
					<View style={styles.headerActions}>
						{permission?.granted && (
							<Pressable onPress={() => setTorch((t) => !t)} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Toggle flashlight">
								{torch ? <FlashlightOff color="#ffffff" size={20} /> : <Flashlight color="#ffffff" size={20} />}
							</Pressable>
						)}
						<Pressable onPress={onClose} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Close scanner">
							<X color="#ffffff" size={20} />
						</Pressable>
					</View>
				</View>

				{!permission ? (
					<View style={styles.center}>
						<Text style={styles.hint}>Checking camera permission…</Text>
					</View>
				) : !permission.granted ? (
					<View style={styles.center}>
						<Text style={styles.hint}>
							{permission.canAskAgain
								? "Allow camera access to scan the pairing QR in Desktop Settings → Mobile."
								: "Camera permission is disabled. Open Android Settings to enable it."}
						</Text>
						<Pressable
							style={[styles.btn, { backgroundColor: theme.primaryBg }]}
							onPress={() => {
								if (permission.canAskAgain) void requestPermission();
								else void Linking.openSettings();
							}}
						>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
								{permission.canAskAgain ? "Allow Camera" : "Open Settings"}
							</Text>
						</Pressable>
					</View>
				) : (
					<View style={styles.camWrap}>
						<CameraView
							style={StyleSheet.absoluteFill}
							facing="back"
							enableTorch={torch}
							barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
							onBarcodeScanned={handleBarcode}
						/>
						<View style={styles.overlay}>
							<View style={styles.frame} />
							<View style={styles.captionPill}>
								<Text style={styles.caption}>
									Point at the QR code in Desktop Settings → Mobile
								</Text>
							</View>
						</View>
					</View>
				)}
			</SafeAreaView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1, backgroundColor: "#0a0a0a" },
	header: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderBottomWidth: 1,
		borderBottomColor: "rgba(255,255,255,0.12)",
		backgroundColor: "#0a0a0a",
	},
	headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
	title: { fontSize: 16, fontWeight: "600", color: "#ffffff" },
	iconBtn: { padding: 6, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.1)" },
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 16 },
	hint: { textAlign: "center", fontSize: 14, lineHeight: 20, color: "#d4d4d8" },
	btn: { borderRadius: 10, paddingHorizontal: 18, paddingVertical: 11 },
	camWrap: { flex: 1, position: "relative" },
	overlay: { flex: 1, alignItems: "center", justifyContent: "center", gap: 22, backgroundColor: "rgba(0,0,0,0.38)" },
	frame: { width: 230, height: 230, borderRadius: 18, borderWidth: 2, borderColor: "#ffffff", backgroundColor: "transparent" },
	captionPill: { backgroundColor: "rgba(0,0,0,0.7)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99 },
	caption: { fontSize: 13, fontWeight: "500", textAlign: "center", color: "#ffffff" },
});
