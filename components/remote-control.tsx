"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { RadioIcon, SmartphoneIcon, XIcon } from "lucide-react";
import { COMPANION_DEFAULT_PORT } from "@/src/core";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/ui/hint";

interface RemoteDevice {
	id: string;
	name: string;
	createdAt: string;
	lastSeenAt: string;
	active?: boolean;
}

interface DevicesPayload {
	enabled: boolean;
	port: number;
	publicUrl: string;
	urls: string[];
	devices: RemoteDevice[];
}

export function RemoteControlButton({ compact = false, align = "right" }: { compact?: boolean; align?: "left" | "right" }) {
	const [hiddenRemoteClient, setHiddenRemoteClient] = useState(false);
	const [open, setOpen] = useState(false);
	const [state, setState] = useState<DevicesPayload>({
		enabled: false,
		port: COMPANION_DEFAULT_PORT,
		publicUrl: "",
		urls: [],
		devices: [],
	});
	const [tunnelInput, setTunnelInput] = useState("");
	const [busy, setBusy] = useState(false);
	const [qrOffer, setQrOffer] = useState<{ code: string; qrDataUrl: string; urls: string[] } | null>(null);
	const [error, setError] = useState<string | null>(null);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		try {
			if (window.sessionStorage.getItem("lh:remote-client") === "1") {
				setHiddenRemoteClient(true);
			}
		} catch { /* ignore */ }
	}, []);

	const refresh = useCallback(async () => {
		try {
			const res = await fetch("/api/companion/devices", { cache: "no-store" });
			if (!res.ok) return;
			const data = (await res.json()) as DevicesPayload;
			setState(data);
			setTunnelInput((prev) => (prev === "" ? data.publicUrl ?? "" : prev));
		} catch { /* ignore */ }
	}, []);

	useEffect(() => {
		if (hiddenRemoteClient) return;
		void refresh();
		const intervalMs = open ? 8_000 : 45_000;
		const id = setInterval(() => {
			if (!document.hidden) void refresh();
		}, intervalMs);
		const onUpdated = () => void refresh();
		window.addEventListener("lh:companion-updated", onUpdated);
		window.addEventListener("lh:settings-saved", onUpdated);
		return () => {
			clearInterval(id);
			window.removeEventListener("lh:companion-updated", onUpdated);
			window.removeEventListener("lh:settings-saved", onUpdated);
		};
	}, [hiddenRemoteClient, open, refresh]);

	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent) => {
			if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
				setOpen(false);
			}
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				setOpen(false);
			}
		};
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [open]);

	if (hiddenRemoteClient) return null;

	const activeDevice = state.devices.find((d) => d.active);
	const dotClass = !state.enabled
		? "bg-muted-foreground/40"
		: activeDevice
			? "bg-emerald-500 animate-pulse"
			: "bg-amber-400";
	const pillLabel = !state.enabled
		? "Remote Off"
		: activeDevice
			? `Remote · ${activeDevice.name}`
			: "Remote Ready";

	const saveRemote = async (next: { enabled: boolean; publicUrl?: string }) => {
		setBusy(true);
		setError(null);
		try {
			const res = await fetch("/api/settings/companion", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					enabled: next.enabled,
					port: state.port || COMPANION_DEFAULT_PORT,
					publicUrl: (next.publicUrl ?? tunnelInput).trim(),
				}),
			});
			if (!res.ok) {
				setError("Failed to save remote settings.");
				return;
			}
			await window.lh?.syncCompanion?.().catch(() => {});
			window.dispatchEvent(new CustomEvent("lh:companion-updated"));
			await refresh();
		} finally {
			setBusy(false);
		}
	};

	const generateQr = async () => {
		setBusy(true);
		setError(null);
		try {
			if (!state.enabled) {
				await saveRemote({ enabled: true });
			}
			const res = await fetch("/api/companion/pair-code", { method: "POST" });
			const data = (await res.json().catch(() => ({}))) as { code?: string; urls?: string[]; error?: string };
			if (!res.ok || !data.code) {
				setError(data.error ?? "Could not generate pairing code.");
				return;
			}
			const urls = data.urls ?? state.urls ?? [];
			const primary = urls[0];
			const payload = primary
				? `${primary.replace(/\/+$/, "")}/companion/connect?code=${encodeURIComponent(data.code)}&urls=${encodeURIComponent(JSON.stringify(urls))}`
				: JSON.stringify({ v: 1, code: data.code, urls });
			const qrDataUrl = await QRCode.toDataURL(payload, { width: 180, margin: 1 });
			setQrOffer({ code: data.code, qrDataUrl, urls });
		} catch {
			setError("Could not generate QR code.");
		} finally {
			setBusy(false);
		}
	};

	const revoke = async (id: string) => {
		setBusy(true);
		try {
			await fetch(`/api/companion/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
			window.dispatchEvent(new CustomEvent("lh:companion-updated"));
			await refresh();
		} finally {
			setBusy(false);
		}
	};

	return (
		<div ref={rootRef} className="lh-no-drag relative shrink-0">
			<Hint label="Phone Remote Control & QR Pair" side="bottom">
				<button
					type="button"
					data-testid="remote-control-trigger"
					aria-expanded={open}
					onClick={() => {
						setOpen((v) => !v);
						void refresh();
					}}
					className={cn(
						"flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-card/85 px-2.5 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground",
						open && "border-border bg-accent text-foreground",
					)}
				>
					<span className={cn("size-2 rounded-full", dotClass)} />
					<RadioIcon className="size-3.5 shrink-0" aria-hidden="true" />
					{!compact && <span className="max-w-36 truncate font-ui text-[11px]">{pillLabel}</span>}
				</button>
			</Hint>

			{open && (
				<div
					role="dialog"
					aria-label="Remote Control"
					data-testid="remote-control-popover"
					className={cn(
						"absolute top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-3.5 text-xs shadow-2xl",
						align === "left" ? "left-0" : "right-0",
					)}
				>
					<div className="mb-3 flex items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<SmartphoneIcon className="size-4 text-primary" />
							<span className="font-medium text-foreground">Remote Control</span>
						</div>
						<div className="flex items-center gap-1.5">
							<Button
								type="button"
								size="xs"
								variant={state.enabled ? "outline" : "default"}
								disabled={busy}
								onClick={() => void saveRemote({ enabled: !state.enabled })}
							>
								{state.enabled ? "Turn Off" : "Turn On"}
							</Button>
							<button
								type="button"
								onClick={() => setOpen(false)}
								className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
								aria-label="Close remote control"
							>
								<XIcon className="size-3.5" />
							</button>
						</div>
					</div>

					<div className="space-y-2.5">
						<div className="space-y-1">
							<label className="text-[11px] text-muted-foreground">
								Tunnel / Tailscale URL (for outside Wi-Fi)
							</label>
							<div className="flex gap-1.5">
								<Input
									type="url"
									value={tunnelInput}
									onChange={(e) => setTunnelInput(e.target.value)}
									placeholder="https://xxx.trycloudflare.com"
									className="h-7 flex-1 text-[11px] font-ui"
								/>
								<Button
									type="button"
									size="xs"
									variant="outline"
									disabled={busy}
									onClick={() => void saveRemote({ enabled: state.enabled, publicUrl: tunnelInput })}
								>
									Save
								</Button>
							</div>
						</div>

						<div className="flex items-center justify-between gap-2 pt-0.5">
							<span className="text-[11px] text-muted-foreground">
								Port {state.port} · {state.urls[0] ?? "localhost"}
							</span>
							<Button type="button" size="xs" disabled={busy} onClick={() => void generateQr()}>
								{qrOffer ? "New QR" : "Show QR & Code"}
							</Button>
						</div>

						{error && <p className="text-[11px] text-destructive">{error}</p>}

						{qrOffer && (
							<div className="flex items-center gap-3 rounded-lg border border-border bg-background/70 p-2.5">
								{/* eslint-disable-next-line @next/next/no-img-element -- Local QR data URL */}
								<img src={qrOffer.qrDataUrl} alt="Pair phone QR" className="size-24 shrink-0 rounded bg-white p-1" />
								<div className="min-w-0 flex-1 space-y-1">
									<div className="text-[10px] uppercase tracking-widest text-muted-foreground">Pair Code</div>
									<div className="font-ui text-lg font-semibold tracking-[0.2em] text-foreground">{qrOffer.code}</div>
									<div className="truncate text-[10px] text-muted-foreground">{qrOffer.urls[0] ?? ""}</div>
								</div>
							</div>
						)}

						<div className="border-t border-border/60 pt-2">
							<div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
								Paired Phones ({state.devices.length})
							</div>
							{state.devices.length === 0 ? (
								<p className="text-[11px] text-muted-foreground">No phones connected yet.</p>
							) : (
								<div className="max-h-32 space-y-1 overflow-y-auto">
									{state.devices.map((d) => (
										<div key={d.id} className="flex items-center justify-between gap-2 rounded-md border border-border/50 px-2 py-1">
											<div className="flex min-w-0 items-center gap-1.5">
												<span className={cn("size-1.5 shrink-0 rounded-full", d.active ? "bg-emerald-500" : "bg-muted-foreground/40")} />
												<span className="truncate text-[11px] text-foreground">{d.name}</span>
											</div>
											<button
												type="button"
												onClick={() => void revoke(d.id)}
												disabled={busy}
												className="shrink-0 text-[10px] text-muted-foreground hover:text-destructive"
											>
												Revoke
											</button>
										</div>
									))}
								</div>
							)}
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
