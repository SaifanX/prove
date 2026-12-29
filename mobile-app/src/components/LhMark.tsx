import React from "react";
import Svg, { Circle, Path } from "react-native-svg";

/** Prove brand mark — Calibrated Ring (matches app/icon.svg). */
export function LhMark({
	size = 24,
	primary = "#ffffff",
	muted = "#949494",
}: {
	size?: number;
	primary?: string;
	muted?: string;
}) {
	return (
		<Svg width={size} height={size} viewBox="0 0 1024 1024" fill="none">
			<Path
				d="M 688 688 A 256 256 0 1 0 336 688"
				stroke={primary}
				strokeWidth={92}
				strokeLinecap="round"
			/>
			<Circle cx={512} cy={746} r={84} fill={muted} />
		</Svg>
	);
}
