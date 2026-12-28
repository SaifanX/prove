"use client";

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";

const LONG_PRESS_MS = 500;
const MOVE_THRESHOLD_PX = 8;

export function useLongPress(onLongPress: ((el: HTMLElement) => void) | undefined) {
	const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const startRef = useRef<{ x: number; y: number } | null>(null);
	const firedRef = useRef(false);

	const clear = useCallback(() => {
		if (timerRef.current !== undefined) {
			clearTimeout(timerRef.current);
			timerRef.current = undefined;
		}
		startRef.current = null;
	}, []);

	const onPointerDown = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			if (!onLongPress || event.pointerType !== "touch") return;
			clear();
			firedRef.current = false;
			const target = event.currentTarget;
			startRef.current = { x: event.clientX, y: event.clientY };
			timerRef.current = setTimeout(() => {
				timerRef.current = undefined;
				firedRef.current = true;
				onLongPress(target);
			}, LONG_PRESS_MS);
		},
		[clear, onLongPress],
	);

	const onPointerMove = useCallback(
		(event: ReactPointerEvent<HTMLElement>) => {
			if (!startRef.current || timerRef.current === undefined) return;
			const dx = event.clientX - startRef.current.x;
			const dy = event.clientY - startRef.current.y;
			if (Math.hypot(dx, dy) > MOVE_THRESHOLD_PX) clear();
		},
		[clear],
	);

	const consumeClick = useCallback(() => {
		if (!firedRef.current) return false;
		firedRef.current = false;
		return true;
	}, []);

	return {
		handlers: {
			onPointerDown,
			onPointerMove,
			onPointerUp: clear,
			onPointerCancel: clear,
			onPointerLeave: clear,
		},
		consumeClick,
	};
}
