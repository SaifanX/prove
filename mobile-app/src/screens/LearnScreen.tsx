import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { ArrowUp, Compass, Dumbbell, GraduationCap, MessageSquare } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import type { SyncChat, SyncTopic } from "../types";

export function LearnScreen({
	chats,
	topics,
	onOpenChat,
	onStartSession,
}: {
	chats: SyncChat[];
	topics: SyncTopic[];
	onOpenChat: (chatId: string) => void;
	onStartSession: (mode: "teach" | "practice" | "explore", prompt: string, topic?: SyncTopic) => void;
}) {
	const { theme } = useTheme();
	const [mode, setMode] = useState<"teach" | "practice" | "explore">("teach");
	const [selectedTopicId, setSelectedTopicId] = useState<string>("");
	const [prompt, setPrompt] = useState("");

	const activeTopic = topics.find((t) => t.id === selectedTopicId);

	const submit = () => {
		const trimmed = prompt.trim();
		if (!trimmed && mode !== "practice") return;
		onStartSession(mode, trimmed, activeTopic);
		setPrompt("");
	};

	return (
		<ScrollView
			style={[styles.root, { backgroundColor: theme.background }]}
			contentContainerStyle={styles.content}
			keyboardShouldPersistTaps="handled"
		>
			<Text style={[styles.heading, { color: theme.text }]}>Learn</Text>
			<Text style={{ color: theme.textMuted, fontSize: 13 }}>
				Pick a learning mode and start or resume a focused session.
			</Text>

			<View style={styles.modeRow}>
				{[
					{ id: "teach" as const, label: "Teach", Icon: GraduationCap },
					{ id: "practice" as const, label: "Practice", Icon: Dumbbell },
					{ id: "explore" as const, label: "Explore", Icon: Compass },
				].map(({ id, label, Icon }) => {
					const active = mode === id;
					return (
						<Pressable
							key={id}
							onPress={() => setMode(id)}
							style={[
								styles.modeBtn,
								{
									backgroundColor: active ? theme.primaryBg : theme.surface,
									borderColor: active ? theme.primaryBg : theme.hairline,
								},
							]}
						>
							<Icon color={active ? theme.primaryFg : theme.textMuted} size={15} />
							<Text style={{ color: active ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>
								{label}
							</Text>
						</Pressable>
					);
				})}
			</View>

			{topics.length > 0 ? (
				<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
					<Pressable
						onPress={() => setSelectedTopicId("")}
						style={[
							styles.topicChip,
							{
								backgroundColor: !selectedTopicId ? theme.surfaceAlt : theme.surface,
								borderColor: !selectedTopicId ? theme.text : theme.hairline,
							},
						]}
					>
						<Text style={{ color: theme.text, fontSize: 11 }}>Any topic</Text>
					</Pressable>
					{topics.map((t) => (
						<Pressable
							key={t.id}
							onPress={() => setSelectedTopicId(t.id)}
							style={[
								styles.topicChip,
								{
									backgroundColor: selectedTopicId === t.id ? theme.surfaceAlt : theme.surface,
									borderColor: selectedTopicId === t.id ? theme.text : theme.hairline,
								},
							]}
						>
							<Text style={{ color: theme.text, fontSize: 11 }}>{t.name}</Text>
						</Pressable>
					))}
				</ScrollView>
			) : null}

			<View style={[styles.composer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
				<TextInput
					value={prompt}
					onChangeText={setPrompt}
					placeholder={
						mode === "teach"
							? "What do you want to understand?"
							: mode === "practice"
								? "What do you want to practice?"
								: "Ask an open-ended question…"
					}
					placeholderTextColor={theme.textMuted}
					onSubmitEditing={submit}
					style={[styles.input, { color: theme.text }]}
				/>
				<Pressable
					onPress={submit}
					style={[styles.sendBtn, { backgroundColor: prompt.trim() || mode === "practice" ? theme.primaryBg : theme.hairline }]}
				>
					<ArrowUp color={prompt.trim() || mode === "practice" ? theme.primaryFg : theme.textMuted} size={16} />
				</Pressable>
			</View>

			<View style={styles.sectionHeader}>
				<Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
					SESSIONS ({chats.length})
				</Text>
			</View>

			{chats.length === 0 ? (
				<View style={[styles.emptyBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
					<MessageSquare color={theme.textMuted} size={20} />
					<Text style={{ color: theme.textMuted, fontSize: 13 }}>No sessions yet. Start one above.</Text>
				</View>
			) : (
				<View style={{ gap: 8 }}>
					{chats.map((c) => (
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
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { padding: 16, gap: 14, paddingBottom: 32 },
	heading: { fontSize: 22, fontWeight: "700" },
	modeRow: { flexDirection: "row", gap: 8 },
	modeBtn: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 6,
		paddingVertical: 10,
		borderRadius: 10,
		borderWidth: 1,
	},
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
	sectionHeader: { marginTop: 6 },
	sectionLabel: { fontSize: 11, fontWeight: "600", letterSpacing: 0.8 },
	emptyBox: { padding: 20, borderRadius: 12, borderWidth: 1, alignItems: "center", gap: 8 },
	sessionRow: { padding: 14, borderRadius: 12, borderWidth: 1, flexDirection: "row", alignItems: "center" },
});
