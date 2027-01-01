import React, { useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from "react-native";
import { NavigationContainer, NavigationIndependentTree } from "@react-navigation/native";
import { createMaterialTopTabNavigator, type MaterialTopTabBarProps } from "@react-navigation/material-top-tabs";
import { ArrowUp, Compass, Dumbbell, GraduationCap, MessageSquare } from "lucide-react-native";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { MOBILE_MOTION, runFadeSlide, useReducedMotion } from "../theme/motion";
import type { SyncChat, SyncTopic } from "../types";

export type LearnMode = "teach" | "practice" | "explore";

const TopTab = createMaterialTopTabNavigator();

const MODE_META: Record<
	LearnMode,
	{
		label: string;
		subtitle: string;
		placeholder: string;
		starterChips: string[];
		Icon: typeof GraduationCap;
	}
> = {
	teach: {
		label: "Teach",
		subtitle: "Guided first-principles explanations with inline concept checks.",
		placeholder: "What concept do you want to understand deeply?",
		starterChips: ["Explain step-by-step", "Use an analogy", "Test me after"],
		Icon: GraduationCap,
	},
	practice: {
		label: "Practice",
		subtitle: "Active diagnostic problems calibrated to your confidence.",
		placeholder: "What topic or skill should we drill today?",
		starterChips: ["Start a quick drill", "Drill weak spots", "Timed problem set"],
		Icon: Dumbbell,
	},
	explore: {
		label: "Explore",
		subtitle: "Open-ended inquiry linking notes, ideas, and edge cases.",
		placeholder: "Ask a big question or explore connections…",
		starterChips: ["Compare mental models", "Why does this break?", "Link to my notes"],
		Icon: Compass,
	},
};

function SegmentedPillTabBar({ state, descriptors, navigation, position }: MaterialTopTabBarProps) {
	const { theme } = useTheme();
	const [trackWidth, setTrackWidth] = useState(0);
	const count = state.routes.length;
	const innerWidth = Math.max(0, trackWidth - 8);
	const segmentWidth = count > 0 ? innerWidth / count : 0;

	const translateX = position.interpolate({
		inputRange: state.routes.map((_, i) => i),
		outputRange: state.routes.map((_, i) => i * segmentWidth),
		extrapolate: "clamp",
	});

	return (
		<View
			onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
			style={[styles.pillBarOuter, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
		>
			{segmentWidth > 0 && (
				<Animated.View
					pointerEvents="none"
					style={[
						styles.pillIndicator,
						{
							width: segmentWidth,
							backgroundColor: theme.primaryBg,
							transform: [{ translateX }],
						},
					]}
				/>
			)}
			{state.routes.map((route, index) => {
				const focused = state.index === index;
				const modeKey = (route.name as LearnMode) in MODE_META ? (route.name as LearnMode) : "teach";
				const { Icon, label } = MODE_META[modeKey];
				const options = descriptors[route.key]?.options;
				const onPress = () => {
					const event = navigation.emit({
						type: "tabPress",
						target: route.key,
						canPreventDefault: true,
					});
					if (!focused && !event.defaultPrevented) {
						haptic.select();
						navigation.navigate(route.name);
					}
				};
				return (
					<Pressable
						key={route.key}
						accessibilityRole="tab"
						accessibilityState={focused ? { selected: true } : {}}
						accessibilityLabel={options?.tabBarAccessibilityLabel ?? label}
						onPress={onPress}
						style={styles.pillTabBtn}
					>
						<Icon color={focused ? theme.primaryFg : theme.textMuted} size={15} />
						<Text
							style={[
								styles.pillTabLabel,
								{ color: focused ? theme.primaryFg : theme.textMuted, fontWeight: focused ? "700" : "500" },
							]}
						>
							{label}
						</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

function ModePaneContent({
	mode,
	topics,
	chats,
	selectedTopicId,
	onSelectTopic,
	prompt,
	onChangePrompt,
	onSubmit,
	onOpenChat,
}: {
	mode: LearnMode;
	topics: SyncTopic[];
	chats: SyncChat[];
	selectedTopicId: string;
	onSelectTopic: (id: string) => void;
	prompt: string;
	onChangePrompt: (t: string) => void;
	onSubmit: (overrideText?: string) => void;
	onOpenChat: (chatId: string) => void;
}) {
	const { theme } = useTheme();
	const meta = MODE_META[mode];
	const reduced = useReducedMotion();
	const opacity = useRef(new Animated.Value(1)).current;
	const translateY = useRef(new Animated.Value(0)).current;

	React.useEffect(() => {
		runFadeSlide(opacity, translateY, reduced, MOBILE_MOTION.fastMs);
	}, [mode, opacity, translateY, reduced]);

	const modeChats = useMemo(() => {
		if (mode === "practice") return chats.filter((c) => c.kind === "practice");
		if (mode === "teach") return chats.filter((c) => c.kind === "teach");
		return chats;
	}, [chats, mode]);

	return (
		<ScrollView
			style={[styles.root, { backgroundColor: theme.background }]}
			contentContainerStyle={styles.paneContent}
			keyboardShouldPersistTaps="handled"
		>
			<Animated.View style={{ opacity, transform: [{ translateY }], gap: 14 }}>
				<Text style={{ color: theme.textMuted, fontSize: 13, lineHeight: 19 }}>{meta.subtitle}</Text>

				{topics.length > 0 ? (
					<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
						<Pressable
							onPress={() => {
								haptic.select();
								onSelectTopic("");
							}}
							style={[
								styles.topicChip,
								{
									backgroundColor: !selectedTopicId ? theme.surfaceAlt : theme.surface,
									borderColor: !selectedTopicId ? theme.text : theme.hairline,
								},
							]}
						>
							<Text style={{ color: theme.text, fontSize: 11, fontWeight: !selectedTopicId ? "600" : "400" }}>
								Any topic
							</Text>
						</Pressable>
						{topics.map((t) => {
							const active = selectedTopicId === t.id;
							return (
								<Pressable
									key={t.id}
									onPress={() => {
										haptic.select();
										onSelectTopic(t.id);
									}}
									style={[
										styles.topicChip,
										{
											backgroundColor: active ? theme.surfaceAlt : theme.surface,
											borderColor: active ? theme.text : theme.hairline,
										},
									]}
								>
									<Text style={{ color: theme.text, fontSize: 11, fontWeight: active ? "600" : "400" }}>
										{t.name}
									</Text>
								</Pressable>
							);
						})}
					</ScrollView>
				) : null}

				<View style={[styles.composer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
					<TextInput
						value={prompt}
						onChangeText={onChangePrompt}
						placeholder={meta.placeholder}
						placeholderTextColor={theme.textMuted}
						onSubmitEditing={() => onSubmit()}
						style={[styles.input, { color: theme.text }]}
					/>
					<Pressable
						onPress={() => onSubmit()}
						style={[
							styles.sendBtn,
							{ backgroundColor: prompt.trim() || mode === "practice" ? theme.primaryBg : theme.hairline },
						]}
					>
						<ArrowUp
							color={prompt.trim() || mode === "practice" ? theme.primaryFg : theme.textMuted}
							size={16}
						/>
					</Pressable>
				</View>

				<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
					{meta.starterChips.map((chip) => (
						<Pressable
							key={chip}
							onPress={() => {
								haptic.tap();
								onSubmit(chip);
							}}
							style={[styles.starterChip, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
						>
							<Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: "500" }}>{chip}</Text>
						</Pressable>
					))}
				</ScrollView>

				<View style={styles.sectionHeader}>
					<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
						{mode === "explore" ? `ALL SESSIONS (${modeChats.length})` : `${meta.label.toUpperCase()} SESSIONS (${modeChats.length})`}
					</Text>
				</View>

				{modeChats.length === 0 ? (
					<View style={[styles.emptyBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<MessageSquare color={theme.textMuted} size={20} />
						<Text style={{ color: theme.textMuted, fontSize: 13 }}>No {mode} sessions yet. Start one above.</Text>
					</View>
				) : (
					<View style={{ gap: 8 }}>
						{modeChats.map((c) => (
							<Pressable
								key={c.id}
								onPress={() => onOpenChat(c.id)}
								style={[styles.sessionRow, { backgroundColor: theme.surface, borderColor: theme.hairline }]}
							>
								<View style={{ flex: 1, gap: 2 }}>
									<Text style={{ color: theme.text, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
										{c.title}
									</Text>
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>
										{c.kind === "practice" ? "Practice" : "Teach"} · {new Date(c.updatedAt).toLocaleDateString()}
									</Text>
								</View>
							</Pressable>
						))}
					</View>
				)}
			</Animated.View>
		</ScrollView>
	);
}

/**
 * Swipeable Teach / Practice / Explore screen backed by `@react-navigation/material-top-tabs`
 * and native `react-native-pager-view`, styled as a dark-mode pill segmented control.
 */
export function LearnScreen({
	chats,
	topics,
	onOpenChat,
	onStartSession,
	onModeChange,
}: {
	chats: SyncChat[];
	topics: SyncTopic[];
	onOpenChat: (chatId: string) => void;
	onStartSession: (mode: LearnMode, prompt: string, topic?: SyncTopic) => void;
	onModeChange?: (mode: LearnMode) => void;
}) {
	const { theme } = useTheme();
	const [selectedTopicId, setSelectedTopicId] = useState("");
	const [prompt, setPrompt] = useState("");
	const activeTopic = topics.find((t) => t.id === selectedTopicId);

	const handleSubmit = (mode: LearnMode, overrideText?: string) => {
		const trimmed = (overrideText ?? prompt).trim();
		if (!trimmed && mode !== "practice") return;
		onStartSession(mode, trimmed, activeTopic);
		if (!overrideText) setPrompt("");
	};

	return (
		<View style={[styles.root, { backgroundColor: theme.background }]}>
			<View style={styles.headerWrap}>
				<Text style={[styles.heading, { color: theme.text }]}>Learn</Text>
			</View>
			<NavigationIndependentTree>
				<NavigationContainer
					onStateChange={(state) => {
						const routeName = state?.routes?.[state.index ?? 0]?.name;
						if (routeName === "teach" || routeName === "practice" || routeName === "explore") {
							onModeChange?.(routeName);
						}
					}}
				>
					<TopTab.Navigator
						tabBar={(props) => <SegmentedPillTabBar {...props} />}
						screenOptions={{
							swipeEnabled: true,
							animationEnabled: true,
							sceneStyle: { backgroundColor: theme.background },
						}}
					>
						<TopTab.Screen name="teach" options={{ tabBarLabel: "Teach" }}>
							{() => (
								<ModePaneContent
									mode="teach"
									topics={topics}
									chats={chats}
									selectedTopicId={selectedTopicId}
									onSelectTopic={setSelectedTopicId}
									prompt={prompt}
									onChangePrompt={setPrompt}
									onSubmit={(o) => handleSubmit("teach", o)}
									onOpenChat={onOpenChat}
								/>
							)}
						</TopTab.Screen>
						<TopTab.Screen name="practice" options={{ tabBarLabel: "Practice" }}>
							{() => (
								<ModePaneContent
									mode="practice"
									topics={topics}
									chats={chats}
									selectedTopicId={selectedTopicId}
									onSelectTopic={setSelectedTopicId}
									prompt={prompt}
									onChangePrompt={setPrompt}
									onSubmit={(o) => handleSubmit("practice", o)}
									onOpenChat={onOpenChat}
								/>
							)}
						</TopTab.Screen>
						<TopTab.Screen name="explore" options={{ tabBarLabel: "Explore" }}>
							{() => (
								<ModePaneContent
									mode="explore"
									topics={topics}
									chats={chats}
									selectedTopicId={selectedTopicId}
									onSelectTopic={setSelectedTopicId}
									prompt={prompt}
									onChangePrompt={setPrompt}
									onSubmit={(o) => handleSubmit("explore", o)}
									onOpenChat={onOpenChat}
								/>
							)}
						</TopTab.Screen>
					</TopTab.Navigator>
				</NavigationContainer>
			</NavigationIndependentTree>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	headerWrap: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
	heading: { fontSize: 22, fontWeight: "700" },
	pillBarOuter: {
		flexDirection: "row",
		marginHorizontal: 16,
		marginBottom: 8,
		padding: 4,
		borderRadius: 12,
		borderWidth: 1,
		position: "relative",
	},
	pillIndicator: {
		position: "absolute",
		top: 4,
		bottom: 4,
		left: 4,
		borderRadius: 9,
	},
	pillTabBtn: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 6,
		paddingVertical: 8,
		zIndex: 1,
	},
	pillTabLabel: { fontSize: 12 },
	paneContent: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
	topicChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
	composer: {
		flexDirection: "row",
		alignItems: "center",
		borderRadius: 12,
		borderWidth: 1,
		paddingLeft: 12,
		paddingRight: 6,
		paddingVertical: 6,
		gap: 8,
	},
	input: { flex: 1, fontSize: 14, paddingVertical: 6 },
	sendBtn: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
	starterChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
	sectionHeader: { marginTop: 4 },
	sectionLabel: { fontSize: 11, fontWeight: "600", letterSpacing: 0.8 },
	emptyBox: { padding: 20, borderRadius: 12, borderWidth: 1, alignItems: "center", gap: 8 },
	sessionRow: { padding: 14, borderRadius: 12, borderWidth: 1, flexDirection: "row", alignItems: "center" },
});
