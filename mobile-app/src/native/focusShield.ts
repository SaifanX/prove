import type {
	AppUsageStat,
	FocusPermissionStatus,
	FocusShieldConfig,
	InstalledAppInfo,
	InterceptEventRecord,
} from "../types";

export const SHIELD_META_KEY = "focus_shield_config";
const SHIELD_LAST_INGEST_KEY = "focus_shield_last_ingest_ms";

export const PRESET_DISTRACTION_APPS: InstalledAppInfo[] = [
	{ packageName: "com.instagram.android", label: "Instagram" },
	{ packageName: "com.google.android.youtube", label: "YouTube" },
	{ packageName: "com.zhiliaoapp.musically", label: "TikTok" },
	{ packageName: "com.reddit.frontpage", label: "Reddit" },
	{ packageName: "com.twitter.android", label: "X (Twitter)" },
	{ packageName: "com.snapchat.android", label: "Snapchat" },
	{ packageName: "com.discord", label: "Discord" },
];

export const DEFAULT_SHIELD_CONFIG: FocusShieldConfig = {
	enabled: false,
	lockDuringTimer: true,
	blockShortsReels: true,
	blockUnmappedBrowsers: false,
	strictMode: false,
	frictionMode: "typing",
	unlockSentence: "I am choosing temporary distraction over my long term mastery",
	blockedPackages: [
		"com.instagram.android",
		"com.zhiliaoapp.musically",
	],
	blockedUrls: ["instagram.com/reels", "youtube.com/shorts", "tiktok.com", "reddit.com"],
	activeUntilMs: null,
};

interface NativeFocusShieldBridge {
	syncConfig(configJson: string): boolean;
	setFocusLock(activeUntilMs: number, strictMode: boolean): boolean;
	clearFocusLock(): boolean;
	getPermissionStatuses(): Omit<FocusPermissionStatus, "nativeAvailable">;
	openPermissionSettings(type: "accessibility" | "overlay" | "usageStats" | "battery" | "appInfo"): boolean;
	getInstalledApps(): Promise<string>;
	getAppUsageToday(): Promise<string>;
	getInterceptEvents(sinceMs: number): string;
	clearInterceptEvents(): boolean;
}

function getNativeModule(): NativeFocusShieldBridge | null {
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const core = require("expo-modules-core") as {
			requireOptionalNativeModule?: <T>(name: string) => T | null;
		};
		return core?.requireOptionalNativeModule?.<NativeFocusShieldBridge>("FocusShield") ?? null;
	} catch {
		return null;
	}
}

export function isNativeFocusShieldAvailable(): boolean {
	return getNativeModule() !== null;
}

export function normalizeUrlRule(raw: string): string {
	return raw
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, "")
		.replace(/^www\./, "")
		.replace(/\/+$/, "");
}

export function serializeShieldConfig(cfg: FocusShieldConfig): string {
	return JSON.stringify({
		...cfg,
		blockedUrls: cfg.blockedUrls.map(normalizeUrlRule).filter(Boolean),
		activeUntilMs: cfg.activeUntilMs ?? 0,
	});
}

export function isShieldCurrentlyLocked(cfg: FocusShieldConfig, nowMs = Date.now()): boolean {
	return cfg.enabled || (typeof cfg.activeUntilMs === "number" && cfg.activeUntilMs > nowMs);
}

export async function loadFocusShieldConfig(): Promise<FocusShieldConfig> {
	try {
		const { getMeta } = await import("../db/store");
		const raw = await getMeta(SHIELD_META_KEY);
		if (!raw) return DEFAULT_SHIELD_CONFIG;
		const parsed = JSON.parse(raw) as Partial<FocusShieldConfig>;
		return {
			...DEFAULT_SHIELD_CONFIG,
			...parsed,
			blockedPackages: Array.isArray(parsed.blockedPackages) ? parsed.blockedPackages : DEFAULT_SHIELD_CONFIG.blockedPackages,
			blockedUrls: Array.isArray(parsed.blockedUrls) ? parsed.blockedUrls : DEFAULT_SHIELD_CONFIG.blockedUrls,
			activeUntilMs: typeof parsed.activeUntilMs === "number" ? parsed.activeUntilMs : null,
		};
	} catch {
		return DEFAULT_SHIELD_CONFIG;
	}
}

export async function saveFocusShieldConfig(cfg: FocusShieldConfig): Promise<FocusShieldConfig> {
	const cleaned: FocusShieldConfig = {
		...cfg,
		blockedPackages: Array.from(new Set(cfg.blockedPackages.map((p) => p.trim()).filter(Boolean))),
		blockedUrls: Array.from(new Set(cfg.blockedUrls.map(normalizeUrlRule).filter(Boolean))),
	};
	const { setMeta } = await import("../db/store");
	await setMeta(SHIELD_META_KEY, JSON.stringify(cleaned));
	const mod = getNativeModule();
	if (mod) {
		try {
			mod.syncConfig(serializeShieldConfig(cleaned));
		} catch { /* ignore */ }
	}
	return cleaned;
}

export async function engageFocusLock(durationMinutes: number, strictOverride?: boolean): Promise<FocusShieldConfig> {
	const cur = await loadFocusShieldConfig();
	const activeUntilMs = Date.now() + Math.max(1, Math.round(durationMinutes)) * 60_000;
	const strict = strictOverride !== undefined ? strictOverride : cur.strictMode;
	const next: FocusShieldConfig = { ...cur, enabled: true, strictMode: strict, activeUntilMs };
	await saveFocusShieldConfig(next);
	const mod = getNativeModule();
	if (mod) {
		try {
			mod.setFocusLock(activeUntilMs, strict);
		} catch { /* ignore */ }
	}
	return next;
}

export async function releaseFocusLock(): Promise<FocusShieldConfig> {
	const cur = await loadFocusShieldConfig();
	const next: FocusShieldConfig = { ...cur, enabled: false, activeUntilMs: null };
	await saveFocusShieldConfig(next);
	const mod = getNativeModule();
	if (mod) {
		try {
			mod.clearFocusLock();
		} catch { /* ignore */ }
	}
	return next;
}

export function getFocusPermissionStatus(): FocusPermissionStatus {
	const mod = getNativeModule();
	if (!mod) {
		return {
			nativeAvailable: false,
			accessibility: false,
			overlay: false,
			usageStats: false,
			batteryUnrestricted: false,
		};
	}
	try {
		const res = mod.getPermissionStatuses();
		return { nativeAvailable: true, ...res };
	} catch {
		return {
			nativeAvailable: true,
			accessibility: false,
			overlay: false,
			usageStats: false,
			batteryUnrestricted: false,
		};
	}
}

export function openShieldPermission(
	type: "accessibility" | "overlay" | "usageStats" | "battery" | "appInfo",
): boolean {
	const mod = getNativeModule();
	if (!mod) return false;
	try {
		return mod.openPermissionSettings(type);
	} catch {
		return false;
	}
}

export async function getInstalledUserApps(): Promise<InstalledAppInfo[]> {
	const mod = getNativeModule();
	if (!mod) return PRESET_DISTRACTION_APPS;
	try {
		const raw = await mod.getInstalledApps();
		const parsed = JSON.parse(raw) as InstalledAppInfo[];
		return Array.isArray(parsed) && parsed.length > 0 ? parsed : PRESET_DISTRACTION_APPS;
	} catch {
		return PRESET_DISTRACTION_APPS;
	}
}

export async function getTodayAppUsageStats(): Promise<AppUsageStat[]> {
	const mod = getNativeModule();
	if (!mod) return [];
	try {
		const raw = await mod.getAppUsageToday();
		const parsed = JSON.parse(raw) as AppUsageStat[];
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

/** Pulls newly logged native Accessibility intercepts into SQLite `study_events`. */
export async function syncNativeInterceptsToSqlite(): Promise<InterceptEventRecord[]> {
	const mod = getNativeModule();
	if (!mod) return [];
	try {
		const { getMeta, setMeta, logStudyEvent } = await import("../db/store");
		const lastRaw = await getMeta(SHIELD_LAST_INGEST_KEY);
		const sinceMs = lastRaw ? Number(lastRaw) || 0 : 0;
		const raw = mod.getInterceptEvents(sinceMs + 1);
		const events = JSON.parse(raw) as InterceptEventRecord[];
		if (!Array.isArray(events) || events.length === 0) return [];
		let maxTs = sinceMs;
		for (const ev of events) {
			if (ev.occurredAt > maxTs) maxTs = ev.occurredAt;
			await logStudyEvent("intercept", 0, {
				packageName: ev.packageName,
				label: ev.label,
				reason: ev.reason,
			});
		}
		await setMeta(SHIELD_LAST_INGEST_KEY, String(maxTs));
		return events;
	} catch {
		return [];
	}
}
