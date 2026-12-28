import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { getMeta, setMeta } from "../db/store";

export interface ThemePalette {
	id: string;
	name: string;
	mode: "dark" | "light";
	background: string;
	surface: string;
	border: string;
	hairline: string;
	text: string;
	textMuted: string;
	accent: string;
	bold: string;
	italic: string;
	code: string;
	error: string;
	success: string;
	warning: string;
	/** Primary button bg/fg (crisp monochrome inversion for Default). */
	primaryBg: string;
	primaryFg: string;
	/** Subtle hover/pressed surface. */
	surfaceAlt: string;
}

function makePalette(
	id: string,
	name: string,
	mode: "dark" | "light",
	c: {
		background: string; surface: string; border: string; text: string; textMuted: string;
		accent: string; bold: string; italic: string; code: string; error: string; success: string; warning: string;
	},
): ThemePalette {
	const isDefault = id === "default";
	return {
		id,
		name,
		mode,
		...c,
		hairline: mode === "dark" ? `${c.border}66` : `${c.border}99`,
		surfaceAlt: mode === "dark" ? `${c.text}10` : `${c.text}0d`,
		primaryBg: isDefault ? c.text : c.accent,
		primaryFg: isDefault ? c.background : mode === "dark" ? c.background : "#ffffff",
	};
}

export const BUILTIN_THEMES: readonly ThemePalette[] = [
	makePalette("default", "Default", "dark", {
		background: "#141414", surface: "#1c1c1c", border: "#434343", text: "#e6e6e6", textMuted: "#8d8d8d",
		accent: "#8d8d8d", bold: "#e6e6e6", italic: "#e6e6e6", code: "#e6e6e6",
		error: "#ef4444", success: "#22c55e", warning: "#f59e0b",
	}),
	makePalette("catppuccin-latte", "Catppuccin Latte", "light", {
		background: "#eff1f5", surface: "#e6e9ef", border: "#ccd0da", text: "#4c4f69", textMuted: "#6c6f85",
		accent: "#8839ef", bold: "#7287fd", italic: "#ea76cb", code: "#fe640b",
		error: "#d20f39", success: "#40a02b", warning: "#df8e1d",
	}),
	makePalette("catppuccin-frappe", "Catppuccin Frappé", "dark", {
		background: "#303446", surface: "#414559", border: "#51576d", text: "#c6d0f5", textMuted: "#a5adce",
		accent: "#ca9ee6", bold: "#eebebe", italic: "#f4b8e4", code: "#ef9f76",
		error: "#e78284", success: "#a6d189", warning: "#e5c890",
	}),
	makePalette("catppuccin-macchiato", "Catppuccin Macchiato", "dark", {
		background: "#24273a", surface: "#363a4f", border: "#494d64", text: "#cad3f5", textMuted: "#a5adcb",
		accent: "#c6a0f6", bold: "#b7bdf8", italic: "#f5bde6", code: "#f5a97f",
		error: "#ed8796", success: "#a6da95", warning: "#eed49f",
	}),
	makePalette("catppuccin-mocha", "Catppuccin Mocha", "dark", {
		background: "#1e1e2e", surface: "#313244", border: "#45475a", text: "#cdd6f4", textMuted: "#a6adc8",
		accent: "#cba6f7", bold: "#b4befe", italic: "#f5c2e7", code: "#fab387",
		error: "#f38ba8", success: "#a6e3a1", warning: "#f9e2af",
	}),
	makePalette("rose-pine", "Rosé Pine", "dark", {
		background: "#191724", surface: "#1f1d2e", border: "#403d52", text: "#e0def4", textMuted: "#908caa",
		accent: "#c4a7e7", bold: "#c4a7e7", italic: "#ebbcba", code: "#f6c177",
		error: "#eb6f92", success: "#9ccfd8", warning: "#f6c177",
	}),
	makePalette("rose-pine-dawn", "Rosé Pine Dawn", "light", {
		background: "#faf4ed", surface: "#fffaf3", border: "#dfdad9", text: "#575279", textMuted: "#797593",
		accent: "#907aa9", bold: "#907aa9", italic: "#d7827e", code: "#ea9d34",
		error: "#b4637a", success: "#56949f", warning: "#ea9d34",
	}),
	makePalette("gruvbox-dark", "Gruvbox Dark", "dark", {
		background: "#282828", surface: "#32302f", border: "#504945", text: "#ebdbb2", textMuted: "#a89984",
		accent: "#fe8019", bold: "#83a598", italic: "#d3869b", code: "#8ec07c",
		error: "#fb4934", success: "#b8bb26", warning: "#fabd2f",
	}),
	makePalette("ivory", "Ivory", "light", {
		background: "#faf9f5", surface: "#f0eee6", border: "#e0ddd2", text: "#3d3d3a", textMuted: "#83827d",
		accent: "#d97757", bold: "#3266c9", italic: "#3f8f6b", code: "#c4613f",
		error: "#c43d3d", success: "#3f8f6b", warning: "#b8822a",
	}),
	makePalette("pastel", "Pastel", "light", {
		background: "#f2f0e8", surface: "#e8e6dc", border: "#d6d3c6", text: "#4a4842", textMuted: "#8f8b80",
		accent: "#4f8a46", bold: "#4f8a46", italic: "#8a5cb5", code: "#b8623b",
		error: "#c0533f", success: "#4f8a46", warning: "#b8862c",
	}),
	makePalette("nvchad-onedark", "NvChad Onedark", "dark", {
		background: "#1e222a", surface: "#282c34", border: "#42464e", text: "#abb2bf", textMuted: "#565c64",
		accent: "#61afef", bold: "#c882e7", italic: "#a3b8ef", code: "#e7c787",
		error: "#e06c75", success: "#98c379", warning: "#e7c787",
	}),
];

const THEME_META_KEY = "theme_id";

interface ThemeContextValue {
	theme: ThemePalette;
	setThemeId: (id: string) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
	theme: BUILTIN_THEMES[0]!,
	setThemeId: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const [themeId, setThemeIdState] = useState("default");

	useEffect(() => {
		void getMeta(THEME_META_KEY).then((saved) => {
			if (saved && BUILTIN_THEMES.some((t) => t.id === saved)) {
				setThemeIdState(saved);
			}
		});
	}, []);

	const setThemeId = (id: string) => {
		if (!BUILTIN_THEMES.some((t) => t.id === id)) return;
		setThemeIdState(id);
		void setMeta(THEME_META_KEY, id);
	};

	const value = useMemo(
		() => ({
			theme: BUILTIN_THEMES.find((t) => t.id === themeId) ?? BUILTIN_THEMES[0]!,
			setThemeId,
		}),
		[themeId],
	);

	return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
	return useContext(ThemeContext);
}
