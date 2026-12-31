"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { COMPANION_DEFAULT_PORT, type CompanionSettings } from "@/src/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsGroup, SettingsRow, Toggle } from "./controls.tsx";

interface CompanionDevice {
	id: string;
	name: string;
	createdAt: string;
	lastSeenAt: string;
}

interface PairingOffer {
	code: string;
	expiresAt: string;
	urls: string[];
	qrDataUrl: string;
}

export function CompanionSection({
	companion,
	onSectionChange,
}: {
	companion: CompanionSettings | undefined;
	onSectionChange: (next: CompanionSettings) => Promise<boolean>;
}) {
	const enabled = companion?.enabled === true;
	const savedPort = companion?.port ?? COMPANION_DEFAULT_PORT;
	const savedPublicUrl = companion?.publicUrl ?? "";

	const [portInput, setPortInput] = useState(String(savedPort));
	const [publicUrlInput, setPublicUrlInput] = useState(savedPublicUrl);
	const [urls, setUrls] = useState<string[]>([]);
	const [devices, setDevices] = useState<CompanionDevice[]>([]);
	const [pairing, setPairing] = useState<PairingOffer | null>(null);
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState<string | null>(null);

	useEffect(() => {
		setPortInput(String(savedPort));
	}, [savedPort]);

	useEffect(() => {
		setPublicUrlInput(savedPublicUrl);
	}, [savedPublicUrl]);

	const refreshDevices = useCallback(async () => {
		try {
			const res = await fetch("/api/companion/devices", { cache: "no-store" });
			if (!res.ok) return;
			const data = (await res.json()) as { urls?: string[]; devices?: CompanionDevice[] };
			setUrls(data.urls ?? []);
			setDevices(data.devices ?? []);
		} catch { /* ignore */ }
	}, []);

	useEffect(() => {
		void refreshDevices();
	}, [refreshDevices, enabled, savedPort, savedPublicUrl]);

	const saveConfig = async (next: CompanionSettings) => {
		setBusy(true);
		setStatus(null);
		try {
			const ok = await onSectionChange(next);
			if (ok) {
				const syncResult = await window.lh?.syncCompanion?.();
				if (syncResult?.devMode) {
					setStatus("Saved. Dev server listens on 0.0.0.0 so LAN & tunnel clients can connect directly.");
				}
				window.dispatchEvent(new CustomEvent("lh:companion-updated"));
				await refreshDevices();
			}
		} finally {
			setBusy(false);
		}
	};

	const commitNetwork = async () => {
		const parsedPort = Number(portInput.trim());
		if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
			setStatus("Port must be a whole number between 1024 and 65535.");
			return;
		}
		await saveConfig({
			enabled,
			port: parsedPort,
			publicUrl: publicUrlInput.trim(),
		});
	};

	const generatePairCode = async () => {
		setBusy(true);
		setStatus(null);
		try {
			const res = await fetch("/api/companion/pair-code", { method: "POST" });
			const data = (await res.json().catch(() => ({}))) as { code?: string; expiresAt?: string; urls?: string[]; error?: string };
			if (!res.ok || !data.code || !data.expiresAt) {
				setStatus(data.error ?? "Could not create a pairing code.");
				return;
			}
			const offerUrls = data.urls ?? urls;
			const primaryUrl = offerUrls[0];
			const payload = primaryUrl
				? `${primaryUrl.replace(/\/+$/, "")}/companion/connect?code=${encodeURIComponent(data.code)}&urls=${encodeURIComponent(JSON.stringify(offerUrls))}`
				: JSON.stringify({ v: 1, urls: offerUrls, code: data.code });
			const qrDataUrl = await QRCode.toDataURL(payload, { width: 196, margin: 1 });
			setPairing({
				code: data.code,
				expiresAt: data.expiresAt,
				urls: offerUrls,
				qrDataUrl,
			});
		} catch {
			setStatus("Could not generate pairing QR code.");
		} finally {
			setBusy(false);
		}
	};

	const revokeDevice = async (id: string) => {
		setBusy(true);
		try {
			const res = await fetch(`/api/companion/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
			if (res.ok) {
				setDevices((prev) => prev.filter((d) => d.id !== id));
				window.dispatchEvent(new CustomEvent("lh:companion-updated"));
			}
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<SettingsGroup label="Remote Access" testid="companion-access-group">
				<SettingsRow
					label="Enable Android Companion access"
					hint="Allow paired phones on your LAN, Tailscale, or tunnel to connect to this LearnHarness server."
					testid="row-companion-enabled"
				>
					<Toggle
						checked={enabled}
						disabled={busy}
						label="Enable Android Companion access"
						onChange={(checked) => void saveConfig({ enabled: checked, port: savedPort, publicUrl: savedPublicUrl })}
					/>
				</SettingsRow>
				<SettingsRow
					label="Companion port"
					hint="Desktop app listens on 0.0.0.0 at this port while enabled (default 3456)."
					dimmed={!enabled}
					testid="row-companion-port"
				>
					<div className="flex items-center gap-2">
						<Input
							type="number"
							min={1024}
							max={65535}
							value={portInput}
							onChange={(e) => setPortInput(e.target.value)}
							onBlur={() => void commitNetwork()}
							disabled={busy}
							className="h-8 w-24 text-xs font-ui"
							aria-label="Companion port"
						/>
						<Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void commitNetwork()}>
							Save
						</Button>
					</div>
				</SettingsRow>
				<SettingsRow
					label="Custom / Tailscale URL"
					hint="Optional HTTPS or MagicDNS URL (e.g. https://my-pc.tailnet.ts.net) included in QR pairing."
					dimmed={!enabled}
					testid="row-companion-public-url"
				>
					<div className="flex items-center gap-2">
						<Input
							type="url"
							value={publicUrlInput}
							onChange={(e) => setPublicUrlInput(e.target.value)}
							onBlur={() => void commitNetwork()}
							placeholder="https://pc.tailnet.ts.net"
							disabled={busy}
							className="h-8 w-52 text-xs font-ui"
							aria-label="Custom or Tailscale URL"
						/>
					</div>
				</SettingsRow>
				{status && <p className="text-xs text-muted-foreground">{status}</p>}
			</SettingsGroup>

			<SettingsGroup label="Pair Device" testid="companion-pair-group">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<p className="text-xs text-muted-foreground">
						Scan with your <strong>phone camera</strong> for the mobile web app, or scan inside the <strong>LearnHarness Android app</strong> to pair &amp; two-way sync automatically.
					</p>
					<Button
						type="button"
						size="sm"
						disabled={!enabled || busy}
						onClick={() => void generatePairCode()}
						data-testid="companion-generate-pair"
					>
						{pairing ? "Regenerate QR & Code" : "Generate Pairing Code"}
					</Button>
				</div>
				{pairing && (
					<div className="mt-2 flex flex-col gap-4 rounded-md border border-border bg-background/60 p-4 sm:flex-row sm:items-center">
						{/* eslint-disable-next-line @next/next/no-img-element -- Local QR data URL */}
						<img
							src={pairing.qrDataUrl}
							alt="LearnHarness Android pairing QR code"
							className="size-44 shrink-0 rounded-sm bg-white p-1.5"
						/>
						<div className="min-w-0 flex-1 space-y-2">
							<div>
								<p className="text-xs uppercase tracking-widest text-muted-foreground">Pairing Code</p>
								<p className="font-ui text-2xl font-semibold tracking-[0.25em] text-foreground" data-testid="companion-pair-code">
									{pairing.code}
								</p>
							</div>
							{pairing.urls.length > 0 && (
								<div>
									<p className="text-xs text-muted-foreground">Detected server URLs:</p>
									<ul className="mt-1 space-y-0.5 font-ui text-xs text-foreground">
										{pairing.urls.map((u) => (
											<li key={u} className="truncate">{u}</li>
										))}
									</ul>
								</div>
							)}
						</div>
					</div>
				)}
			</SettingsGroup>

			<SettingsGroup label="Paired Devices" testid="companion-devices-group">
				{devices.length === 0 ? (
					<p className="text-xs text-muted-foreground">No phones paired yet.</p>
				) : (
					<div className="flex flex-col gap-2">
						{devices.map((d) => (
							<div key={d.id} className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2 text-xs">
								<div className="min-w-0">
									<p className="truncate font-medium text-foreground">{d.name}</p>
									<p className="text-muted-foreground">Last active {new Date(d.lastSeenAt).toLocaleString()}</p>
								</div>
								<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void revokeDevice(d.id)}>
									Revoke
								</Button>
							</div>
						))}
					</div>
				)}
			</SettingsGroup>
		</>
	);
}
