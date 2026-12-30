import React, { useRef, useState } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowUp, MessageSquareQuote, X } from "lucide-react-native";
import { callAiProvider } from "../ai/providers";
import { makeId, upsertSideThread } from "../db/store";
import { loadProviderConfig } from "../lib/secure-config";
import { haptic } from "../lib/haptics";
import { useTheme } from "../theme/themes";
import { useDialog } from "./DialogProvider";
import { MarkdownText } from "./MarkdownText";
import type { SideThread, SideThreadMessage, SyncMessage } from "../types";

export function SideChatModal({
	visible,
	chatId,
	anchorMsg,
	thread,
	onClose,
	onUpdated,
}: {
	visible: boolean;
	chatId: string;
	anchorMsg: SyncMessage | null;
	thread: SideThread | null;
	onClose: () => void;
	onUpdated: (next: SideThread) => void;
}) {
	const { theme } = useTheme();
	const dialog = useDialog();
	const [input, setInput] = useState("");
	const [sending, setSending] = useState(false);
	const [streamText, setStreamText] = useState("");
	const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

	if (!anchorMsg) return null;

	const messages = thread?.messages ?? [];

	const sendSideQuestion = async () => {
		const q = input.trim();
		if (!q || sending) return;
		setInput("");
		setSending(true);
		setStreamText("");
		haptic.tap();

		const userMsg: SideThreadMessage = {
			id: makeId("sm"),
			role: "user",
			text: q,
			createdAt: new Date().toISOString(),
		};

		const baseThread: SideThread = thread ?? {
			id: makeId("st"),
			chatId,
			anchorMessageId: anchorMsg.id,
			anchorExcerpt: anchorMsg.text.slice(0, 260),
			messages: [],
			updatedAt: new Date().toISOString(),
		};

		const withUser: SideThread = {
			...baseThread,
			messages: [...baseThread.messages, userMsg],
			updatedAt: userMsg.createdAt,
		};
		await upsertSideThread(withUser);
		onUpdated(withUser);
		setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

		try {
			const cfg = await loadProviderConfig();
			const history = withUser.messages.slice(0, -1).map((m) => ({
				id: m.id,
				role: m.role,
				text: m.text,
				createdAt: m.createdAt,
			}));
			const reply = await callAiProvider(cfg, {
				kind: "teach",
				history,
				toolContext: `[Side Clarification Thread — stay brief, targeted, and answer ONLY the clarification without changing the main lesson plan]\nAnchored passage:\n"""\n${anchorMsg.text.slice(0, 1200)}\n"""`,
				userText: q,
				onToken: (partial) => setStreamText(partial),
			});

			const aiMsg: SideThreadMessage = {
				id: makeId("sm"),
				role: "assistant",
				text: reply.text,
				createdAt: new Date().toISOString(),
			};
			const finalThread: SideThread = {
				...withUser,
				messages: [...withUser.messages, aiMsg],
				updatedAt: aiMsg.createdAt,
			};
			await upsertSideThread(finalThread);
			onUpdated(finalThread);
			haptic.success();
			setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
		} catch (err) {
			dialog.toast(err instanceof Error ? err.message : "Side question failed", "error");
		} finally {
			setStreamText("");
			setSending(false);
		}
	};

	return (
		<Modal visible={visible} animationType="slide" onRequestClose={onClose}>
			<SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top", "bottom"]}>
				<KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}>
					<View style={[styles.header, { borderBottomColor: theme.hairline }]}>
						<MessageSquareQuote color={theme.text} size={18} />
						<Text style={[styles.headerTitle, { color: theme.text }]}>Side Clarification</Text>
						<Pressable onPress={onClose} hitSlop={8}>
							<X color={theme.text} size={20} />
						</Pressable>
					</View>

					<ScrollView
						ref={scrollRef}
						style={{ flex: 1 }}
						contentContainerStyle={styles.scroll}
						keyboardShouldPersistTaps="handled"
					>
						<View style={[styles.anchorBox, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Text style={[styles.anchorLabel, { color: theme.textMuted }]}>ANCHORED PASSAGE</Text>
							<Text numberOfLines={4} style={{ color: theme.textMuted, fontSize: 13, lineHeight: 19 }}>
								{anchorMsg.text}
							</Text>
						</View>

						{messages.length === 0 && !sending ? (
							<Text style={{ color: theme.textMuted, fontSize: 13, textAlign: "center", marginTop: 28, lineHeight: 20 }}>
								Ask a quick side question about this step without crowding your main lesson.
							</Text>
						) : null}

						{messages.map((m) => (
							<View
								key={m.id}
								style={[
									m.role === "user"
										? [styles.userBubble, { backgroundColor: theme.surface, borderColor: theme.hairline }]
										: styles.aiBlock,
								]}
							>
								<MarkdownText content={m.text} />
							</View>
						))}

						{sending ? (
							<View style={styles.aiBlock}>
								{streamText ? (
									<MarkdownText content={streamText} />
								) : (
									<ActivityIndicator color={theme.textMuted} size="small" />
								)}
							</View>
						) : null}
					</ScrollView>

					<View style={[styles.composerWrap, { borderTopColor: theme.hairline }]}>
						<View style={[styles.pill, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<TextInput
								value={input}
								onChangeText={setInput}
								placeholder="Ask about this passage…"
								placeholderTextColor={theme.textMuted}
								multiline
								style={[styles.input, { color: theme.text }]}
							/>
							<Pressable
								disabled={!input.trim() || sending}
								onPress={() => void sendSideQuestion()}
								style={[
									styles.sendBtn,
									{ backgroundColor: input.trim() && !sending ? theme.primaryBg : theme.surfaceAlt },
								]}
							>
								<ArrowUp color={input.trim() && !sending ? theme.primaryFg : theme.textMuted} size={17} />
							</Pressable>
						</View>
					</View>
				</KeyboardAvoidingView>
			</SafeAreaView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	header: { height: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, borderBottomWidth: 1 },
	headerTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
	scroll: { padding: 16, gap: 14 },
	anchorBox: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 },
	anchorLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 1 },
	userBubble: { alignSelf: "flex-end", maxWidth: "85%", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
	aiBlock: { alignSelf: "stretch" },
	composerWrap: { padding: 12, borderTopWidth: 1 },
	pill: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 24, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, gap: 8 },
	input: { flex: 1, minHeight: 34, maxHeight: 100, fontSize: 14 },
	sendBtn: { width: 34, height: 34, borderRadius: 99, alignItems: "center", justifyContent: "center" },
});
