import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";

export const MOBILE_MOTION = {
	fastMs: 140,
	normalMs: 220,
	slowMs: 320,
	easeOut: Easing.out(Easing.cubic),
} as const;

export function useReducedMotion(): boolean {
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		let mounted = true;
		void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
			if (mounted) setReduced(Boolean(v));
		});
		const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => {
			setReduced(Boolean(v));
		});
		return () => {
			mounted = false;
			sub.remove();
		};
	}, []);
	return reduced;
}

export function runFadeSlide(
	opacity: Animated.Value,
	translateY: Animated.Value,
	reduced: boolean,
	duration: number = MOBILE_MOTION.normalMs,
): void {
	if (reduced) {
		opacity.setValue(1);
		translateY.setValue(0);
		return;
	}
	opacity.setValue(0);
	translateY.setValue(8);
	Animated.parallel([
		Animated.timing(opacity, {
			toValue: 1,
			duration,
			easing: MOBILE_MOTION.easeOut,
			useNativeDriver: true,
		}),
		Animated.timing(translateY, {
			toValue: 0,
			duration,
			easing: MOBILE_MOTION.easeOut,
			useNativeDriver: true,
		}),
	]).start();
}
