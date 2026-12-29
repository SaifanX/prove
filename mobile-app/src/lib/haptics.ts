import * as Haptics from "expo-haptics";

export const haptic = {
	tap: () => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
	},
	medium: () => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
	},
	select: () => {
		void Haptics.selectionAsync().catch(() => {});
	},
	success: () => {
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
	},
	warning: () => {
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
	},
	error: () => {
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
	},
};
