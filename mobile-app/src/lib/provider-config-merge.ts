import type { ProviderConfig } from "../types";

export const PROVIDER_KEY_FIELDS = [
	"geminiKey",
	"openaiKey",
	"anthropicKey",
	"customKey",
	"tavilyKey",
	"groqKey",
	"deepgramKey",
] as const satisfies readonly (keyof ProviderConfig)[];

/** Merge local and Convex Cloud provider configs without clobbering non-empty API keys. */
export function mergeProviderConfigs(
	local: ProviderConfig,
	remote: Partial<ProviderConfig> | null | undefined,
	baseDefaults: ProviderConfig = local,
): ProviderConfig {
	if (!remote) return { ...baseDefaults, ...local };
	const l = { ...baseDefaults, ...local };
	const r = { ...baseDefaults, ...remote };
	const lTs = l.updatedAt ? Date.parse(l.updatedAt) || 0 : 0;
	const rTs = r.updatedAt ? Date.parse(r.updatedAt) || 0 : 0;
	const localNewer = lTs > rTs;
	const primary = localNewer ? l : r;
	const secondary = localNewer ? r : l;

	const mergedAgent = primary.agent || secondary.agent || baseDefaults.agent
		? {
			...(baseDefaults.agent ?? {}),
			...(secondary.agent ?? {}),
			...(primary.agent ?? {}),
		}
		: undefined;

	const merged: ProviderConfig = {
		...secondary,
		...primary,
		...(mergedAgent ? { agent: mergedAgent as ProviderConfig["agent"] } : {}),
		cachedModels: {
			...(secondary.cachedModels ?? {}),
			...(primary.cachedModels ?? {}),
		},
		updatedAt:
			lTs === 0 && rTs === 0
				? new Date().toISOString()
				: localNewer
					? l.updatedAt
					: r.updatedAt,
	};

	for (const k of PROVIDER_KEY_FIELDS) {
		const pVal = (primary[k] ?? "").trim();
		const sVal = (secondary[k] ?? "").trim();
		merged[k] = pVal || sVal;
	}
	if (!merged.customBaseUrl?.trim() && secondary.customBaseUrl?.trim()) {
		merged.customBaseUrl = secondary.customBaseUrl.trim();
	}
	return merged;
}
