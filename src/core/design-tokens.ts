/**
 * Shared cross-platform design tokens for Prove (Desktop Web + Android Mobile).
 * Kept dependency-free so both Next.js/Tailwind v4 (`app/globals.css`) and
 * Expo React Native (`mobile-app/src/theme/tokens.ts`) consume identical scales.
 */

export const PROVE_SPACING = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 24,
	"2xl": 32,
} as const;

export const PROVE_RADII = {
	sm: 6,
	md: 10,
	lg: 14,
	xl: 18,
	pill: 9999,
} as const;

export const PROVE_TYPE_SCALE = {
	micro: 10,
	xs: 11,
	sm: 13,
	base: 15,
	lg: 17,
	xl: 20,
	hero: 28,
} as const;

export const PROVE_MOTION_MS = {
	instant: 0,
	fast: 140,
	normal: 200,
	drawer: 190,
} as const;

export const PROVE_SEMANTIC_PALETTES = {
	dark: {
		background: "#141414",
		surface: "#1c1c1c",
		surfaceAlt: "#222222",
		border: "#434343",
		hairline: "#2b2b2b",
		text: "#e6e6e6",
		textMuted: "#8d8d8d",
		accent: "#8d8d8d",
		primaryBg: "#e6e6e6",
		primaryFg: "#141414",
		success: "#22c55e",
		warning: "#f59e0b",
		error: "#ef4444",
	},
	light: {
		background: "#fafafa",
		surface: "#ffffff",
		surfaceAlt: "#f2f2f2",
		border: "#dcdcdc",
		hairline: "#e8e8e8",
		text: "#18181b",
		textMuted: "#686870",
		accent: "#27272a",
		primaryBg: "#18181b",
		primaryFg: "#fafafa",
		success: "#16a34a",
		warning: "#d97706",
		error: "#dc2626",
	},
} as const;
