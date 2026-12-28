import React from "react";
import Svg, { Circle, G, Path } from "react-native-svg";

/** Official LearnHarness overlapping-ring mark (matches app/icon.svg). */
export function LhMark({ size = 24, primary = "#e6e6e6", muted = "#8d8d8d" }: { size?: number; primary?: string; muted?: string }) {
	return (
		<Svg width={size} height={size} viewBox="0 0 100 100">
			<G>
				<Path
					d="M58 18 A30 30 0 1 0 80 56"
					stroke={muted}
					strokeWidth={7}
					fill="none"
					strokeLinecap="round"
				/>
				<Circle cx={58} cy={46} r={24} stroke={primary} strokeWidth={8} fill="none" />
				<Circle cx={74} cy={62} r={12} fill={primary} />
			</G>
		</Svg>
	);
}
