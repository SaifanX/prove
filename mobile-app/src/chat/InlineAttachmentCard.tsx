import React, { useRef, useState } from "react";
import {
	ActivityIndicator,
	Animated,
	Image,
	Linking,
	Modal,
	PanResponder,
	Pressable,
	Share,
	StyleSheet,
	Text,
	View,
} from "react-native";
import { CloudDownload, FileText, Image as ImageIcon, X } from "lucide-react-native";
import { downloadAttachmentFromConvex } from "../lib/convex-auth";
import { useTheme } from "../theme/themes";
import type { ChatAttachment } from "../types";

function formatBytes(bytes?: number): string {
	if (!bytes || bytes <= 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function InlineAttachmentCard({ attachment }: { attachment: ChatAttachment }) {
	const { theme } = useTheme();
	const [localUri, setLocalUri] = useState<string | undefined>(attachment.localUri);
	const [downloading, setDownloading] = useState(false);
	const [downloadError, setDownloadError] = useState<string | null>(null);
	const [lightboxOpen, setLightboxOpen] = useState(false);
	const lightboxY = useRef(new Animated.Value(0)).current;
	const lightboxPan = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponder: (_, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx),
			onPanResponderMove: (_, g) => {
				if (g.dy > 0) lightboxY.setValue(g.dy);
			},
			onPanResponderRelease: (_, g) => {
				if (g.dy > 110 || g.vy > 0.7) {
					Animated.timing(lightboxY, { toValue: 400, duration: 150, useNativeDriver: true }).start(() => {
						setLightboxOpen(false);
						lightboxY.setValue(0);
					});
				} else {
					Animated.spring(lightboxY, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
				}
			},
		}),
	).current;

	const sizeLabel = formatBytes(attachment.sizeBytes);
	const needsDownload = !localUri && Boolean(attachment.storageId);

	const ensureLocalFile = async (): Promise<string | undefined> => {
		if (localUri) return localUri;
		if (!attachment.storageId) return undefined;
		setDownloading(true);
		setDownloadError(null);
		try {
			const downloaded = await downloadAttachmentFromConvex(attachment);
			if (downloaded.localUri) {
				setLocalUri(downloaded.localUri);
				return downloaded.localUri;
			}
		} catch (err) {
			setDownloadError(err instanceof Error ? err.message : "Download failed");
		} finally {
			setDownloading(false);
		}
		return undefined;
	};

	const handlePress = async () => {
		if (downloading) return;
		const uri = await ensureLocalFile();
		if (!uri) return;

		if (attachment.kind === "image") {
			setLightboxOpen(true);
			return;
		}
		try {
			const canOpen = await Linking.canOpenURL(uri);
			if (canOpen) {
				await Linking.openURL(uri);
			} else {
				await Share.share({ url: uri, title: attachment.name });
			}
		} catch {
			await Share.share({ url: uri, title: attachment.name }).catch(() => {});
		}
	};

	return (
		<>
			{attachment.kind === "image" && localUri ? (
				<Pressable
					onPress={() => void handlePress()}
					style={[styles.imageWrap, { borderColor: theme.hairline }]}
					accessibilityRole="button"
					accessibilityLabel={`Open image ${attachment.name}`}
				>
					<Image source={{ uri: localUri }} style={styles.imageThumb} resizeMode="cover" />
					<View style={[styles.imageBadge, { backgroundColor: "rgba(0,0,0,0.62)" }]}>
						<Text style={styles.imageBadgeText} numberOfLines={1}>
							{sizeLabel ? `${attachment.name} · ${sizeLabel}` : attachment.name}
						</Text>
					</View>
				</Pressable>
			) : (
				<Pressable
					onPress={() => void handlePress()}
					style={[
						styles.fileCard,
						{
							backgroundColor: theme.surfaceAlt,
							borderColor: downloadError ? theme.error : theme.hairline,
						},
					]}
					accessibilityRole="button"
					accessibilityLabel={`Open ${attachment.kind} ${attachment.name}`}
				>
					<View style={[styles.fileIconBox, { backgroundColor: theme.surface }]}>
						{downloading ? (
							<ActivityIndicator size="small" color={theme.accent} />
						) : needsDownload ? (
							<CloudDownload color={theme.accent} size={18} />
						) : attachment.kind === "image" ? (
							<ImageIcon color={theme.textMuted} size={18} />
						) : (
							<FileText color={theme.accent} size={18} />
						)}
					</View>
					<View style={styles.fileMeta}>
						<Text style={[styles.fileName, { color: theme.text }]} numberOfLines={1}>
							{attachment.name}
						</Text>
						<Text style={[styles.fileSub, { color: downloadError ? theme.error : theme.textMuted }]} numberOfLines={1}>
							{downloadError
								? `${downloadError} · Tap to retry`
								: downloading
									? "Downloading from cloud…"
									: needsDownload
										? `Tap to download${sizeLabel ? ` · ${sizeLabel}` : ""}`
										: `${attachment.kind === "pdf" ? "PDF" : "Image"}${sizeLabel ? ` · ${sizeLabel}` : ""} · Tap to open`}
						</Text>
					</View>
				</Pressable>
			)}

			<Modal
				visible={lightboxOpen}
				transparent
				animationType="fade"
				onRequestClose={() => setLightboxOpen(false)}
			>
				<View style={styles.lightboxBackdrop}>
					<View style={styles.lightboxHeader}>
						<Text style={styles.lightboxTitle} numberOfLines={1}>
							{attachment.name}
						</Text>
						<Pressable
							onPress={() => setLightboxOpen(false)}
							style={styles.lightboxClose}
							hitSlop={12}
							accessibilityLabel="Close image preview"
						>
							<X color="#ffffff" size={22} />
						</Pressable>
					</View>
					{localUri ? (
						<Animated.View
							{...lightboxPan.panHandlers}
							style={[styles.lightboxImageWrap, { transform: [{ translateY: lightboxY }] }]}
						>
							<Image source={{ uri: localUri }} style={styles.lightboxImage} resizeMode="contain" />
						</Animated.View>
					) : null}
				</View>
			</Modal>
		</>
	);
}

const styles = StyleSheet.create({
	imageWrap: {
		borderRadius: 10,
		overflow: "hidden",
		borderWidth: 1,
		marginBottom: 6,
		position: "relative",
	},
	imageThumb: {
		width: 220,
		height: 145,
	},
	imageBadge: {
		position: "absolute",
		left: 6,
		right: 6,
		bottom: 6,
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 6,
	},
	imageBadgeText: {
		color: "#ffffff",
		fontSize: 10,
		fontWeight: "600",
	},
	fileCard: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 10,
		borderWidth: 1,
		marginBottom: 6,
		minWidth: 200,
		maxWidth: 260,
	},
	fileIconBox: {
		width: 34,
		height: 34,
		borderRadius: 8,
		alignItems: "center",
		justifyContent: "center",
	},
	fileMeta: {
		flex: 1,
		gap: 2,
	},
	fileName: {
		fontSize: 12,
		fontWeight: "600",
	},
	fileSub: {
		fontSize: 11,
	},
	lightboxBackdrop: {
		flex: 1,
		backgroundColor: "rgba(0,0,0,0.94)",
		justifyContent: "center",
		alignItems: "center",
	},
	lightboxHeader: {
		position: "absolute",
		top: 44,
		left: 16,
		right: 16,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		zIndex: 10,
	},
	lightboxTitle: {
		color: "#ffffff",
		fontSize: 14,
		fontWeight: "600",
		flex: 1,
		marginRight: 12,
	},
	lightboxClose: {
		width: 36,
		height: 36,
		borderRadius: 18,
		backgroundColor: "rgba(255,255,255,0.16)",
		alignItems: "center",
		justifyContent: "center",
	},
	lightboxImageWrap: {
		width: "100%",
		height: "80%",
		justifyContent: "center",
		alignItems: "center",
	},
	lightboxImage: {
		width: "94%",
		height: "100%",
	},
});
