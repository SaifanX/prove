import React, { useEffect, useRef } from "react";
import {
	ScrollView,
	StyleSheet,
	Text,
	View,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
} from "react-native";
import { useTheme } from "../theme/themes";
import { haptic } from "../lib/haptics";

const ITEM_HEIGHT = 38;
const VISIBLE_COUNT = 3;

export function WheelPicker<T extends string | number>({
	items,
	selectedValue,
	onValueChange,
	formatLabel = (v) => String(v),
	width = 68,
}: {
	items: readonly T[];
	selectedValue: T;
	onValueChange: (val: T) => void;
	formatLabel?: (val: T) => string;
	width?: number;
}) {
	const { theme } = useTheme();
	const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
	const lastIdxRef = useRef<number>(Math.max(0, items.indexOf(selectedValue)));

	// Sync scroll position when value changes externally (e.g. preset chip tapped)
	useEffect(() => {
		const idx = items.indexOf(selectedValue);
		if (idx >= 0 && idx !== lastIdxRef.current) {
			lastIdxRef.current = idx;
			scrollRef.current?.scrollTo({ y: idx * ITEM_HEIGHT, animated: true });
		}
	}, [selectedValue, items]);

	const commitFromOffset = (offsetY: number) => {
		const rawIdx = Math.round(offsetY / ITEM_HEIGHT);
		const idx = Math.min(items.length - 1, Math.max(0, rawIdx));
		if (idx !== lastIdxRef.current) {
			lastIdxRef.current = idx;
			haptic.select();
			onValueChange(items[idx]!);
		}
	};

	const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
		const rawIdx = Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT);
		const idx = Math.min(items.length - 1, Math.max(0, rawIdx));
		if (idx !== lastIdxRef.current) {
			lastIdxRef.current = idx;
			haptic.select();
		}
	};

	const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
		commitFromOffset(e.nativeEvent.contentOffset.y);
	};

	const pad = ITEM_HEIGHT * Math.floor(VISIBLE_COUNT / 2);

	return (
		<View style={[styles.wrap, { width, height: ITEM_HEIGHT * VISIBLE_COUNT }]}>
			{/* Center selection band */}
			<View
				pointerEvents="none"
				style={[
					styles.highlight,
					{
						top: pad,
						height: ITEM_HEIGHT,
						borderColor: theme.border,
						backgroundColor: theme.surfaceAlt,
					},
				]}
			/>
			<ScrollView
				ref={scrollRef}
				showsVerticalScrollIndicator={false}
				snapToInterval={ITEM_HEIGHT}
				decelerationRate="fast"
				nestedScrollEnabled
				contentOffset={{ x: 0, y: Math.max(0, items.indexOf(selectedValue)) * ITEM_HEIGHT }}
				contentContainerStyle={{ paddingVertical: pad }}
				onScroll={onScroll}
				scrollEventThrottle={32}
				onMomentumScrollEnd={onMomentumEnd}
				onScrollEndDrag={onMomentumEnd}
			>
				{items.map((item) => {
					const active = item === selectedValue;
					return (
						<View key={String(item)} style={[styles.item, { height: ITEM_HEIGHT }]}>
							<Text
								style={[
									styles.label,
									{
										color: active ? theme.text : theme.textMuted,
										fontWeight: active ? "700" : "400",
										opacity: active ? 1 : 0.45,
										fontSize: active ? 20 : 15,
									},
								]}
							>
								{formatLabel(item)}
							</Text>
						</View>
					);
				})}
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { overflow: "hidden", position: "relative" },
	highlight: {
		position: "absolute",
		left: 0,
		right: 0,
		borderRadius: 9,
		borderWidth: 1,
	},
	item: { alignItems: "center", justifyContent: "center" },
	label: { fontVariant: ["tabular-nums"] },
});
