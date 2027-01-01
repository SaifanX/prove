import { AppState } from "react-native";
import { logStudyEvent } from "../db/store";

export interface LiveSessionSnapshot {
	chatId: string | null;
	startedAtMs: number;
	elapsedSec: number;
	appLeaveCount: number;
	awaySecTotal: number;
	lastLeaveSec: number | null;
	lastLeaveAtMs: number | null;
	interceptsThisSession: number;
	lastInterceptApp: string | null;
}

const DEFAULT_SNAPSHOT: LiveSessionSnapshot = {
	chatId: null,
	startedAtMs: Date.now(),
	elapsedSec: 0,
	appLeaveCount: 0,
	awaySecTotal: 0,
	lastLeaveSec: null,
	lastLeaveAtMs: null,
	interceptsThisSession: 0,
	lastInterceptApp: null,
};

let current: LiveSessionSnapshot = { ...DEFAULT_SNAPSHOT };
let appBackgroundedAtMs: number | null = null;
let accumulatedWholeMinutes = 0;
let tickInterval: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove: () => void } | null = null;
const listeners = new Set<(snap: LiveSessionSnapshot) => void>();

function notify() {
	const snap = { ...current };
	for (const fn of listeners) fn(snap);
}

function flushAccumulatedStudyMinutes(chatId: string | null) {
	if (!chatId || chatId === "__draft__") return;
	const whole = Math.floor(current.elapsedSec / 60);
	const delta = whole - accumulatedWholeMinutes;
	if (delta >= 1) {
		accumulatedWholeMinutes = whole;
		void logStudyEvent("session_study", delta, { chatId });
	}
}

function ensureLoop() {
	if (!tickInterval) {
		tickInterval = setInterval(() => {
			if (!current.chatId || appBackgroundedAtMs !== null) return;
			current = { ...current, elapsedSec: current.elapsedSec + 1 };
			if (current.elapsedSec % 60 === 0) {
				flushAccumulatedStudyMinutes(current.chatId);
			}
			notify();
		}, 1000);
	}
	if (!appStateSub) {
		appStateSub = AppState.addEventListener("change", (next) => {
			if (!current.chatId) return;
			if (next !== "active") {
				if (appBackgroundedAtMs === null) {
					appBackgroundedAtMs = Date.now();
					flushAccumulatedStudyMinutes(current.chatId);
				}
			} else if (appBackgroundedAtMs !== null) {
				const awaySec = Math.max(1, Math.round((Date.now() - appBackgroundedAtMs) / 1000));
				appBackgroundedAtMs = null;
				// Ignore sub-3s OS chooser / share-sheet flickers (image/doc picker, permission prompt)
				if (awaySec >= 4) {
					current = {
						...current,
						appLeaveCount: current.appLeaveCount + 1,
						awaySecTotal: current.awaySecTotal + awaySec,
						lastLeaveSec: awaySec,
						lastLeaveAtMs: Date.now(),
					};
					void logStudyEvent("app_leave", 0, { chatId: current.chatId, awaySec });
					notify();
				}
			}
		});
	}
}

export function beginTrackedSession(chatId: string | null): void {
	if (current.chatId === chatId) {
		ensureLoop();
		return;
	}
	if (current.chatId) {
		flushAccumulatedStudyMinutes(current.chatId);
	}
	accumulatedWholeMinutes = 0;
	appBackgroundedAtMs = null;
	current = {
		chatId,
		startedAtMs: Date.now(),
		elapsedSec: 0,
		appLeaveCount: 0,
		awaySecTotal: 0,
		lastLeaveSec: null,
		lastLeaveAtMs: null,
		interceptsThisSession: 0,
		lastInterceptApp: null,
	};
	if (chatId) ensureLoop();
	notify();
}

export function endTrackedSession(): void {
	if (current.chatId) {
		flushAccumulatedStudyMinutes(current.chatId);
	}
	current = { ...DEFAULT_SNAPSHOT, startedAtMs: Date.now() };
	accumulatedWholeMinutes = 0;
	appBackgroundedAtMs = null;
	if (tickInterval) {
		clearInterval(tickInterval);
		tickInterval = null;
	}
	if (appStateSub) {
		appStateSub.remove();
		appStateSub = null;
	}
	notify();
}

export function recordSessionIntercept(label: string): void {
	if (!current.chatId) return;
	current = {
		...current,
		interceptsThisSession: current.interceptsThisSession + 1,
		lastInterceptApp: label,
	};
	notify();
}

export function getLiveSessionSnapshot(): LiveSessionSnapshot {
	return { ...current };
}

export function subscribeLiveSession(listener: (snap: LiveSessionSnapshot) => void): () => void {
	listeners.add(listener);
	listener(getLiveSessionSnapshot());
	return () => {
		listeners.delete(listener);
	};
}
