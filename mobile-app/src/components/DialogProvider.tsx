import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/themes";

export interface ConfirmOptions {
	title: string;
	message?: string;
	confirmLabel?: string;
	cancelLabel?: string;
	destructive?: boolean;
}

export interface PromptOptions {
	title: string;
	message?: string;
	initialValue?: string;
	placeholder?: string;
	confirmLabel?: string;
}

export interface ActionItem {
	label: string;
	destructive?: boolean;
	onPress: () => void | Promise<void>;
}

export interface ActionSheetOptions {
	title: string;
	subtitle?: string;
	actions: ActionItem[];
}

interface DialogContextValue {
	confirm: (opts: ConfirmOptions) => Promise<boolean>;
	prompt: (opts: PromptOptions) => Promise<string | null>;
	actionSheet: (opts: ActionSheetOptions) => void;
	toast: (message: string, kind?: "info" | "success" | "error") => void;
}

const DialogContext = createContext<DialogContextValue>({
	confirm: async () => false,
	prompt: async () => null,
	actionSheet: () => {},
	toast: () => {},
});

export function DialogProvider({ children }: { children: React.ReactNode }) {
	const { theme } = useTheme();
	const insets = useSafeAreaInsets();
	const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
	const [promptState, setPromptState] = useState<(PromptOptions & { resolve: (v: string | null) => void }) | null>(null);
	const [promptValue, setPromptValue] = useState("");
	const [sheetState, setSheetState] = useState<ActionSheetOptions | null>(null);
	const [toastState, setToastState] = useState<{ message: string; kind: "info" | "success" | "error" } | null>(null);
	const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const confirm = useCallback((opts: ConfirmOptions) => {
		return new Promise<boolean>((resolve) => {
			setConfirmState({ ...opts, resolve });
		});
	}, []);

	const prompt = useCallback((opts: PromptOptions) => {
		setPromptValue(opts.initialValue ?? "");
		return new Promise<string | null>((resolve) => {
			setPromptState({ ...opts, resolve });
		});
	}, []);

	const actionSheet = useCallback((opts: ActionSheetOptions) => {
		setSheetState(opts);
	}, []);

	const toast = useCallback((message: string, kind: "info" | "success" | "error" = "info") => {
		if (toastTimer.current) clearTimeout(toastTimer.current);
		setToastState({ message, kind });
		toastTimer.current = setTimeout(() => setToastState(null), 2800);
	}, []);

	const closeConfirm = (ok: boolean) => {
		const resolver = confirmState?.resolve;
		setConfirmState(null);
		resolver?.(ok);
	};

	const closePrompt = (value: string | null) => {
		const resolver = promptState?.resolve;
		setPromptState(null);
		resolver?.(value);
	};

	return (
		<DialogContext.Provider value={{ confirm, prompt, actionSheet, toast }}>
			{children}

			{/* Custom Confirm Dialog */}
			<Modal visible={Boolean(confirmState)} transparent animationType="fade" onRequestClose={() => closeConfirm(false)}>
				<Pressable style={styles.backdrop} onPress={() => closeConfirm(false)}>
					<Pressable
						style={[styles.dialog, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<Text style={[styles.dialogTitle, { color: theme.text }]}>{confirmState?.title}</Text>
						{confirmState?.message ? (
							<Text style={[styles.dialogMsg, { color: theme.textMuted }]}>{confirmState.message}</Text>
						) : null}
						<View style={styles.dialogActions}>
							<Pressable
								style={[styles.btn, { borderColor: theme.border, backgroundColor: "transparent" }]}
								onPress={() => closeConfirm(false)}
							>
								<Text style={[styles.btnText, { color: theme.textMuted }]}>{confirmState?.cancelLabel ?? "Cancel"}</Text>
							</Pressable>
							<Pressable
								style={[
									styles.btn,
									confirmState?.destructive
										? { backgroundColor: theme.error, borderColor: theme.error }
										: { backgroundColor: theme.primaryBg, borderColor: theme.primaryBg },
								]}
								onPress={() => closeConfirm(true)}
							>
								<Text style={[styles.btnText, { color: confirmState?.destructive ? "#ffffff" : theme.primaryFg, fontWeight: "700" }]}>
									{confirmState?.confirmLabel ?? "Confirm"}
								</Text>
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
			</Modal>

			{/* Custom Input / Rename Dialog */}
			<Modal visible={Boolean(promptState)} transparent animationType="fade" onRequestClose={() => closePrompt(null)}>
				<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
					<Pressable style={styles.backdrop} onPress={() => closePrompt(null)}>
					<Pressable
						style={[styles.dialog, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<Text style={[styles.dialogTitle, { color: theme.text }]}>{promptState?.title}</Text>
						{promptState?.message ? (
							<Text style={[styles.dialogMsg, { color: theme.textMuted }]}>{promptState.message}</Text>
						) : null}
						<TextInput
							value={promptValue}
							onChangeText={setPromptValue}
							placeholder={promptState?.placeholder}
							placeholderTextColor={theme.textMuted}
							autoFocus
							onSubmitEditing={() => closePrompt(promptValue)}
							style={[styles.input, { backgroundColor: theme.background, borderColor: theme.border, color: theme.text }]}
						/>
						<View style={styles.dialogActions}>
							<Pressable style={[styles.btn, { borderColor: theme.border }]} onPress={() => closePrompt(null)}>
								<Text style={[styles.btnText, { color: theme.textMuted }]}>Cancel</Text>
							</Pressable>
							<Pressable
								style={[styles.btn, { backgroundColor: theme.primaryBg, borderColor: theme.primaryBg }]}
								onPress={() => closePrompt(promptValue)}
							>
								<Text style={[styles.btnText, { color: theme.primaryFg, fontWeight: "700" }]}>
									{promptState?.confirmLabel ?? "Save"}
								</Text>
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
				</KeyboardAvoidingView>
			</Modal>

			{/* Custom Bottom Action Sheet (replaces long-press Alert) */}
			<Modal visible={Boolean(sheetState)} transparent animationType="slide" onRequestClose={() => setSheetState(null)}>
				<Pressable style={styles.sheetBackdrop} onPress={() => setSheetState(null)}>
					<Pressable
						style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}
						onPress={(e) => e.stopPropagation()}
					>
						<View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
						<Text style={[styles.sheetTitle, { color: theme.text }]} numberOfLines={1}>{sheetState?.title}</Text>
						{sheetState?.subtitle ? (
							<Text style={[styles.sheetSub, { color: theme.textMuted }]} numberOfLines={1}>{sheetState.subtitle}</Text>
						) : null}
						<View style={{ marginTop: 10, gap: 6 }}>
							{sheetState?.actions.map((action, idx) => (
								<Pressable
									key={idx}
									style={[styles.sheetItem, { borderColor: theme.hairline, backgroundColor: theme.background }]}
									onPress={() => {
										setSheetState(null);
										void action.onPress();
									}}
								>
									<Text style={[styles.sheetItemText, { color: action.destructive ? theme.error : theme.text }]}>
										{action.label}
									</Text>
								</Pressable>
							))}
							<Pressable
								style={[styles.sheetItem, { borderColor: "transparent", marginTop: 4 }]}
								onPress={() => setSheetState(null)}
							>
								<Text style={[styles.sheetItemText, { color: theme.textMuted, textAlign: "center" }]}>Cancel</Text>
							</Pressable>
						</View>
					</Pressable>
				</Pressable>
			</Modal>

			{/* Non-blocking Toast Pill */}
			{toastState && (
				<View pointerEvents="none" style={[styles.toastWrap, { top: Math.max(12, insets.top + 8) }]}>
					<View
						style={[
							styles.toast,
							{
								backgroundColor: theme.surface,
								borderColor:
									toastState.kind === "error"
										? theme.error
										: toastState.kind === "success"
											? theme.success
											: theme.border,
							},
						]}
					>
						<Text style={[styles.toastText, { color: theme.text }]}>{toastState.message}</Text>
					</View>
				</View>
			)}
		</DialogContext.Provider>
	);
}

export function useDialog(): DialogContextValue {
	return useContext(DialogContext);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)", justifyContent: "center", alignItems: "center", padding: 24 },
	dialog: { width: "100%", maxWidth: 360, borderRadius: 12, borderWidth: 1, padding: 18, gap: 10 },
	dialogTitle: { fontSize: 16, fontWeight: "600" },
	dialogMsg: { fontSize: 13, lineHeight: 19 },
	dialogActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 6 },
	btn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
	btnText: { fontSize: 13, fontWeight: "500" },
	input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
	sheetBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
	sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24 },
	sheetHandle: { alignSelf: "center", width: 38, height: 4, borderRadius: 99, marginBottom: 12 },
	sheetTitle: { fontSize: 15, fontWeight: "600" },
	sheetSub: { fontSize: 12, marginTop: 2 },
	sheetItem: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
	sheetItemText: { fontSize: 14, fontWeight: "500" },
	toastWrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
	toast: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 9, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 10, elevation: 6 },
	toastText: { fontSize: 12, fontWeight: "500" },
});
