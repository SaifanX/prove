import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { X } from "lucide-react-native";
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
	const [locked, setLocked] = useState(false);

	const handleBarcode = ({ data }: { data: string }) => {
		if (locked || !data) return;
		setLocked(true);
		onScanned(data);
		setTimeout(() => setLocked(false), 1500);
	};

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onClose}>
			<View style={[styles.root, { backgroundColor: theme.background }]}>
				<View style={[styles.header, { borderBottomColor: theme.hairline }]}>
					<Text style={[styles.title, { color: theme.text }]}>Scan Desktop QR Code</Text>
					<Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
						<X color={theme.text} size={20} />
					</Pressable>
				</View>

				{!permission ? (
					<View style={styles.center}>
						<Text style={{ color: theme.textMuted }}>Checking camera permission…</Text>
					</View>
				) : !permission.granted ? (
					<View style={styles.center}>
						<Text style={[styles.hint, { color: theme.textMuted }]}>
							Allow camera access to scan the pairing QR in Desktop Settings → Mobile.
						</Text>
						<Pressable
							style={[styles.btn, { backgroundColor: theme.primaryBg }]}
							onPress={() => void requestPermission()}
						>
							<Text style={{ color: theme.primaryFg, fontWeight: "600", fontSize: 14 }}>
								Allow Camera
							</Text>
						</Pressable>
					</View>
				) : (
					<View style={styles.camWrap}>
						<CameraView
							style={StyleSheet.absoluteFill}
							facing="back"
							barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
							onBarcodeScanned={handleBarcode}
						/>
						<View style={styles.overlay}>
							<View style={[styles.frame, { borderColor: theme.text }]} />
							<Text style={[styles.caption, { color: theme.text }]}>
								Point at the QR code in Desktop Settings → Mobile
							</Text>
						</View>
					</View>
				)}
			</View>
		</Modal>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
	title: { fontSize: 16, fontWeight: "600" },
	closeBtn: { padding: 4 },
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
	hint: { textAlign: "center", fontSize: 14, lineHeight: 20 },
	btn: { borderRadius: 10, paddingHorizontal: 18, paddingVertical: 11 },
	camWrap: { flex: 1, position: "relative" },
	overlay: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, backgroundColor: "rgba(0,0,0,0.35)" },
	frame: { width: 220, height: 220, borderRadius: 18, borderWidth: 2, backgroundColor: "transparent" },
	caption: { fontSize: 13, fontWeight: "500", textAlign: "center", paddingHorizontal: 24 },
});
