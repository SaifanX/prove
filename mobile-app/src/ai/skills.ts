export interface MobileTeachingSkill {
	id: string;
	name: string;
	command: `/${string}`;
	summary: string;
	protocol: string;
}

export interface MobileSlashCommand {
	command: `/${string}`;
	title: string;
	description: string;
	skillId?: string;
	directive: string;
}

export const MOBILE_TEACHING_SKILLS: readonly MobileTeachingSkill[] = [
	{
		id: "first-principles",
		name: "First-Principles Derivation",
		command: "/derive",
		summary: "Derive from caveat-free unconditional truths step by step.",
		protocol:
			"Start from 1-2 caveat-free unconditional truths the learner accepts. Motivate every step ('How could I have discovered this myself?'), verify each hinge step, and avoid decreeing unmotivated formulas.",
	},
	{
		id: "socratic-probe",
		name: "Socratic Probe",
		command: "/socratic",
		summary: "Guide via one sharp probing question at a time.",
		protocol:
			"Withhold the full explanation. Ask ONE crisp guiding question (inside a <problem> block) so the learner reasons out the next link themselves.",
	},
	{
		id: "feynman-teachback",
		name: "Feynman Teach-Back",
		command: "/feynman",
		summary: "Challenge the learner to explain simply; catch vague jargon.",
		protocol:
			"Pose an open <problem>{\"type\":\"explain\",...}</problem> asking the learner to explain the core mechanism in plain English with zero jargon, then diagnose and repair any fuzzy spots.",
	},
	{
		id: "worked-example-fade",
		name: "Worked-Example Fade",
		command: "/examples",
		summary: "Show 1 annotated example -> 1 faded/check problem.",
		protocol:
			"Show ONE concise worked example explaining WHY each step is taken, then immediately end with ONE similar check <problem> for the learner to solve cold.",
	},
	{
		id: "misconception-clinic",
		name: "Misconception Clinic",
		command: "/clinic",
		summary: "Prediction trap targeting common high-confidence misconceptions.",
		protocol:
			"Pose ONE prediction <problem> targeting the sneakiest misconception on this concept before explaining why naive intuition fails.",
	},
	{
		id: "visual-walkthrough",
		name: "Visual Walkthrough",
		command: "/visual",
		summary: "Lead with a Mermaid diagram / mental model before math.",
		protocol:
			"Render a clean ```mermaid flowchart or sequenceDiagram mental model first so the structure is visual before introducing formal equations.",
	},
];

export const MOBILE_SLASH_COMMANDS: readonly MobileSlashCommand[] = [
	{
		command: "/quiz",
		title: "Diagnostic Check",
		description: "Pose an instant check/quiz problem",
		directive:
			"Skip long preamble and immediately pose ONE calibrated <problem> question testing understanding of the current concept (or specified focus).",
	},
	{
		command: "/derive",
		title: "First-Principles Derivation",
		description: "Derive why this works from scratch",
		skillId: "first-principles",
		directive:
			"Use the First-Principles Derivation skill to derive the active or named concept step-by-step from unconditional truths.",
	},
	{
		command: "/feynman",
		title: "Feynman Teach-Back",
		description: "Explain it simply to reveal gaps",
		skillId: "feynman-teachback",
		directive:
			"Use the Feynman Teach-Back skill: ask the learner to explain the concept simply inside an explain <problem> card.",
	},
	{
		command: "/drill",
		title: "Cold Practice Sprint",
		description: "Unassisted exam-style problem, no hints",
		directive:
			"Immediately pose ONE challenging cold transfer problem inside a <problem> block with zero theorem spoilers or hints.",
	},
	{
		command: "/plan",
		title: "Build / Update Roadmap",
		description: "Generate or revise the learning plan DAG",
		directive:
			"Build or update the step-by-step learning plan DAG inside ONE <lh_plan>{...}</lh_plan> block tailored to the learner's goal and current progress.",
	},
	{
		command: "/examples",
		title: "Worked-Example Fade",
		description: "One worked example + follow-up problem",
		skillId: "worked-example-fade",
		directive:
			"Use the Worked-Example Fade skill: walk through one annotated worked example and end with one check <problem>.",
	},
	{
		command: "/socratic",
		title: "Socratic Probe",
		description: "One guided question at a time",
		skillId: "socratic-probe",
		directive:
			"Use the Socratic Probe skill: ask ONE focused guiding question via <problem> without giving the answer away.",
	},
	{
		command: "/clinic",
		title: "Misconception Clinic",
		description: "Prediction trap to fix wrong intuition",
		skillId: "misconception-clinic",
		directive:
			"Use the Misconception Clinic skill: pose a prediction trap <problem> targeting the likeliest misconception here.",
	},
	{
		command: "/visual",
		title: "Visual Walkthrough",
		description: "Mermaid diagram mental model first",
		skillId: "visual-walkthrough",
		directive:
			"Use the Visual Walkthrough skill: open with a clear ```mermaid diagram showing how parts interact before equations.",
	},
];

export const MOBILE_FOLLOWUP_SUGGESTIONS: readonly { label: string; command: `/${string}` }[] = [
	{ label: "Quiz me", command: "/quiz" },
	{ label: "Derive why", command: "/derive" },
	{ label: "Example", command: "/examples" },
	{ label: "Visual diagram", command: "/visual" },
	{ label: "Feynman check", command: "/feynman" },
];

export function matchMobileSlashCommands(input: string): readonly MobileSlashCommand[] {
	const trimmed = input.trimStart();
	if (!trimmed.startsWith("/") || trimmed.includes("\n")) return [];
	const firstToken = trimmed.split(/\s+/)[0]?.toLowerCase() ?? "/";
	if (firstToken === "/") return MOBILE_SLASH_COMMANDS;
	return MOBILE_SLASH_COMMANDS.filter(
		(c) => c.command.startsWith(firstToken) || c.title.toLowerCase().includes(firstToken.slice(1)),
	);
}

export function resolveMobileSlashDirective(userText: string): {
	command: MobileSlashCommand;
	skill?: MobileTeachingSkill;
	args: string;
	contextBlock: string;
} | null {
	const trimmed = userText.trim();
	if (!trimmed.startsWith("/")) return null;
	const match = /^(\/[a-z-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
	if (!match) return null;
	const cmdName = match[1]!.toLowerCase();
	const cmd = MOBILE_SLASH_COMMANDS.find((c) => c.command === cmdName);
	if (!cmd) return null;
	const skill = cmd.skillId ? MOBILE_TEACHING_SKILLS.find((s) => s.id === cmd.skillId) : undefined;
	const args = (match[2] ?? "").trim();
	const lines = [
		`[Active Slash Trigger: ${cmd.command} — ${cmd.title}]`,
		cmd.directive,
		...(skill ? [`Skill protocol: ${skill.protocol}`] : []),
		...(args ? [`Learner specified focus: ${args}`] : []),
	];
	return { command: cmd, skill, args, contextBlock: lines.join("\n") };
}

export function formatMobileTeachingSkillsPrompt(): string {
	return [
		"## Built-in Teaching Skills",
		"Choose and apply these skills autonomously whenever helpful, or execute them on the spot on `/` triggers:",
		...MOBILE_TEACHING_SKILLS.map((s) => `- **${s.name}** (\`${s.command}\`): ${s.protocol}`),
	].join("\n");
}
