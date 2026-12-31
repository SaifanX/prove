/**
 * Shared catalog of built-in AI Teaching Skills and instant `/` lesson triggers.
 * Pure, browser-safe module shared by Desktop UI, Desktop Agent prompts, and tests.
 */

export interface TeachingSkillDef {
	id: string;
	name: string;
	command: `/${string}`;
	summary: string;
	protocol: string;
}

export interface LessonSlashCommand {
	command: `/${string}`;
	title: string;
	description: string;
	skillId?: string;
	directive: string;
}

export const TEACHING_SKILLS: readonly TeachingSkillDef[] = [
	{
		id: "first-principles",
		name: "First-Principles Derivation",
		command: "/derive",
		summary: "Derive from caveat-free unconditional truths one motivated step at a time.",
		protocol:
			"Start from 1-2 caveat-free unconditional truths the learner already accepts. Motivate why each step or formula is needed ('How could I have discovered this myself?'), never decreeing results out of thin air. Verify each hinge step before stacking the next.",
	},
	{
		id: "socratic-probe",
		name: "Socratic Probe",
		command: "/socratic",
		summary: "Teach through one crisp probing question at a time without lecturing ahead.",
		protocol:
			"Withhold the full explanation. Ask ONE sharp, low-friction guiding question anchored to what the learner already holds so they construct the key insight themselves, then react directly to their answer.",
	},
	{
		id: "feynman-teachback",
		name: "Feynman Teach-Back",
		command: "/feynman",
		summary: "Have the learner explain the core idea in plain language, then repair vague spots.",
		protocol:
			"Prompt the learner (via open recall / explain) to teach the concept back in simple, jargon-free English as if to a younger student. Diagnose exact spots where jargon hid a gap, name them plainly, and rebuild cleanly.",
	},
	{
		id: "worked-example-fade",
		name: "Worked-Example Fade",
		command: "/examples",
		summary: "Pair 1 annotated worked example -> 1 faded step -> 1 unassisted check.",
		protocol:
			"Walk through ONE clean, annotated worked example labeling WHY each step was chosen, immediately followed by a structurally similar faded/check problem for the learner to finish cold.",
	},
	{
		id: "misconception-clinic",
		name: "Misconception Clinic",
		command: "/clinic",
		summary: "Surface subtle traps with a prediction question, contrast wrong intuition vs reality.",
		protocol:
			"Pose a sharp prediction question targeting the most common false intuition on this topic. After they commit, contrast what the naive intuition predicts against what actually happens and lock in the repair.",
	},
	{
		id: "visual-walkthrough",
		name: "Visual Walkthrough",
		command: "/visual",
		summary: "Lead with diagrams, mental geometry, or flowcharts before equations.",
		protocol:
			"Build a spatial/causal mental model first using clean diagrams (Mermaid flowchart/sequence, ASCII sketch, or visual/demo tool when available) before introducing formal symbols.",
	},
];

export const LESSON_SLASH_COMMANDS: readonly LessonSlashCommand[] = [
	{
		command: "/quiz",
		title: "Diagnostic Check",
		description: "Pose a calibrated question or quiz on this topic right now",
		directive:
			"Skip long preamble and immediately pose ONE sharp diagnostic quiz/check question covering the current topic (or specified focus) with clear options and explanation.",
	},
	{
		command: "/derive",
		title: "First-Principles Derivation",
		description: "Derive why this works from unconditional truths",
		skillId: "first-principles",
		directive:
			"Activate the First-Principles Derivation skill: ground in caveat-free foundations and walk step-by-step through how this result is discovered rather than memorized.",
	},
	{
		command: "/feynman",
		title: "Feynman Teach-Back",
		description: "Test plain-language understanding and catch hidden gaps",
		skillId: "feynman-teachback",
		directive:
			"Activate the Feynman Teach-Back skill: ask the learner to explain the core idea in their own plain words (recall/explain question) so any hand-waving is caught and repaired.",
	},
	{
		command: "/drill",
		title: "Cold Practice Sprint",
		description: "Give an unassisted transfer problem with zero hints",
		directive:
			"Immediately give a fresh, non-trivial cold transfer problem on the current concept without naming theorems or giving hints beforehand.",
	},
	{
		command: "/plan",
		title: "Build / Update Roadmap",
		description: "Create or update the step-by-step learning plan DAG",
		directive:
			"Create or update the structured dependency learning roadmap/plan DAG (via plan_init on desktop or <lh_plan> on mobile) tailored to the learner's current state.",
	},
	{
		command: "/examples",
		title: "Worked-Example Fade",
		description: "One annotated worked example + follow-up check",
		skillId: "worked-example-fade",
		directive:
			"Activate the Worked-Example Fade skill: demonstrate one fully annotated worked example highlighting why each move is chosen, then pose a follow-up check problem.",
	},
	{
		command: "/socratic",
		title: "Socratic Probe",
		description: "Strictly guided single-question discovery",
		skillId: "socratic-probe",
		directive:
			"Activate the Socratic Probe skill: ask ONE focused probing question to lead the learner to the next insight instead of explaining it upfront.",
	},
	{
		command: "/clinic",
		title: "Misconception Clinic",
		description: "Spot and repair common high-confidence traps",
		skillId: "misconception-clinic",
		directive:
			"Activate the Misconception Clinic skill: pose a prediction trap targeting the trickiest common misconception here before revealing the explanation.",
	},
	{
		command: "/visual",
		title: "Visual Walkthrough",
		description: "Diagram/flowchart mental model before formulas",
		skillId: "visual-walkthrough",
		directive:
			"Activate the Visual Walkthrough skill: draw a clear diagram/flowchart (Mermaid or visual tool) explaining the mechanism intuitively before writing equations.",
	},
];

export const LESSON_FOLLOWUP_SUGGESTIONS: readonly { label: string; command: `/${string}` }[] = [
	{ label: "Quiz me", command: "/quiz" },
	{ label: "Derive why", command: "/derive" },
	{ label: "Example", command: "/examples" },
	{ label: "Visual map", command: "/visual" },
	{ label: "Feynman check", command: "/feynman" },
];

/** Return matching instant `/` commands when the single-line draft starts with `/`. */
export function matchLessonSlashCommands(input: string): readonly LessonSlashCommand[] {
	const trimmed = input.trimStart();
	if (!trimmed.startsWith("/") || trimmed.includes("\n")) return [];
	const firstToken = trimmed.split(/\s+/)[0]?.toLowerCase() ?? "/";
	if (firstToken === "/") return LESSON_SLASH_COMMANDS;
	return LESSON_SLASH_COMMANDS.filter(
		(c) => c.command.startsWith(firstToken) || c.title.toLowerCase().includes(firstToken.slice(1)),
	);
}

/** Parse an outgoing message like `/derive Newton's second law` into its command definition + topic args. */
export function resolveLessonSlashCommand(text: string): {
	command: LessonSlashCommand;
	args: string;
	skill?: TeachingSkillDef;
} | null {
	const trimmed = text.trim();
	if (!trimmed.startsWith("/")) return null;
	const match = /^(\/[a-z-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
	if (!match) return null;
	const cmdName = match[1]!.toLowerCase();
	const cmd = LESSON_SLASH_COMMANDS.find((c) => c.command === cmdName);
	if (!cmd) return null;
	const skill = cmd.skillId ? TEACHING_SKILLS.find((s) => s.id === cmd.skillId) : undefined;
	return { command: cmd, args: (match[2] ?? "").trim(), skill };
}

/** Prompt appendix teaching the agent how to use its 6 built-in skills autonomously and via `/`. */
export function formatTeachingSkillsPromptBlock(): string {
	const skillLines = TEACHING_SKILLS.map(
		(s) => `- **${s.name}** (\`${s.command}\`): ${s.protocol}`,
	).join("\n");
	return [
		"## Built-in Teaching Skills (Internal Playbooks)",
		"Select and apply these pedagogical skills autonomously whenever the learner's state warrants them — or execute them immediately when invoked by `/` command:",
		skillLines,
		"- Also honor direct `/` lesson triggers cleanly: `/quiz` (immediate diagnostic check), `/drill` (unassisted cold transfer problem), and `/plan` (update roadmap DAG).",
	].join("\n");
}
