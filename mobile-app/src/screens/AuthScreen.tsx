import React, { useMemo, useState } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Eye, EyeOff } from "lucide-react-native";
import { LhMark } from "../components/LhMark";
import { useTheme } from "../theme/themes";
import { convexSignIn, convexSignUp, evaluateMobilePasswordStrength, type ConvexSession } from "../lib/convex-auth";
import { useKeyboardHeight } from "../lib/useKeyboardHeight";

export function AuthScreen({
	onAuthenticated,
	onContinueOffline,
}: {
	onAuthenticated: (session: ConvexSession) => void;
	onContinueOffline: () => void;
}) {
	const { theme } = useTheme();
	const keyboardHeight = useKeyboardHeight();
	const [mode, setMode] = useState<"signup" | "signin">("signup");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const strength = useMemo(
		() => evaluateMobilePasswordStrength(password, username),
		[password, username],
	);

	const submit = async () => {
		if (pending) return;
		setError(null);
		if (mode === "signup" && password !== confirmPassword) {
			setError("Passwords do not match.");
			return;
		}
		setPending(true);
		try {
			const res =
				mode === "signup"
					? await convexSignUp(username, password)
					: await convexSignIn(username, password);
			if (!res.ok) {
				setError(res.error);
				return;
			}
			onAuthenticated(res.session);
		} finally {
			setPending(false);
		}
	};

	const switchMode = (next: "signup" | "signin") => {
		setMode(next);
		setError(null);
	};

	return (
		<SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={["top", "bottom"]}>
			<StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
			<KeyboardAvoidingView
				style={{ flex: 1 }}
				behavior={Platform.OS === "ios" ? "padding" : "height"}
			>
				<ScrollView
					contentContainerStyle={[styles.scroll, { paddingBottom: 20 + keyboardHeight }]}
					keyboardShouldPersistTaps="handled"
				>
					<View style={styles.brandBlock}>
						<LhMark size={40} primary={theme.text} muted={theme.textMuted} />
						<Text style={[styles.title, { color: theme.text }]}>Prove</Text>
						<Text style={[styles.subtitle, { color: theme.textMuted }]}>
							{mode === "signup"
								? "Create an account to sync your lessons, graph, and flashcards across devices."
								: "Sign in to pick up where you left off."}
						</Text>
					</View>

					<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
						<View style={[styles.toggleRow, { backgroundColor: theme.background, borderColor: theme.hairline }]}>
							<Pressable
								onPress={() => switchMode("signup")}
								style={[
									styles.toggleBtn,
									mode === "signup" && { backgroundColor: theme.surfaceAlt },
								]}
							>
								<Text
									style={[
										styles.toggleText,
										{ color: mode === "signup" ? theme.text : theme.textMuted },
									]}
								>
									Create Account
								</Text>
							</Pressable>
							<Pressable
								onPress={() => switchMode("signin")}
								style={[
									styles.toggleBtn,
									mode === "signin" && { backgroundColor: theme.surfaceAlt },
								]}
							>
								<Text
									style={[
										styles.toggleText,
										{ color: mode === "signin" ? theme.text : theme.textMuted },
									]}
								>
									Sign In
								</Text>
							</Pressable>
						</View>

						<View style={styles.field}>
							<Text style={[styles.label, { color: theme.textMuted }]}>USERNAME</Text>
							<TextInput
								value={username}
								onChangeText={setUsername}
								placeholder="e.g. saifan"
								placeholderTextColor={theme.textMuted}
								autoCapitalize="none"
								autoCorrect={false}
								autoComplete="username"
								textContentType="username"
								returnKeyType="next"
								style={[
									styles.input,
									{ backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
								]}
							/>
						</View>

						<View style={styles.field}>
							<View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
								<Text style={[styles.label, { color: theme.textMuted }]}>PASSWORD</Text>
								{mode === "signup" && password.length > 0 && (
									<Text
										style={{
											fontSize: 10,
											fontWeight: "700",
											color: strength.score >= 3 ? theme.success : strength.score === 2 ? theme.accent : theme.error,
										}}
									>
										{strength.label}
									</Text>
								)}
							</View>
							<View
								style={[
									styles.passwordRow,
									{ backgroundColor: theme.background, borderColor: theme.border },
								]}
							>
								<TextInput
									value={password}
									onChangeText={setPassword}
									placeholder={mode === "signup" ? "Create a password (8+ chars)" : "Enter your password"}
									placeholderTextColor={theme.textMuted}
									secureTextEntry={!showPassword}
									autoCapitalize="none"
									autoCorrect={false}
									autoComplete={mode === "signup" ? "new-password" : "current-password"}
									textContentType={mode === "signup" ? "newPassword" : "password"}
									returnKeyType={mode === "signup" ? "next" : "go"}
									onSubmitEditing={() => {
										if (mode === "signin") void submit();
									}}
									style={[styles.passwordInput, { color: theme.text }]}
								/>
								<Pressable
									onPress={() => setShowPassword((v) => !v)}
									hitSlop={8}
									style={styles.eyeBtn}
									accessibilityLabel={showPassword ? "Hide password" : "Show password"}
								>
									{showPassword ? (
										<EyeOff color={theme.textMuted} size={18} />
									) : (
										<Eye color={theme.textMuted} size={18} />
									)}
								</Pressable>
							</View>
						</View>

						{mode === "signup" && (
							<View style={styles.field}>
								<Text style={[styles.label, { color: theme.textMuted }]}>CONFIRM PASSWORD</Text>
								<TextInput
									value={confirmPassword}
									onChangeText={setConfirmPassword}
									placeholder="Re-enter your password"
									placeholderTextColor={theme.textMuted}
									secureTextEntry={!showPassword}
									autoCapitalize="none"
									autoCorrect={false}
									returnKeyType="go"
									onSubmitEditing={() => void submit()}
									style={[
										styles.input,
										{ backgroundColor: theme.background, borderColor: theme.border, color: theme.text },
									]}
								/>
							</View>
						)}

						{error ? (
							<View style={[styles.errorBox, { borderColor: theme.error, backgroundColor: theme.background }]}>
								<Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
							</View>
						) : null}

						<Pressable
							onPress={() => void submit()}
							disabled={pending}
							style={[
								styles.submitBtn,
								{ backgroundColor: theme.primaryBg, opacity: pending ? 0.7 : 1 },
							]}
						>
							{pending ? (
								<ActivityIndicator color={theme.primaryFg} size="small" />
							) : (
								<Text style={[styles.submitText, { color: theme.primaryFg }]}>
									{mode === "signup" ? "Create Account & Start" : "Sign In"}
								</Text>
							)}
						</Pressable>
					</View>

					<Pressable onPress={onContinueOffline} style={styles.offlineBtn} hitSlop={8}>
						<Text style={[styles.offlineText, { color: theme.textMuted }]}>
							Continue offline (local only)
						</Text>
					</Pressable>
				</ScrollView>
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	scroll: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 20 },
	brandBlock: { alignItems: "center", gap: 8 },
	title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
	subtitle: { fontSize: 13, textAlign: "center", lineHeight: 19, maxWidth: 320 },
	card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 14 },
	toggleRow: { flexDirection: "row", borderWidth: 1, borderRadius: 9, padding: 3, gap: 3 },
	toggleBtn: { flex: 1, paddingVertical: 8, borderRadius: 6, alignItems: "center" },
	toggleText: { fontSize: 12, fontWeight: "600" },
	field: { gap: 6 },
	label: { fontSize: 10, fontWeight: "600", letterSpacing: 1.0 },
	input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15 },
	passwordRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 8, paddingLeft: 12, paddingRight: 6 },
	passwordInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
	eyeBtn: { padding: 6 },
	errorBox: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
	errorText: { fontSize: 12, lineHeight: 17 },
	submitBtn: { borderRadius: 9, paddingVertical: 13, alignItems: "center", justifyContent: "center", marginTop: 2 },
	submitText: { fontSize: 14, fontWeight: "600" },
	offlineBtn: { alignSelf: "center", paddingVertical: 8, paddingHorizontal: 12 },
	offlineText: { fontSize: 12, fontWeight: "500" },
});
