/**
 * LhMark — Prove brand mark (Calibrated Ring), inlined as JSX so it rides
 * along with the components, recolors automatically across dark/light themes,
 * and stays crisp at any size.
 */
export function LhMark({ className = "" }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 1024 1024"
			className={className}
			fill="none"
			aria-hidden="true"
		>
			<path
				d="M 688 688 A 256 256 0 1 0 336 688"
				stroke="var(--lh-line-strong)"
				strokeWidth={92}
				strokeLinecap="round"
			/>
			<circle cx={512} cy={746} r={84} fill="rgb(148,148,148)" />
		</svg>
	);
}
