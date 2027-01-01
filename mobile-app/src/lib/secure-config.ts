import * as SecureStore from "expo-secure-store";
import type { DesktopSyncConfig, ProviderConfig } from "../types";

const PROVIDER_KEY = "lh_provider_config_v1";
const SYNC_KEY = "lh_desktop_sync_v1";

export const DEFAULT_AGENT_CONFIG = {
	style: "balanced" as const,
	customPrompt: "",
	maxContextTurns: 16,
	autoExtractNodes: true,
	strongModel: "",
	strongThinking: "medium" as const,
	cheapModel: "",
	cheapThinking: "low" as const,
	visionModel: "",
	visionThinking: "low" as const,
	concurrentWorkers: 8,
	graphTools: true,
	sessionTools: true,
	toolResearch: true,
	toolDemo: true,
	toolVisual: true,
	toolPdf: true,
	graphShowLabels: true,
};

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
	activeProvider: "gemini",
	geminiKey: "",
	geminiModel: "gemini-2.5-flash",
	openaiKey: "",
	openaiModel: "gpt-4o-mini",
	anthropicKey: "",
	anthropicModel: "claude-sonnet-4-20250514",
	customBaseUrl: "",
	customKey: "",
	customModel: "",
	tavilyKey: "",
	sttProvider: "groq",
	groqKey: "",
	deepgramKey: "",
	agent: DEFAULT_AGENT_CONFIG,
};

export const DEFAULT_SYNC_CONFIG: DesktopSyncConfig = {
	serverUrl: "http://192.168.0.100:3456",
	deviceToken: null,
	deviceName: null,
	lastSyncedAt: null,
};

export async function loadProviderConfig(): Promise<ProviderConfig> {
	try {
		const raw = await SecureStore.getItemAsync(PROVIDER_KEY);
		if (!raw) return DEFAULT_PROVIDER_CONFIG;
		return { ...DEFAULT_PROVIDER_CONFIG, ...(JSON.parse(raw) as Partial<ProviderConfig>) };
	} catch {
		return DEFAULT_PROVIDER_CONFIG;
	}
}

export async function saveProviderConfig(config: ProviderConfig): Promise<void> {
	const withStamp: ProviderConfig = {
		...config,
		updatedAt: new Date().toISOString(),
	};
	await SecureStore.setItemAsync(PROVIDER_KEY, JSON.stringify(withStamp));
}

export async function clearLocalProviderConfig(): Promise<void> {
	await SecureStore.deleteItemAsync(PROVIDER_KEY).catch(() => {});
}

export async function loadSyncConfig(): Promise<DesktopSyncConfig> {
	try {
		const raw = await SecureStore.getItemAsync(SYNC_KEY);
		if (!raw) return DEFAULT_SYNC_CONFIG;
		return { ...DEFAULT_SYNC_CONFIG, ...(JSON.parse(raw) as Partial<DesktopSyncConfig>) };
	} catch {
		return DEFAULT_SYNC_CONFIG;
	}
}

export async function saveSyncConfig(config: DesktopSyncConfig): Promise<void> {
	await SecureStore.setItemAsync(SYNC_KEY, JSON.stringify(config));
}
