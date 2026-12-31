import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";
import type { SyncNote, SyncOnboardingState, SyncTopic } from "../core/sync.ts";
import { writeFileAtomicSync } from "../store/atomic-write.ts";

const TOPICS_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "topics.json");
const NOTES_DIR = () => path.join(/* turbopackIgnore: true */ PATHS.data, "notes");
const ONBOARDING_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "onboarding.json");
const KNOWLEDGE_TOMBSTONES_FILE = () => path.join(/* turbopackIgnore: true */ PATHS.data, "knowledge-tombstones.json");

interface KnowledgeTombstones {
	topics: string[];
	notes: string[];
}

function readKnowledgeTombstones(): KnowledgeTombstones {
	try {
		const raw = JSON.parse(fs.readFileSync(KNOWLEDGE_TOMBSTONES_FILE(), "utf8")) as Partial<KnowledgeTombstones>;
		return {
			topics: Array.isArray(raw.topics) ? raw.topics.filter((x): x is string => typeof x === "string") : [],
			notes: Array.isArray(raw.notes) ? raw.notes.filter((x): x is string => typeof x === "string") : [],
		};
	} catch {
		return { topics: [], notes: [] };
	}
}

function writeKnowledgeTombstones(t: KnowledgeTombstones): void {
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(KNOWLEDGE_TOMBSTONES_FILE(), JSON.stringify(t, null, 2) + "\n");
}

export function listDesktopTopics(): SyncTopic[] {
	try {
		const raw = JSON.parse(fs.readFileSync(TOPICS_FILE(), "utf8")) as unknown;
		if (!Array.isArray(raw)) return [];
		return (raw as SyncTopic[]).filter((t) => !t.deleted);
	} catch {
		return [];
	}
}

export function upsertDesktopTopic(input: { id?: string; name: string; description?: string; color?: string }): SyncTopic {
	fs.mkdirSync(PATHS.data, { recursive: true });
	const all = listDesktopTopics();
	const now = new Date().toISOString();
	const id = input.id?.trim() || `topic_${randomUUID().slice(0, 8)}`;
	const idx = all.findIndex((t) => t.id === id);
	const next: SyncTopic = {
		id,
		name: input.name.trim(),
		...(input.description?.trim() ? { description: input.description.trim() } : {}),
		...(input.color?.trim() ? { color: input.color.trim() } : {}),
		createdAt: idx >= 0 ? all[idx]!.createdAt : now,
		updatedAt: now,
		version: idx >= 0 ? (all[idx]!.version ?? 1) + 1 : 1,
		deleted: false,
	};
	if (idx >= 0) all[idx] = next;
	else all.push(next);
	writeFileAtomicSync(TOPICS_FILE(), JSON.stringify(all, null, 2) + "\n");
	return next;
}

export function deleteDesktopTopic(id: string): void {
	const all = listDesktopTopics().filter((t) => t.id !== id);
	fs.mkdirSync(PATHS.data, { recursive: true });
	writeFileAtomicSync(TOPICS_FILE(), JSON.stringify(all, null, 2) + "\n");
	const tombs = readKnowledgeTombstones();
	tombs.topics = [...new Set([...tombs.topics, id])].slice(-500);
	writeKnowledgeTombstones(tombs);
}

export function listDesktopNotes(): SyncNote[] {
	const dir = NOTES_DIR();
	if (!fs.existsSync(dir)) return [];
	const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
	const out: SyncNote[] = [];
	for (const f of files) {
		try {
			const note = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as SyncNote;
			if (!note.deleted) out.push(note);
		} catch {
			// skip corrupt file
		}
	}
	return out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function getDesktopNote(id: string): SyncNote | null {
	const file = path.join(NOTES_DIR(), `${id}.json`);
	if (!fs.existsSync(file)) return null;
	try {
		const note = JSON.parse(fs.readFileSync(file, "utf8")) as SyncNote;
		return note.deleted ? null : note;
	} catch {
		return null;
	}
}

export function upsertDesktopNote(input: {
	id?: string;
	topicId?: string;
	title: string;
	content: string;
	linkedNodeIds?: string[];
	linkedChatIds?: string[];
}): SyncNote {
	fs.mkdirSync(NOTES_DIR(), { recursive: true });
	const now = new Date().toISOString();
	const id = input.id?.trim() || `note_${randomUUID().slice(0, 8)}`;
	const existing = getDesktopNote(id);
	const next: SyncNote = {
		id,
		...(input.topicId?.trim() ? { topicId: input.topicId.trim() } : {}),
		title: input.title.trim() || "Untitled Note",
		content: input.content,
		...(input.linkedNodeIds?.length ? { linkedNodeIds: [...new Set(input.linkedNodeIds)] } : {}),
		...(input.linkedChatIds?.length ? { linkedChatIds: [...new Set(input.linkedChatIds)] } : {}),
		createdAt: existing?.createdAt ?? now,
		updatedAt: now,
		version: existing ? (existing.version ?? 1) + 1 : 1,
		deleted: false,
	};
	writeFileAtomicSync(path.join(NOTES_DIR(), `${id}.json`), JSON.stringify(next, null, 2) + "\n");
	return next;
}

export function deleteDesktopNote(id: string): void {
	const file = path.join(NOTES_DIR(), `${id}.json`);
	if (fs.existsSync(file)) {
		fs.unlinkSync(file);
	}
	const tombs = readKnowledgeTombstones();
	tombs.notes = [...new Set([...tombs.notes, id])].slice(-500);
	writeKnowledgeTombstones(tombs);
}

export function readDesktopOnboarding(): SyncOnboardingState {
	try {
		const raw = JSON.parse(fs.readFileSync(ONBOARDING_FILE(), "utf8")) as Partial<SyncOnboardingState>;
		return {
			completed: Boolean(raw.completed),
			currentStep: typeof raw.currentStep === "number" ? raw.currentStep : 0,
			goals: Array.isArray(raw.goals) ? raw.goals.filter((g): g is string => typeof g === "string") : [],
			...(typeof raw.firstTopicId === "string" ? { firstTopicId: raw.firstTopicId } : {}),
			updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date(0).toISOString(),
		};
	} catch {
		return {
			completed: false,
			currentStep: 0,
			goals: [],
			updatedAt: new Date(0).toISOString(),
		};
	}
}

export function writeDesktopOnboarding(patch: Partial<SyncOnboardingState>): SyncOnboardingState {
	fs.mkdirSync(PATHS.data, { recursive: true });
	const cur = readDesktopOnboarding();
	const next: SyncOnboardingState = {
		completed: patch.completed !== undefined ? patch.completed : cur.completed,
		currentStep: patch.currentStep !== undefined ? patch.currentStep : cur.currentStep,
		goals: patch.goals !== undefined ? patch.goals : cur.goals,
		firstTopicId: patch.firstTopicId !== undefined ? patch.firstTopicId : cur.firstTopicId,
		updatedAt: patch.updatedAt ?? new Date().toISOString(),
	};
	writeFileAtomicSync(ONBOARDING_FILE(), JSON.stringify(next, null, 2) + "\n");
	return next;
}

export function mergeDesktopKnowledgeFromSync(bundle: {
	topics?: SyncTopic[];
	notes?: SyncNote[];
	deletedTopicIds?: string[];
	deletedNoteIds?: string[];
	onboardingState?: SyncOnboardingState;
}): void {
	const delTopics = new Set(bundle.deletedTopicIds ?? []);
	const delNotes = new Set(bundle.deletedNoteIds ?? []);
	if (bundle.topics?.length || delTopics.size > 0) {
		fs.mkdirSync(PATHS.data, { recursive: true });
		const map = new Map<string, SyncTopic>();
		for (const t of listDesktopTopics()) {
			if (!delTopics.has(t.id)) map.set(t.id, t);
		}
		for (const incoming of bundle.topics ?? []) {
			if (delTopics.has(incoming.id) || incoming.deleted) continue;
			const cur = map.get(incoming.id);
			if (!cur || Date.parse(incoming.updatedAt) >= Date.parse(cur.updatedAt)) {
				map.set(incoming.id, incoming);
			}
		}
		writeFileAtomicSync(TOPICS_FILE(), JSON.stringify([...map.values()], null, 2) + "\n");
	}
	for (const nid of delNotes) {
		const f = path.join(NOTES_DIR(), `${nid}.json`);
		if (fs.existsSync(f)) fs.unlinkSync(f);
	}
	if (bundle.notes?.length) {
		fs.mkdirSync(NOTES_DIR(), { recursive: true });
		for (const incoming of bundle.notes) {
			if (delNotes.has(incoming.id) || incoming.deleted) continue;
			const cur = getDesktopNote(incoming.id);
			if (!cur || Date.parse(incoming.updatedAt) >= Date.parse(cur.updatedAt)) {
				writeFileAtomicSync(path.join(NOTES_DIR(), `${incoming.id}.json`), JSON.stringify(incoming, null, 2) + "\n");
			}
		}
	}
	if (bundle.onboardingState) {
		const cur = readDesktopOnboarding();
		const incomingTs = Date.parse(bundle.onboardingState.updatedAt) || 0;
		const curTs = Date.parse(cur.updatedAt) || 0;
		writeDesktopOnboarding({
			completed: cur.completed || bundle.onboardingState.completed,
			currentStep: incomingTs >= curTs ? bundle.onboardingState.currentStep : cur.currentStep,
			goals: incomingTs >= curTs ? bundle.onboardingState.goals : cur.goals,
			firstTopicId: bundle.onboardingState.firstTopicId ?? cur.firstTopicId,
			updatedAt: incomingTs >= curTs ? bundle.onboardingState.updatedAt : cur.updatedAt,
		});
	}
}

export function getKnowledgeTombstonesForSync(): KnowledgeTombstones {
	return readKnowledgeTombstones();
}
