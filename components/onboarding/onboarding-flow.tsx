"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Eye, EyeOff, ExternalLink, FilePlus2, Network, Sparkles, Upload } from "lucide-react";
import { Button } from "@openai/apps-sdk-ui/components/Button";
import { Input } from "@openai/apps-sdk-ui/components/Input";
import { Badge } from "@openai/apps-sdk-ui/components/Badge";
import { Alert } from "@openai/apps-sdk-ui/components/Alert";
import { StepTransition } from "@/components/motion-primitives";
import type { SyncOnboardingState } from "@/src/core";

const PERSONALISATION_GOALS = [
	"Academic learning",
	"Understanding difficult concepts",
	"Exploring ideas",
	"Building technical skills",
	"Organising knowledge",
] as const;

const PROVIDERS = [
	{
		id: "openai",
		envVar: "OPENAI_API_KEY",
		label: "OpenAI",
		placeholder: "sk-...",
		docsUrl: "https://platform.openai.com/api-keys",
		models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
	},
	{
		id: "google",
		envVar: "GEMINI_API_KEY",
		label: "Google Gemini",
		placeholder: "AIza...",
		docsUrl: "https://aistudio.google.com/apikey",
		models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
	},
	{
		id: "groq",
		envVar: "GROQ_API_KEY",
		label: "Groq",
		placeholder: "gsk_...",
		docsUrl: "https://console.groq.com/keys",
		models: ["llama-3.3-70b-versatile", "mixtral-8x7b-32768"],
	},
	{
		id: "perplexity",
		envVar: "PERPLEXITY_API_KEY",
		label: "Perplexity",
		placeholder: "pplx-...",
		docsUrl: "https://www.perplexity.ai/settings/api",
		models: ["sonar", "sonar-pro"],
	},
] as const;

const PRESET_TOPICS = [
	"Mathematics",
	"Programming",
	"Science",
	"Business",
	"Personal Development",
] as const;

export function OnboardingFlow({
	initialState,
	onComplete,
}: {
	initialState: SyncOnboardingState;
	onComplete: (nextAction?: "note" | "learn" | "import") => void;
}) {
	const router = useRouter();
	const [step, setStep] = useState(Math.max(0, Math.min(5, initialState.currentStep || 0)));
	const [goals, setGoals] = useState<string[]>(initialState.goals ?? []);
	const [selectedProvider, setSelectedProvider] = useState<(typeof PROVIDERS)[number]>(PROVIDERS[0]);
	const [apiKey, setApiKey] = useState("");
	const [showKey, setShowKey] = useState(false);
	const [selectedModel, setSelectedModel] = useState<string>(PROVIDERS[0].models[0]);
	const [keyStatus, setKeyStatus] = useState<{ tone: "info" | "success" | "danger"; text: string } | null>(null);
	const [savingKey, setSavingKey] = useState(false);

	const [topicName, setTopicName] = useState("Mathematics");
	const [customTopic, setCustomTopic] = useState("");
	const [firstTopicId, setFirstTopicId] = useState<string | undefined>(initialState.firstTopicId);
	const [chosenAction, setChosenAction] = useState<"note" | "learn" | "import">("learn");
	const [savingStep, setSavingStep] = useState(false);

	useEffect(() => {
		setSelectedModel(selectedProvider.models[0]);
		setApiKey("");
		setKeyStatus(null);
	}, [selectedProvider]);

	const persistProgress = async (patch: Partial<SyncOnboardingState>) => {
		await fetch("/api/onboarding", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(patch),
		}).catch(() => {});
	};

	const goToStep = async (nextStep: number, extra?: Partial<SyncOnboardingState>) => {
		setStep(nextStep);
		await persistProgress({ currentStep: nextStep, goals, firstTopicId, ...extra });
	};

	const toggleGoal = (goal: string) => {
		setGoals((prev) => (prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]));
	};

	const handleSaveProvider = async () => {
		const trimmed = apiKey.trim();
		if (!trimmed) {
			setKeyStatus({ tone: "danger", text: "Enter an API key or choose 'I'll configure this later'." });
			return;
		}
		setSavingKey(true);
		setKeyStatus(null);
		try {
			const res = await fetch("/api/keys", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id: selectedProvider.envVar, value: trimmed }),
			});
			const data = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				setKeyStatus({ tone: "danger", text: data.error || "Could not validate or save API key." });
				return;
			}
			// Configure model slot if none set yet
			await fetch("/api/settings/models", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					strong: `${selectedProvider.id}/${selectedModel}`,
					cheap: `${selectedProvider.id}/${selectedModel}`,
					vision: `${selectedProvider.id}/${selectedModel}`,
				}),
			}).catch(() => {});
			setKeyStatus({ tone: "success", text: `${selectedProvider.label} key stored locally in auth.json.` });
			setApiKey("");
			await goToStep(3);
		} catch {
			setKeyStatus({ tone: "danger", text: "Network error while saving credential. Retry." });
		} finally {
			setSavingKey(false);
		}
	};

	const handleCreateTopic = async () => {
		const finalName = (customTopic.trim() || topicName).trim();
		if (!finalName) return;
		setSavingStep(true);
		try {
			const res = await fetch("/api/knowledge", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ kind: "topic", name: finalName }),
			});
			const json = (await res.json().catch(() => ({}))) as { topic?: { id: string } };
			const tid = json.topic?.id;
			setFirstTopicId(tid);
			await goToStep(4, { firstTopicId: tid });
		} finally {
			setSavingStep(false);
		}
	};

	const finishOnboarding = async (action: "note" | "learn" | "import") => {
		setSavingStep(true);
		try {
			await persistProgress({ completed: true, currentStep: 5, goals, firstTopicId });
			void fetch("/api/convex-sync", { method: "POST" }).catch(() => {});
			onComplete(action);
			if (action === "note") router.push("/knowledge");
			else if (action === "learn") router.push("/learn");
			else if (action === "import") router.push("/knowledge?import=1");
		} finally {
			setSavingStep(false);
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-4 sm:p-6 overflow-y-auto">
			<div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xl space-y-6">
				<div className="flex items-center justify-between">
					<div className="flex items-center gap-2">
						<Network className="size-4 text-muted-foreground" />
						<span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
							Prove · Setup {step + 1}/6
						</span>
					</div>
					<div className="flex gap-1.5">
						{[0, 1, 2, 3, 4, 5].map((idx) => (
							<span
								key={idx}
								className={`h-1.5 w-6 rounded-full transition-colors ${
									idx <= step ? "bg-foreground" : "bg-border"
								}`}
							/>
						))}
					</div>
				</div>

				<StepTransition stepKey={step}>
					{step === 0 && (
						<div className="space-y-5">
							<div className="rounded-xl border border-border/70 bg-background/70 p-5 flex items-center justify-center">
								<svg viewBox="0 0 280 96" className="w-full max-w-xs h-24 text-foreground/80">
									<g stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5">
										<line x1="40" y1="48" x2="110" y2="24" />
										<line x1="40" y1="48" x2="110" y2="72" />
										<line x1="110" y1="24" x2="180" y2="48" />
										<line x1="110" y1="72" x2="180" y2="48" />
										<line x1="180" y1="48" x2="245" y2="30" />
										<line x1="180" y1="48" x2="245" y2="68" />
									</g>
									{[
										[40, 48],
										[110, 24],
										[110, 72],
										[180, 48],
										[245, 30],
										[245, 68],
									].map(([cx, cy], i) => (
										<circle key={i} cx={cx} cy={cy} r={i === 3 ? 6 : 4.5} fill="currentColor" />
									))}
								</svg>
							</div>
							<div className="space-y-2">
								<h1 className="text-2xl font-semibold tracking-tight text-foreground">
									Your knowledge. Your system.
								</h1>
								<p className="text-sm text-muted-foreground leading-relaxed">
									Prove is a Personal Knowledge Operating System built around one loop:
									<span className="block mt-1 font-mono text-xs text-foreground">
										CAPTURE → ORGANISE → UNDERSTAND → RETAIN → EVOLVE
									</span>
								</p>
							</div>
							<div className="flex justify-end">
								<Button color="primary" size="lg" onClick={() => void goToStep(1)}>
									Get Started
									<ArrowRight className="size-4" />
								</Button>
							</div>
						</div>
					)}

					{step === 1 && (
						<div className="space-y-5">
							<div className="space-y-1">
								<h2 className="text-lg font-semibold text-foreground">How will you use Prove?</h2>
								<p className="text-xs text-muted-foreground">Select all that fit your workflow.</p>
							</div>
							<div className="grid gap-2">
								{PERSONALISATION_GOALS.map((goal) => {
									const active = goals.includes(goal);
									return (
										<button
											key={goal}
											type="button"
											onClick={() => toggleGoal(goal)}
											className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
												active
													? "border-foreground bg-accent text-foreground"
													: "border-border bg-background text-muted-foreground hover:text-foreground"
											}`}
										>
											<span>{goal}</span>
											{active ? <Check className="size-4" /> : null}
										</button>
									);
								})}
							</div>
							<div className="flex justify-between">
								<Button color="secondary" variant="outline" onClick={() => void goToStep(0)}>
									Back
								</Button>
								<Button color="primary" onClick={() => void goToStep(2)}>
									Continue
									<ArrowRight className="size-4" />
								</Button>
							</div>
						</div>
					)}

					{step === 2 && (
						<div className="space-y-4">
							<div className="space-y-1">
								<h2 className="text-lg font-semibold text-foreground">AI Provider Setup</h2>
								<p className="text-xs text-muted-foreground">
									API keys stay locally on your device in <code className="font-mono">auth.json</code> and are never pushed to Convex cloud sync.
								</p>
							</div>
							<div className="flex flex-wrap gap-2">
								{PROVIDERS.map((p) => (
									<button
										key={p.id}
										type="button"
										onClick={() => setSelectedProvider(p)}
										className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
											selectedProvider.id === p.id
												? "border-foreground bg-accent text-foreground"
												: "border-border bg-background text-muted-foreground hover:text-foreground"
										}`}
									>
										{p.label}
									</button>
								))}
							</div>

							<div className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
								<div className="flex items-center justify-between">
									<span className="text-xs font-medium text-foreground">{selectedProvider.label} API Key</span>
									<a
										href={selectedProvider.docsUrl}
										target="_blank"
										rel="noreferrer"
										className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
									>
										Get key
										<ExternalLink className="size-3" />
									</a>
								</div>
								<div className="flex items-center gap-2">
									<div className="flex-1">
										<Input
											type={showKey ? "text" : "password"}
											value={apiKey}
											onChange={(e) => setApiKey(e.target.value)}
											placeholder={selectedProvider.placeholder}
											aria-label={`${selectedProvider.label} API key`}
										/>
									</div>
									<Button
										color="secondary"
										variant="outline"
										size="md"
										onClick={() => setShowKey((s) => !s)}
										aria-label={showKey ? "Hide API key" : "Show API key"}
									>
										{showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
									</Button>
								</div>

								<div className="space-y-1">
									<span className="text-[11px] text-muted-foreground">Default model</span>
									<div className="flex flex-wrap gap-1.5">
										{selectedProvider.models.map((m) => (
											<button
												key={m}
												type="button"
												onClick={() => setSelectedModel(m)}
												className={`rounded-md border px-2.5 py-1 text-[11px] font-mono ${
													selectedModel === m
														? "border-foreground bg-accent text-foreground"
														: "border-border text-muted-foreground"
												}`}
											>
												{m}
											</button>
										))}
									</div>
								</div>

								{keyStatus ? (
									<Alert color={keyStatus.tone} description={keyStatus.text} />
								) : null}
							</div>

							<div className="flex flex-wrap items-center justify-between gap-2">
								<Button color="secondary" variant="ghost" onClick={() => void goToStep(3)}>
									I&apos;ll configure this later
								</Button>
								<div className="flex gap-2">
									<Button color="secondary" variant="outline" onClick={() => void goToStep(1)}>
										Back
									</Button>
									<Button color="primary" onClick={() => void handleSaveProvider()} loading={savingKey}>
										Save &amp; Continue
									</Button>
								</div>
							</div>
						</div>
					)}

					{step === 3 && (
						<div className="space-y-5">
							<div className="space-y-1">
								<h2 className="text-lg font-semibold text-foreground">Create your first Knowledge Space</h2>
								<p className="text-xs text-muted-foreground">Pick a starter topic or enter your own.</p>
							</div>
							<div className="flex flex-wrap gap-2">
								{PRESET_TOPICS.map((t) => (
									<button
										key={t}
										type="button"
										onClick={() => {
											setTopicName(t);
											setCustomTopic("");
										}}
										className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
											!customTopic && topicName === t
												? "border-foreground bg-accent text-foreground"
												: "border-border bg-background text-muted-foreground hover:text-foreground"
										}`}
									>
										{t}
									</button>
								))}
							</div>
							<div className="space-y-1.5">
								<label className="text-xs text-muted-foreground">Custom topic</label>
								<Input
									value={customTopic}
									onChange={(e) => setCustomTopic(e.target.value)}
									placeholder="e.g. Organic Chemistry, Distributed Systems…"
								/>
							</div>
							<div className="flex justify-between">
								<Button color="secondary" variant="outline" onClick={() => void goToStep(2)}>
									Back
								</Button>
								<Button color="primary" onClick={() => void handleCreateTopic()} loading={savingStep}>
									Create Space
									<ArrowRight className="size-4" />
								</Button>
							</div>
						</div>
					)}

					{step === 4 && (
						<div className="space-y-5">
							<div className="space-y-1">
								<h2 className="text-lg font-semibold text-foreground">Choose your first action</h2>
								<p className="text-xs text-muted-foreground">Where would you like to begin?</p>
							</div>
							<div className="grid gap-2.5">
								{[
									{ id: "note" as const, title: "Create a note", desc: "Capture ideas in the Knowledge editor.", Icon: FilePlus2 },
									{ id: "learn" as const, title: "Start an AI learning session", desc: "Teach, practice, or explore a topic.", Icon: Sparkles },
									{ id: "import" as const, title: "Import a resource", desc: "Bring PDFs or markdown notes into your graph.", Icon: Upload },
								].map(({ id, title, desc, Icon }) => {
									const active = chosenAction === id;
									return (
										<button
											key={id}
											type="button"
											onClick={() => setChosenAction(id)}
											className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
												active
													? "border-foreground bg-accent text-foreground"
													: "border-border bg-background text-muted-foreground hover:text-foreground"
											}`}
										>
											<Icon className="size-4 mt-0.5 shrink-0" />
											<div>
												<div className="text-sm font-medium text-foreground">{title}</div>
												<div className="text-xs text-muted-foreground">{desc}</div>
											</div>
										</button>
									);
								})}
							</div>
							<div className="flex justify-between">
								<Button color="secondary" variant="outline" onClick={() => void goToStep(3)}>
									Back
								</Button>
								<Button color="primary" onClick={() => void goToStep(5)}>
									Review Setup
									<ArrowRight className="size-4" />
								</Button>
							</div>
						</div>
					)}

					{step === 5 && (
						<div className="space-y-5">
							<div className="space-y-1.5">
								<Badge color="success">Ready</Badge>
								<h2 className="text-xl font-semibold text-foreground">Your workspace is ready.</h2>
								<p className="text-sm text-muted-foreground">
									Your existing chats, knowledge graph, and flashcards remain intact and synced across your devices.
								</p>
							</div>
							<div className="rounded-xl border border-border bg-background/60 p-4 space-y-2 text-xs">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Focus areas</span>
									<span className="text-foreground">{goals.length > 0 ? goals.slice(0, 2).join(", ") : "General"}</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">First Knowledge Space</span>
									<span className="text-foreground">{customTopic.trim() || topicName}</span>
								</div>
							</div>
							<div className="flex justify-end">
								<Button
									color="primary"
									size="lg"
									loading={savingStep}
									onClick={() => void finishOnboarding(chosenAction)}
								>
									Enter Prove
									<ArrowRight className="size-4" />
								</Button>
							</div>
						</div>
					)}
				</StepTransition>
			</div>
		</div>
	);
}
