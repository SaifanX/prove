"use client";

import { useEffect, useState } from "react";
import { LhMark } from "@/components/lh-mark";

async function fetchTimed(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetch(url, { ...init, signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
}

export default function CompanionConnectPage() {
	const [code, setCode] = useState("");
	const [deviceName, setDeviceName] = useState("Mobile Browser");
	const [status, setStatus] = useState<"checking" | "form" | "connecting">("checking");
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		const hash = typeof window !== "undefined" ? window.location.hash : "";
		const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : "");
		const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
		const token = (hashParams.get("token") ?? searchParams?.get("token") ?? "").trim();
		const urlCode = searchParams?.get("code")?.trim().toUpperCase();

		if (token) {
			try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
			setStatus("connecting");
			fetchTimed(
				"/api/companion/session",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ token }),
				},
				8000,
			)
				.then(async (res) => {
					if (!res.ok) {
						const body = (await res.json().catch(() => ({}))) as { error?: string };
						throw new Error(body.error ?? "Could not authorize this companion device.");
					}
					window.location.replace("/?companion=1");
				})
				.catch((err: unknown) => {
					const msg =
						err instanceof Error && err.name === "AbortError"
							? "Connection timed out reaching your computer. Check Wi-Fi and try again."
							: err instanceof Error
								? err.message
								: "Could not authorize this companion device.";
					setError(msg);
					setStatus("form");
				});
			return;
		}

		if (urlCode) {
			setCode(urlCode);
			setStatus("connecting");
			fetchTimed(
				"/api/companion/pair",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ code: urlCode, deviceName: "Mobile Browser" }),
				},
				8000,
			)
				.then(async (res) => {
					if (!res.ok) {
						const body = (await res.json().catch(() => ({}))) as { error?: string };
						throw new Error(body.error ?? "Pairing failed — generate a fresh QR/code on Desktop.");
					}
					try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
					window.location.replace("/?companion=1");
				})
				.catch((err: unknown) => {
					const msg =
						err instanceof Error && err.name === "AbortError"
							? "Timed out connecting to Desktop Prove."
							: err instanceof Error
								? err.message
								: "Could not reach the Prove server.";
					setError(msg);
					setStatus("form");
				});
			return;
		}

		// If this browser already holds a valid companion session cookie, jump straight in
		fetchTimed("/api/companion/session", { cache: "no-store" }, 3500)
			.then((res) => {
				if (res.ok) {
					try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
					window.location.replace("/?companion=1");
				} else {
					setStatus("form");
				}
			})
			.catch(() => setStatus("form"));
	}, []);

	const submit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!code.trim()) return;
		setError(null);
		setStatus("connecting");
		try {
			const res = await fetchTimed(
				"/api/companion/pair",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ code: code.trim(), deviceName: deviceName.trim() || "Mobile Browser" }),
				},
				8000,
			);
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				setError(body.error ?? "Pairing failed.");
				setStatus("form");
				return;
			}
			try { window.sessionStorage.setItem("lh:remote-client", "1"); } catch { /* ignore */ }
			window.location.replace("/?companion=1");
		} catch (err) {
			setError(
				err instanceof Error && err.name === "AbortError"
					? "Connection timed out. Make sure Phone and Desktop are on the same Wi-Fi."
					: "Could not reach the Prove server.",
			);
			setStatus("form");
		}
	};

	return (
		<main className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
			<div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-xl">
				<div className="mb-4 flex items-center gap-3">
					<LhMark className="size-7" />
					<div>
						<h1 className="font-title text-xl tracking-tight">Pair with Prove</h1>
						<p className="text-xs text-muted-foreground">Enter the 6-character code from Desktop Remote Control.</p>
					</div>
				</div>
				{status === "connecting" || status === "checking" ? (
					<div className="flex flex-col items-center gap-3 py-6">
						<p className="text-center text-sm text-muted-foreground">Connecting…</p>
						<button
							type="button"
							onClick={() => setStatus("form")}
							className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
						>
							Enter code manually
						</button>
					</div>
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
						{error && <p className="text-xs text-destructive">{error}</p>}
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
