import React, { useEffect, useRef, useState } from "react";
import {
	ActivityIndicator,
	Animated,
	Linking,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from "react-native";
import Svg, { Circle, Line } from "react-native-svg";
import { ArrowRight, Check, ExternalLink, Eye, EyeOff, FilePlus2, Sparkles, Upload } from "lucide-react-native";
import { useTheme } from "../theme/themes";
import { MOBILE_MOTION, runFadeSlide, useReducedMotion } from "../theme/motion";
import { loadProviderConfig, saveProviderConfig } from "../lib/secure-config";
import { testProviderConnection } from "../ai/providers";
import { saveOnboardingState, upsertTopic } from "../db/store";
import { scheduleCloudSync } from "../lib/convex-auth";
import { getFocusPermissionStatus, openShieldPermission } from "../native/focusShield";
import type { ProviderConfig, SyncOnboardingState } from "../types";

const GOALS = [
	"Academic learning",
	"Understanding difficult concepts",
	"Exploring ideas",
	"Building technical skills",
	"Organising knowledge",
] as const;

const PROVIDERS = [
	{
		id: "openai" as const,
		label: "OpenAI",
		placeholder: "sk-...",
		docsUrl: "https://platform.openai.com/api-keys",
		models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
	},
	{
		id: "gemini" as const,
		label: "Google Gemini",
		placeholder: "AIza...",
		docsUrl: "https://aistudio.google.com/apikey",
		models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
	},
	{
		id: "groq" as const,
		label: "Groq",
		placeholder: "gsk_...",
		docsUrl: "https://console.groq.com/keys",
		models: ["llama-3.3-70b-versatile", "mixtral-8x7b-32768"],
	},
	{
		id: "perplexity" as const,
		label: "Perplexity",
		placeholder: "pplx-...",
		docsUrl: "https://www.perplexity.ai/settings/api",
		models: ["sonar", "sonar-pro"],
	},
] as const;

const PRESET_TOPICS = ["Mathematics", "Programming", "Science", "Business", "Personal Development"] as const;

export function OnboardingScreen({
	initialState,
	onComplete,
}: {
	initialState: SyncOnboardingState;
	onComplete: (firstAction: "note" | "learn" | "import") => void;
}) {
	const { theme } = useTheme();
	const reducedMotion = useReducedMotion();
	const [step, setStep] = useState(Math.max(0, Math.min(5, initialState.currentStep || 0)));
	const [goals, setGoals] = useState<string[]>(initialState.goals ?? []);
	const [providerId, setProviderId] = useState<(typeof PROVIDERS)[number]["id"]>("openai");
	const [apiKey, setApiKey] = useState("");
	const [showKey, setShowKey] = useState(false);
	const [model, setModel] = useState<string>("gpt-4o-mini");
	const [testing, setTesting] = useState(false);
	const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
	const [topicName, setTopicName] = useState("Mathematics");
	const [customTopic, setCustomTopic] = useState("");
	const [firstTopicId, setFirstTopicId] = useState<string | undefined>(initialState.firstTopicId);
	const [firstAction, setFirstAction] = useState<"note" | "learn" | "import">("learn");
	const [saving, setSaving] = useState(false);

	const opacity = useRef(new Animated.Value(1)).current;
	const translateY = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		runFadeSlide(opacity, translateY, reducedMotion, MOBILE_MOTION.normalMs);
	}, [step, opacity, translateY, reducedMotion]);

	const activeProv = PROVIDERS.find((p) => p.id === providerId) ?? PROVIDERS[0];

	const selectProvider = (id: (typeof PROVIDERS)[number]["id"]) => {
		setProviderId(id);
		const found = PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
		setModel(found.models[0]);
		setApiKey("");
		setKeyMsg(null);
	};

	const goStep = async (next: number, extra?: Partial<SyncOnboardingState>) => {
		setStep(next);
		await saveOnboardingState({ currentStep: next, goals, firstTopicId, ...extra });
	};

	const toggleGoal = (g: string) => {
		setGoals((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
	};

	const handleSaveAndTestProvider = async () => {
		const trimmed = apiKey.trim();
		if (!trimmed) {
			setKeyMsg({ ok: false, text: "Enter an API key or tap 'I'll configure this later'." });
			return;
		}
		setTesting(true);
		setKeyMsg(null);
		try {
			const cur = await loadProviderConfig();
			let nextCfg: ProviderConfig = { ...cur };
			if (providerId === "gemini") {
				nextCfg = { ...cur, activeProvider: "gemini", geminiKey: trimmed, geminiModel: model };
			} else if (providerId === "openai") {
				nextCfg = { ...cur, activeProvider: "openai", openaiKey: trimmed, openaiModel: model };
			} else if (providerId === "groq") {
				nextCfg = {
					...cur,
					activeProvider: "custom",
					customBaseUrl: "https://api.groq.com/openai/v1",
					customKey: trimmed,
					customModel: model,
				};
			} else {
				nextCfg = {
					...cur,
					activeProvider: "custom",
					customBaseUrl: "https://api.perplexity.ai",
					customKey: trimmed,
					customModel: model,
				};
			}
			const check = await testProviderConnection(nextCfg);
			await saveProviderConfig(nextCfg);
			if (!check.ok) {
				setKeyMsg({ ok: false, text: check.error || "Key saved locally, but validation failed. Retry or continue." });
				return;
			}
			setKeyMsg({ ok: true, text: `${activeProv.label} connected (${check.latencyMs ?? 0}ms). Stored in SecureStore.` });
			await goStep(3);
		} catch (err) {
			setKeyMsg({ ok: false, text: err instanceof Error ? err.message : "Validation failed." });
		} finally {
			setTesting(false);
		}
	};

	const handleCreateFirstTopic = async () => {
		const finalName = (customTopic.trim() || topicName).trim();
		if (!finalName) return;
		setSaving(true);
		try {
			const topic = await upsertTopic({ name: finalName });
			setFirstTopicId(topic.id);
			await goStep(4, { firstTopicId: topic.id });
		} finally {
			setSaving(false);
		}
	};

	const handleFinish = async () => {
		setSaving(true);
		try {
			await saveOnboardingState({ completed: true, currentStep: 5, goals, firstTopicId });
			scheduleCloudSync();
			onComplete(firstAction);
		} finally {
			setSaving(false);
		}
	};

	return (
		<ScrollView
			style={[styles.root, { backgroundColor: theme.background }]}
			contentContainerStyle={styles.scrollContent}
			keyboardShouldPersistTaps="handled"
		>
			<View style={styles.topRow}>
				<Text style={[styles.stepMono, { color: theme.textMuted }]}>{`PROVE · SETUP ${step + 1}/6`}</Text>
				<View style={styles.dots}>
					{[0, 1, 2, 3, 4, 5].map((i) => (
						<View
							key={i}
							style={[
								styles.dot,
								{ backgroundColor: i <= step ? theme.text : theme.hairline },
							]}
						/>
					))}
				</View>
			</View>

			<Animated.View style={{ opacity, transform: [{ translateY }], gap: 18 }}>
				{step === 0 && (
					<View style={styles.section}>
						<View style={[styles.heroGraphic, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Svg width="240" height="90" viewBox="0 0 240 90">
								<Line x1="30" y1="45" x2="95" y2="20" stroke={theme.border} strokeWidth="1.5" />
								<Line x1="30" y1="45" x2="95" y2="70" stroke={theme.border} strokeWidth="1.5" />
								<Line x1="95" y1="20" x2="160" y2="45" stroke={theme.border} strokeWidth="1.5" />
								<Line x1="95" y1="70" x2="160" y2="45" stroke={theme.border} strokeWidth="1.5" />
								<Line x1="160" y1="45" x2="215" y2="28" stroke={theme.border} strokeWidth="1.5" />
								<Line x1="160" y1="45" x2="215" y2="65" stroke={theme.border} strokeWidth="1.5" />
								<Circle cx="30" cy="45" r="5" fill={theme.text} />
								<Circle cx="95" cy="20" r="4.5" fill={theme.textMuted} />
								<Circle cx="95" cy="70" r="4.5" fill={theme.textMuted} />
								<Circle cx="160" cy="45" r="6" fill={theme.text} />
								<Circle cx="215" cy="28" r="4" fill={theme.textMuted} />
								<Circle cx="215" cy="65" r="4" fill={theme.textMuted} />
							</Svg>
						</View>
						<Text style={[styles.heroTitle, { color: theme.text }]}>Your knowledge. Your system.</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>
							Prove connects notes, concepts, learning sessions, and spaced repetition into one Personal Knowledge Operating System:
						</Text>
						<Text style={[styles.loopMono, { color: theme.text }]}>
							CAPTURE → ORGANISE → UNDERSTAND → RETAIN → EVOLVE
						</Text>
						<Pressable
							onPress={() => void goStep(1)}
							style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
						>
							<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Get Started</Text>
							<ArrowRight color={theme.primaryFg} size={16} />
						</Pressable>
					</View>
				)}

				{step === 1 && (
					<View style={styles.section}>
						<Text style={[styles.h2, { color: theme.text }]}>How will you use Prove?</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>Select all that apply.</Text>
						<View style={{ gap: 10 }}>
							{GOALS.map((g) => {
								const active = goals.includes(g);
								return (
									<Pressable
										key={g}
										onPress={() => toggleGoal(g)}
										style={[
											styles.choiceRow,
											{
												backgroundColor: active ? theme.surfaceAlt : theme.surface,
												borderColor: active ? theme.text : theme.hairline,
											},
										]}
									>
										<Text style={{ color: theme.text, fontSize: 14, flex: 1 }}>{g}</Text>
										{active ? <Check color={theme.text} size={16} /> : null}
									</Pressable>
								);
							})}
						</View>
						<View style={styles.navRow}>
							<Pressable onPress={() => void goStep(0)} style={[styles.secBtn, { borderColor: theme.border }]}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Back</Text>
							</Pressable>
							<Pressable onPress={() => void goStep(2)} style={[styles.primaryBtn, { backgroundColor: theme.primaryBg, flex: 1 }]}>
								<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Continue</Text>
								<ArrowRight color={theme.primaryFg} size={16} />
							</Pressable>
						</View>
					</View>
				)}

				{step === 2 && (
					<View style={styles.section}>
						<Text style={[styles.h2, { color: theme.text }]}>AI Provider Setup</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>
							Keys stay inside Android SecureStore on this device and are never synced to Convex.
						</Text>
						<View style={styles.chipWrap}>
							{PROVIDERS.map((p) => {
								const active = p.id === providerId;
								return (
									<Pressable
										key={p.id}
										onPress={() => selectProvider(p.id)}
										style={[
											styles.chip,
											{
												backgroundColor: active ? theme.primaryBg : theme.surface,
												borderColor: active ? theme.primaryBg : theme.hairline,
											},
										]}
									>
										<Text style={{ color: active ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>
											{p.label}
										</Text>
									</Pressable>
								);
							})}
						</View>

						<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<View style={styles.cardRowBetween}>
								<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>{activeProv.label} API Key</Text>
								<Pressable
									onPress={() => void Linking.openURL(activeProv.docsUrl)}
									style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
								>
									<Text style={{ color: theme.accent, fontSize: 12 }}>Get key</Text>
									<ExternalLink color={theme.accent} size={12} />
								</Pressable>
							</View>
							<View style={styles.keyRow}>
								<TextInput
									value={apiKey}
									onChangeText={setApiKey}
									placeholder={activeProv.placeholder}
									placeholderTextColor={theme.textMuted}
									secureTextEntry={!showKey}
									autoCapitalize="none"
									autoCorrect={false}
									style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background, flex: 1 }]}
								/>
								<Pressable
									onPress={() => setShowKey((s) => !s)}
									style={[styles.eyeBtn, { borderColor: theme.border, backgroundColor: theme.background }]}
									accessibilityLabel={showKey ? "Hide API key" : "Show API key"}
								>
									{showKey ? <EyeOff color={theme.textMuted} size={17} /> : <Eye color={theme.textMuted} size={17} />}
								</Pressable>
							</View>

							<Text style={{ color: theme.textMuted, fontSize: 11 }}>Model</Text>
							<View style={styles.chipWrap}>
								{activeProv.models.map((m) => (
									<Pressable
										key={m}
										onPress={() => setModel(m)}
										style={[
											styles.modelChip,
											{
												borderColor: model === m ? theme.text : theme.hairline,
												backgroundColor: model === m ? theme.surfaceAlt : theme.background,
											},
										]}
									>
										<Text style={{ color: theme.text, fontSize: 11 }}>{m}</Text>
									</Pressable>
								))}
							</View>

							{keyMsg ? (
								<Text style={{ color: keyMsg.ok ? theme.success : theme.error, fontSize: 12 }}>{keyMsg.text}</Text>
							) : null}
						</View>

						<Pressable onPress={() => void goStep(3)} style={{ alignSelf: "center", paddingVertical: 6 }}>
							<Text style={{ color: theme.textMuted, fontSize: 13 }}>I'll configure this later</Text>
						</Pressable>

						<View style={styles.navRow}>
							<Pressable onPress={() => void goStep(1)} style={[styles.secBtn, { borderColor: theme.border }]}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Back</Text>
							</Pressable>
							<Pressable
								onPress={() => void handleSaveAndTestProvider()}
								disabled={testing}
								style={[styles.primaryBtn, { backgroundColor: theme.primaryBg, flex: 1 }]}
							>
								{testing ? (
									<ActivityIndicator color={theme.primaryFg} size="small" />
								) : (
									<>
										<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Validate &amp; Continue</Text>
										<ArrowRight color={theme.primaryFg} size={16} />
									</>
								)}
							</Pressable>
						</View>
					</View>
				)}

				{step === 3 && (
					<View style={styles.section}>
						<Text style={[styles.h2, { color: theme.text }]}>First Knowledge Space</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>Choose a starter topic or create your own.</Text>
						<View style={styles.chipWrap}>
							{PRESET_TOPICS.map((t) => {
								const active = !customTopic && topicName === t;
								return (
									<Pressable
										key={t}
										onPress={() => {
											setTopicName(t);
											setCustomTopic("");
										}}
										style={[
											styles.chip,
											{
												backgroundColor: active ? theme.primaryBg : theme.surface,
												borderColor: active ? theme.primaryBg : theme.hairline,
											},
										]}
									>
										<Text style={{ color: active ? theme.primaryFg : theme.text, fontSize: 12, fontWeight: "600" }}>{t}</Text>
									</Pressable>
								);
							})}
						</View>
						<TextInput
							value={customTopic}
							onChangeText={setCustomTopic}
							placeholder="Custom topic (e.g. Organic Chemistry)"
							placeholderTextColor={theme.textMuted}
							style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface }]}
						/>
						<View style={styles.navRow}>
							<Pressable onPress={() => void goStep(2)} style={[styles.secBtn, { borderColor: theme.border }]}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Back</Text>
							</Pressable>
							<Pressable
								onPress={() => void handleCreateFirstTopic()}
								disabled={saving}
								style={[styles.primaryBtn, { backgroundColor: theme.primaryBg, flex: 1 }]}
							>
								<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Create Space</Text>
								<ArrowRight color={theme.primaryFg} size={16} />
							</Pressable>
						</View>
					</View>
				)}

				{step === 4 && (
					<View style={styles.section}>
						<Text style={[styles.h2, { color: theme.text }]}>First Action</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>How would you like to start?</Text>
						<View style={{ gap: 10 }}>
							{[
								{ id: "note" as const, title: "Create a note", desc: "Capture ideas in the Knowledge editor.", Icon: FilePlus2 },
								{ id: "learn" as const, title: "Start an AI learning session", desc: "Teach, practice, or explore.", Icon: Sparkles },
								{ id: "import" as const, title: "Import a resource", desc: "Attach PDFs or notes to learn from.", Icon: Upload },
							].map(({ id, title, desc, Icon }) => {
								const active = firstAction === id;
								return (
									<Pressable
										key={id}
										onPress={() => setFirstAction(id)}
										style={[
											styles.choiceRow,
											{
												backgroundColor: active ? theme.surfaceAlt : theme.surface,
												borderColor: active ? theme.text : theme.hairline,
											},
										]}
									>
										<Icon color={theme.text} size={18} />
										<View style={{ flex: 1 }}>
											<Text style={{ color: theme.text, fontSize: 14, fontWeight: "600" }}>{title}</Text>
											<Text style={{ color: theme.textMuted, fontSize: 12 }}>{desc}</Text>
										</View>
									</Pressable>
								);
							})}
						</View>
						<View style={styles.navRow}>
							<Pressable onPress={() => void goStep(3)} style={[styles.secBtn, { borderColor: theme.border }]}>
								<Text style={{ color: theme.textMuted, fontSize: 13 }}>Back</Text>
							</Pressable>
							<Pressable onPress={() => void goStep(5)} style={[styles.primaryBtn, { backgroundColor: theme.primaryBg, flex: 1 }]}>
								<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Continue</Text>
								<ArrowRight color={theme.primaryFg} size={16} />
							</Pressable>
						</View>
					</View>
				)}

				{step === 5 && (
					<View style={styles.section}>
						<Text style={[styles.h2, { color: theme.text }]}>Workspace Ready</Text>
						<Text style={[styles.bodyText, { color: theme.textMuted }]}>
							Your existing chats, knowledge graph, and flashcards are preserved and synced.
						</Text>
						<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
							<Text style={{ color: theme.textMuted, fontSize: 12 }}>
								First space: <Text style={{ color: theme.text, fontWeight: "600" }}>{customTopic.trim() || topicName}</Text>
							</Text>
							<Text style={{ color: theme.textMuted, fontSize: 12 }}>
								Goals: <Text style={{ color: theme.text }}>{goals.length ? goals.join(", ") : "General learning"}</Text>
							</Text>
						</View>
						{(() => {
							const sp = getFocusPermissionStatus();
							return (
								<View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.hairline }]}>
									<Text style={{ color: theme.text, fontSize: 13, fontWeight: "600" }}>Focus Shield Setup (Optional)</Text>
									<Text style={{ color: theme.textMuted, fontSize: 12 }}>
										{sp.nativeAvailable
											? "Enable these permissions so distracting apps are blocked during focus timers."
											: "Available in the Prove Android APK. You can also manage these anytime in Settings → Permissions."}
									</Text>
									{([
										{ key: "accessibility" as const, label: "Accessibility Service", granted: sp.accessibility },
										{ key: "overlay" as const, label: "Draw Over Apps", granted: sp.overlay },
										{ key: "usageStats" as const, label: "Usage Access", granted: sp.usageStats },
										{ key: "battery" as const, label: "Unrestricted Battery", granted: sp.batteryUnrestricted },
									]).map((row) => (
										<View key={row.key} style={styles.cardRowBetween}>
											<Text style={{ color: row.granted ? theme.success : theme.textMuted, fontSize: 12 }}>
												{row.granted ? "✓ " : "○ "}
												{row.label}
											</Text>
											<Pressable
												onPress={() => openShieldPermission(row.key)}
												style={[styles.modelChip, { borderColor: row.granted ? theme.success : theme.border }]}
											>
												<Text style={{ color: row.granted ? theme.success : theme.text, fontSize: 11, fontWeight: "600" }}>
													{row.granted ? "Enabled" : "Enable"}
												</Text>
											</Pressable>
										</View>
									))}
									<Text style={{ color: theme.textMuted, fontSize: 11 }}>
										Android 13+: if Accessibility is restricted, open App Info → ⋮ → Allow restricted settings.
									</Text>
								</View>
							);
						})()}
						<Pressable
							onPress={() => void handleFinish()}
							disabled={saving}
							style={[styles.primaryBtn, { backgroundColor: theme.primaryBg }]}
						>
							<Text style={[styles.primaryBtnText, { color: theme.primaryFg }]}>Enter Prove</Text>
							<ArrowRight color={theme.primaryFg} size={16} />
						</Pressable>
					</View>
				)}
			</Animated.View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	scrollContent: { padding: 20, paddingTop: 32, paddingBottom: 48, gap: 22 },
	topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	stepMono: { fontSize: 11, fontWeight: "600", letterSpacing: 1 },
	dots: { flexDirection: "row", gap: 5 },
	dot: { width: 16, height: 4, borderRadius: 99 },
	section: { gap: 14 },
	heroGraphic: { borderRadius: 14, borderWidth: 1, paddingVertical: 16, alignItems: "center" },
	heroTitle: { fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
	h2: { fontSize: 20, fontWeight: "700" },
	bodyText: { fontSize: 14, lineHeight: 20 },
	loopMono: { fontSize: 11, fontWeight: "600", letterSpacing: 0.6 },
	primaryBtn: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
		paddingVertical: 13,
		paddingHorizontal: 18,
		borderRadius: 11,
	},
	primaryBtnText: { fontSize: 14, fontWeight: "600" },
	secBtn: {
		paddingVertical: 13,
		paddingHorizontal: 16,
		borderRadius: 11,
		borderWidth: 1,
		alignItems: "center",
		justifyContent: "center",
	},
	navRow: { flexDirection: "row", gap: 10, marginTop: 4 },
	choiceRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		padding: 14,
		borderRadius: 12,
		borderWidth: 1,
	},
	chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: 1 },
	modelChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7, borderWidth: 1 },
	card: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 10 },
	cardRowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	keyRow: { flexDirection: "row", gap: 8, alignItems: "center" },
	input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
	eyeBtn: { width: 42, height: 42, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
