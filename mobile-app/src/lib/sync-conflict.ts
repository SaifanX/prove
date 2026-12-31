/**
 * Shared 3-way field-level merge & conflict detection for local-first sync.
 * Pure TypeScript with zero IO so both mobile runtime and automated tests run it directly.
 */

export interface MergeResult<T> {
	kind: "clean" | "conflict";
	merged: T;
	conflictFields: string[];
	baseUsed: T;
}

/**
 * Compares `base` (last acknowledged cloud snapshot) against `local` and `remote`:
 * - Non-overlapping field edits auto-merge cleanly!
 * - Same-field divergent edits preserve `local` while emitting `conflict` with `conflictFields`.
 */
export function threeWayMergeFields<T extends Record<string, unknown>>(
	base: T | null | undefined,
	local: T,
	remote: T,
	fields: readonly (keyof T & string)[],
	fallbackNewerRemote: boolean,
): MergeResult<T> {
	if (!base) {
		// No prior synced baseline: check if fields differ significantly
		const diffFields = fields.filter((f) => local[f] !== remote[f]);
		if (diffFields.length === 0) {
			return { kind: "clean", merged: { ...local }, conflictFields: [], baseUsed: { ...remote } };
		}
		// Never silently discard local changes when remote is strictly newer timestamp/version vs identical edit:
		// If remote is newer and local hasn't diverged cleanly, take remote ONLY when fallbackNewerRemote is true;
		// otherwise flag conflict when text differs without baseline.
		if (fallbackNewerRemote) {
			return { kind: "clean", merged: { ...remote }, conflictFields: [], baseUsed: { ...remote } };
		}
		return { kind: "conflict", merged: { ...local }, conflictFields: diffFields, baseUsed: { ...remote } };
	}

	const merged: Record<string, unknown> = { ...local };
	const conflictFields: string[] = [];

	for (const f of fields) {
		const bVal = base[f];
		const lVal = local[f];
		const rVal = remote[f];
		const localChanged = lVal !== bVal;
		const remoteChanged = rVal !== bVal;

		if (!localChanged && remoteChanged) {
			merged[f] = rVal;
		} else if (localChanged && !remoteChanged) {
			merged[f] = lVal;
		} else if (localChanged && remoteChanged && lVal !== rVal) {
			conflictFields.push(f);
			// Never silently overwrite local user edit; keep local until user picks resolution
			merged[f] = lVal;
		}
	}

	return {
		kind: conflictFields.length > 0 ? "conflict" : "clean",
		merged: merged as T,
		conflictFields,
		baseUsed: { ...remote },
	};
}

/** Merge two timestamps cleanly: flashcard review fields can auto-advance while text edits preserve independently. */
export function mergeFlashcardThreeWay<
	T extends {
		deck: string;
		front: string;
		back: string;
		dueAt: string;
		intervalDays: number;
		ease: number;
		reps: number;
		lapses: number;
		updatedAt: string;
		deleted?: boolean;
		version?: number;
	},
>(
	base: T | null | undefined,
	local: T,
	remote: T,
): MergeResult<T> {
	const textMerge = threeWayMergeFields(
		base,
		local,
		remote,
		["deck", "front", "back", "deleted"],
		Date.parse(remote.updatedAt) > Date.parse(local.updatedAt),
	);

	// Schedule fields (reps/dueAt/ease/intervalDays): take whichever side has more review progress (higher reps, then newer updatedAt)
	const takeRemoteSchedule =
		remote.reps > local.reps ||
		(remote.reps === local.reps && Date.parse(remote.updatedAt) > Date.parse(local.updatedAt));

	const merged: T = {
		...textMerge.merged,
		dueAt: takeRemoteSchedule ? remote.dueAt : local.dueAt,
		intervalDays: takeRemoteSchedule ? remote.intervalDays : local.intervalDays,
		ease: takeRemoteSchedule ? remote.ease : local.ease,
		reps: Math.max(local.reps, remote.reps),
		lapses: Math.max(local.lapses, remote.lapses),
		updatedAt:
			Date.parse(remote.updatedAt) > Date.parse(local.updatedAt) ? remote.updatedAt : local.updatedAt,
		version: Math.max(local.version ?? 1, remote.version ?? 1),
	};

	return {
		kind: textMerge.kind,
		merged,
		conflictFields: textMerge.conflictFields,
		baseUsed: textMerge.baseUsed,
	};
}
