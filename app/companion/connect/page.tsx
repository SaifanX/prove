"use client";

import { useEffect, useState } from "react";
import { LhMark } from "@/components/lh-mark";

export default function CompanionConnectPage() {
	const [code, setCode] = useState("");
	const [deviceName, setDeviceName] = useState("Mobile Browser");
	const [status, setStatus] = useState<"checking" | "form" | "connecting">("checking");
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		const hash = typeof window !== "undefined" ? window.location.hash : "";
		const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : "");
		const token = hashParams.get("token")?.trim();
		const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
		const urlCode = searchParams?.get("code")?.trim().toUpperCase();

		if (token) {
			setStatus("connecting");
			fetch("/api/companion/session", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ token }),
			})
				.then(async (res) => {
					if (!res.ok) {
						const body = (await res.json().catch(() => ({}))) as { error?: string };
						throw new Error(body.error ?? "Could not authorize this companion device.");
					}
					window.location.replace("/");
				})
				.catch((err: unknown) => {
					setError(err instanceof Error ? err.message : "Could not authorize this companion device.");
					setStatus("form");
				});
			return;
		}

		if (urlCode) {
			setCode(urlCode);
			setStatus("connecting");
			fetch("/api/companion/pair", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code: urlCode, deviceName: "Mobile Browser" }),
			})
				.then(async (res) => {
					if (!res.ok) {
						const body = (await res.json().catch(() => ({}))) as { error?: string };
						throw new Error(body.error ?? "Pairing failed.");
					}
					window.location.replace("/");
				})
				.catch((err: unknown) => {
					setError(err instanceof Error ? err.message : "Could not reach the LearnHarness server.");
					setStatus("form");
				});
			return;
		}

		setStatus("form");
	}, []);

	const submit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!code.trim()) return;
		setError(null);
		setStatus("connecting");
		try {
			const res = await fetch("/api/companion/pair", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code: code.trim(), deviceName: deviceName.trim() || "Mobile Browser" }),
			});
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				setError(body.error ?? "Pairing failed.");
				setStatus("form");
				return;
			}
			window.location.replace("/");
		} catch {
			setError("Could not reach the LearnHarness server.");
			setStatus("form");
		}
	};

	return (
		<main className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
			<div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl">
				<div className="mb-4 flex items-center gap-3">
					<LhMark className="size-7" />
					<div>
						<h1 className="font-title text-xl tracking-tight">Pair with LearnHarness</h1>
						<p className="text-xs text-muted-foreground">Enter the 6-character code from Desktop Settings → Mobile.</p>
					</div>
				</div>
				{status === "connecting" || status === "checking" ? (
					<p className="py-6 text-center text-sm text-muted-foreground">Connecting…</p>
				) : (
					<form onSubmit={submit} className="flex flex-col gap-3">
						<label className="flex flex-col gap-1 text-xs">
							<span className="text-muted-foreground">Pairing code</span>
							<input
								type="text"
								value={code}
								onChange={(e) => setCode(e.target.value.toUpperCase())}
								placeholder="ABC234"
								autoCapitalize="characters"
								autoComplete="one-time-code"
								className="h-11 rounded-md border border-border bg-background px-3 font-ui text-base tracking-widest uppercase"
							/>
						</label>
						<label className="flex flex-col gap-1 text-xs">
							<span className="text-muted-foreground">Device name</span>
							<input
								type="text"
								value={deviceName}
								onChange={(e) => setDeviceName(e.target.value)}
								placeholder="Pixel / Android"
								className="h-11 rounded-md border border-border bg-background px-3 text-sm"
							/>
						</label>
						{error && <p className="text-xs text-error">{error}</p>}
						<button
							type="submit"
							className="mt-1 h-11 rounded-md bg-foreground px-4 font-ui text-sm font-medium text-background transition-opacity hover:opacity-90"
						>
							Connect
						</button>
					</form>
				)}
			</div>
		</main>
	);
}
