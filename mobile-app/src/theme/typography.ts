import { Platform, type TextStyle } from "react-native";

/**
 * LearnHarness type hierarchy on mobile (mirrors desktop CMU Serif / Source Sans 3 / JetBrains Mono):
 * - display: editorial serif for screen titles, lesson headlines, and poster statements
 * - prose: crisp sans for tutor replies, questions, and readable body copy
 * - mono: monospace tabular-nums for metadata, timers, streaks, code, and chrome
 */
export const FONT = {
	display: Platform.select({ ios: "Georgia", android: "serif", default: "serif" }),
	prose: Platform.select({ ios: "System", android: "sans-serif", default: "sans-serif" }),
	mono: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
} as const;

export const TYPE: Record<string, TextStyle> = {
	hero: { fontFamily: FONT.display, fontSize: 32, lineHeight: 38, letterSpacing: -0.5 },
	title: { fontFamily: FONT.display, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
	heading: { fontFamily: FONT.prose, fontSize: 16, fontWeight: "600", lineHeight: 22 },
	prose: { fontFamily: FONT.prose, fontSize: 15, lineHeight: 23 },
	monoLabel: { fontFamily: FONT.mono, fontSize: 10, fontWeight: "600", letterSpacing: 1.1 },
	monoMeta: { fontFamily: FONT.mono, fontSize: 11, fontVariant: ["tabular-nums"] },
	monoTimer: { fontFamily: FONT.mono, fontSize: 64, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -2 },
};
