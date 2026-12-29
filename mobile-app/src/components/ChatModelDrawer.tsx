import React, { useRef, useState } from "react";
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, ChevronDown, ChevronUp } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { haptic } from "../lib/haptics";
import type { ProviderConfig, ThinkingLevel } from "../types";

const THINKING_OPTIONS: { id: ThinkingLevel; label: string; desc: string }[] = [
	{ id: "low", label: "Low", desc: "Fast and efficient" },
	{ id: "medium", label: "Medium", desc: "Balanced depth" },
	{ id: "high", label: "High", desc: "Extra thorough" },
];

const MODEL_DESCRIPTIONS: Record<string, { title: string; subtitle: string }> = {
	"gemini-2.5-flash": { title: "Everyday help", subtitle: "gemini-2.5-flash" },
	"gemini-2.5-pro": { title: "Deeper analysis", subtitle: "gemini-2.5-pro" },
	"gemini-2.0-flash": { title: "Fast replies", subtitle: "gemini-2.0-flash" },
	"gpt-4o-mini": { title: "Everyday help", subtitle: "gpt-4o-mini" },
	"gpt-4o": { title: "Deeper analysis", subtitle: "gpt-4o" },
	"gpt-4.1-mini": { title: "Fast & sharp", subtitle: "gpt-4.1-mini" },
	"claude-sonnet-4-20250514": { title: "Deeper analysis", subtitle: "claude-sonnet-4" },
	"claude-3-5-haiku-latest": { title: "Fast replies", subtitle: "claude-3.5-haiku" },
};

export function ChatModelDrawer({
	visible,
	config,
	onClose,
	onSelectModel,
	onSelectThinking,
	onOpenProviders,
}: {
	visible: boolean;
	config: ProviderConfig;
	onClose: () => void;
	onSelectModel: (model: string) => void;
	onSelectThinking: (level: ThinkingLevel) => void;
	onOpenProviders: () => void;
}) {
	const { theme } = useTheme();
	const [thinkingExpanded, setThinkingExpanded] = useState(true);
	const dragY = useRef(new Animated.Value(0)).current;

	const panResponder = useRef(
		PanResponder.create({
			onMoveShouldSetPanResponder: (_, g) => g.dy < -8 || g.dy > 8,
			onPanResponderMove: (_, g) => {
				if (g.dy < 0) dragY.setValue(g.dy);
			},
			onPanResponderRelease: (_, g) => {
				if (g.dy < -55 || g.vy < -0.5) {
					haptic.tap();
					Animated.timing(dragY, { toValue: -420, duration: 180, useNativeDriver: true }).start(() => {
						dragY.setValue(0);
						onClose();
					});
				} else {
					Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
				}
			},
		}),
	).current;

	const activeModel =
		config.agent?.strongModel?.trim() ||
		(config.activeProvider === "gemini"
			? config.geminiModel
			: config.activeProvider === "openai"
				? config.openaiModel
				: config.activeProvider === "anthropic"
					? config.anthropicModel
					: config.customModel) ||
		"gemini-2.5-flash";

	const activeThinking: ThinkingLevel = config.agent?.strongThinking ?? "medium";

	const modelList: string[] = (() => {
		const cached = config.cachedModels?.[config.activeProvider] ?? [];
		const base =
			config.activeProvider === "gemini"
				? ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
				: config.activeProvider === "openai"
					? ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"]
					: config.activeProvider === "anthropic"
						? ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest"]
						: [config.customModel.trim()].filter(Boolean);
		return [...new Set([activeModel, ...cached, ...base].filter(Boolean))];
	})();

	return (
		<Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
			<Pressable style={styles.backdrop} onPress={onClose}>
				<Animated.View
					{...panResponder.panHandlers}
					style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border, transform: [{ translateY: dragY }] }]}
					onStartShouldSetResponder={() => true}
				>
					<ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
						{/* Available Models */}
						<View style={styles.section}>
							{modelList.map((m) => {
								const selected = activeModel === m;
								const meta = MODEL_DESCRIPTIONS[m] ?? { title: m, subtitle: config.activeProvider };
								return (
									<Pressable
										key={m}
										onPress={() => {
											onSelectModel(m);
										}}
										style={styles.optionRow}
									>
										<View style={{ width: 22, alignItems: "center" }}>
											{selected ? <Check color={theme.text} size={17} /> : null}
										</View>
										<View style={{ flex: 1 }}>
											<Text style={[styles.optionTitle, { color: theme.text }]}>{meta.title}</Text>
											<Text style={[styles.optionSub, { color: theme.textMuted }]}>{meta.subtitle}</Text>
										</View>
									</Pressable>
								);
							})}
						</View>

						<View style={[styles.divider, { backgroundColor: theme.hairline }]} />

						{/* Collapsible Thinking Level Drawer (like Gemini screenshot) */}
						<Pressable
							onPress={() => setThinkingExpanded((v) => !v)}
							style={styles.thinkingHeader}
						>
							<Text style={[styles.thinkingHeaderTitle, { color: theme.text }]}>Thinking level</Text>
							{thinkingExpanded ? (
								<ChevronUp color={theme.textMuted} size={17} />
							) : (
								<ChevronDown color={theme.textMuted} size={17} />
							)}
						</Pressable>

						{thinkingExpanded && (
							<View style={styles.section}>
								{THINKING_OPTIONS.map((t) => {
									const selected = activeThinking === t.id;
									return (
										<Pressable
											key={t.id}
											onPress={() => {
												onSelectThinking(t.id);
												onClose();
											}}
											style={styles.optionRow}
										>
											<View style={{ width: 22, alignItems: "center" }}>
												{selected ? <Check color={theme.text} size={17} /> : null}
											</View>
											<View style={{ flex: 1 }}>
												<Text style={[styles.optionTitle, { color: theme.text }]}>{t.label}</Text>
												<Text style={[styles.optionSub, { color: theme.textMuted }]}>{t.desc}</Text>
											</View>
										</Pressable>
									);
								})}
							</View>
						)}

						<View style={[styles.divider, { backgroundColor: theme.hairline }]} />

						<Pressable
							onPress={() => {
								onClose();
								onOpenProviders();
							}}
							style={styles.footerBtn}
						>
							<Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: "600" }}>
								Manage providers & API keys…
							</Text>
						</Pressable>
					</ScrollView>
					<View style={[styles.grabber, { backgroundColor: theme.border }]} />
				</Animated.View>
			</Pressable>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", paddingTop: 62, paddingHorizontal: 14 },
	sheet: { borderRadius: 22, borderWidth: 1, paddingVertical: 10, overflow: "hidden", alignSelf: "center", width: "100%", maxWidth: 340 },
	section: { paddingVertical: 4 },
	optionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 11 },
	optionTitle: { fontSize: 15, fontWeight: "500" },
	optionSub: { fontSize: 12, marginTop: 1 },
	divider: { height: 1, marginVertical: 6, marginHorizontal: 16 },
	thinkingHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 10 },
	thinkingHeaderTitle: { fontSize: 14, fontWeight: "600" },
	footerBtn: { paddingVertical: 10, paddingHorizontal: 18, alignItems: "center" },
	grabber: { width: 38, height: 4, borderRadius: 99, alignSelf: "center", marginTop: 2, marginBottom: 4 },
});
