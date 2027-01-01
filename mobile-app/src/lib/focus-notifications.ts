import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

const FOCUS_CHANNEL_ID = "focus-lock-ongoing";
const ONGOING_NOTIF_ID = "prove-focus-lock-live";

let channelReady = false;

async function ensureFocusChannel(): Promise<void> {
	if (channelReady || Platform.OS !== "android") return;
	try {
		await Notifications.setNotificationChannelAsync(FOCUS_CHANNEL_ID, {
			name: "Focus Lock Countdown",
			importance: Notifications.AndroidImportance.LOW,
			vibrationPattern: [],
			enableVibrate: false,
			sound: null,
			showBadge: false,
		});
		channelReady = true;
	} catch {
		// Safe no-op if notifications unavailable
	}
}

export async function updateOngoingFocusNotification(remainingMs: number, label = "Focus Lock active"): Promise<void> {
	if (remainingMs <= 0) {
		await clearOngoingFocusNotification();
		return;
	}
	await ensureFocusChannel();
	const minsLeft = Math.max(1, Math.ceil(remainingMs / 60_000));
	try {
		await Notifications.scheduleNotificationAsync({
			identifier: ONGOING_NOTIF_ID,
			content: {
				title: label,
				body: `${minsLeft}m left · Tap to return to Prove`,
				sound: false,
				sticky: true,
				priority: Notifications.AndroidNotificationPriority.LOW,
			},
			trigger: null,
		});
	} catch {
		// Ignore permission denial
	}
}

export async function clearOngoingFocusNotification(): Promise<void> {
	try {
		await Notifications.dismissNotificationAsync(ONGOING_NOTIF_ID);
	} catch {
		// Safe no-op
	}
}

export async function sendFocusCompleteNotification(minutes: number): Promise<void> {
	await clearOngoingFocusNotification();
	try {
		await Notifications.scheduleNotificationAsync({
			content: {
				title: "Focus block complete",
				body: `${minutes}m logged to your Prove streak.`,
			},
			trigger: null,
		});
	} catch {
		// Ignore permission denial
	}
}
