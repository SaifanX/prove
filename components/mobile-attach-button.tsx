"use client";

import { useEffect, useRef, useState } from "react";
import { CameraIcon, FileUpIcon, ImagePlusIcon, Loader2Icon } from "lucide-react";
import { INSERT_FILE_PATHS_EVENT } from "@/components/path-input";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import type { LearnerImageClipboard } from "@/components/learner-image-clipboard";

function isMobileCompanionEnvironment(): boolean {
	if (typeof window === "undefined") return false;
	if ((window as unknown as { Capacitor?: unknown }).Capacitor) return true;
	return window.innerWidth < 768 && window.matchMedia?.("(pointer: coarse)").matches === true;
}

const SUPPORTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGE_EDGE = 2048;
const MAX_PASSTHROUGH_BYTES = 4 * 1024 * 1024;

async function decodeImage(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
	if (typeof createImageBitmap === "function") {
		const bitmap = await createImageBitmap(file);
		return {
			width: bitmap.width,
			height: bitmap.height,
			draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
			close: () => bitmap.close(),
		};
	}
	const url = URL.createObjectURL(file);
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.onload = () => resolve(el);
			el.onerror = () => reject(new Error("Could not decode image."));
			el.src = url;
		});
		return {
			width: img.naturalWidth,
			height: img.naturalHeight,
			draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
			close: () => URL.revokeObjectURL(url),
		};
	} catch (err) {
		URL.revokeObjectURL(url);
		throw err;
	}
}

async function normalizeMobileImage(file: File): Promise<File> {
	const needsFormatConversion = !SUPPORTED_IMAGE_TYPES.has(file.type);
	const needsSizeCheck = file.size > MAX_PASSTHROUGH_BYTES;
	if (!needsFormatConversion && !needsSizeCheck) return file;

	const decoded = await decodeImage(file);
	try {
		const longest = Math.max(decoded.width, decoded.height);
		const scale = longest > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / longest : 1;
		const width = Math.max(1, Math.round(decoded.width * scale));
		const height = Math.max(1, Math.round(decoded.height * scale));
		if (!needsFormatConversion && scale === 1 && file.size <= MAX_PASSTHROUGH_BYTES) return file;
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas context unavailable.");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, width, height);
		decoded.draw(ctx, width, height);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
		if (!blob) throw new Error("Could not encode image as JPEG.");
		const base = file.name.replace(/\.[^.]+$/, "") || "photo";
		return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
	} finally {
		decoded.close();
	}
}

export function MobileAttachButton({
	editorRef,
	clipboard,
	imagesSupported,
}: {
	editorRef: React.RefObject<HTMLDivElement | null>;
	clipboard?: LearnerImageClipboard;
	imagesSupported?: boolean;
}) {
	const controller = useOptionalInteractionLayers();
	const [visible, setVisible] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [uploading, setUploading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const containerRef = useRef<HTMLDivElement>(null);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const photoInputRef = useRef<HTMLInputElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const desktop = Boolean(window.lh?.getPathForFile);
		if (desktop) {
			setVisible(false);
			return;
		}
		const update = () => setVisible(isMobileCompanionEnvironment());
		update();
		window.addEventListener("resize", update);
		return () => window.removeEventListener("resize", update);
	}, []);

	useEffect(() => {
		if (!menuOpen) return;
		const onDown = (event: PointerEvent) => {
			if (!isInteractionScopeEligible(containerRef.current, controller)) return;
			if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
				setMenuOpen(false);
			}
		};
		document.addEventListener("pointerdown", onDown);
		return () => document.removeEventListener("pointerdown", onDown);
	}, [menuOpen, controller]);

	if (!visible) return null;

	const handleImages = async (files: FileList | null) => {
		if (!files?.length || !clipboard) return;
		setError(null);
		setUploading(true);
		try {
			const normalized: File[] = [];
			const failed: string[] = [];
			for (const file of Array.from(files)) {
				try {
					normalized.push(await normalizeMobileImage(file));
				} catch {
					failed.push(file.name || "image");
				}
			}
			if (normalized.length > 0) clipboard.addFiles(normalized);
			if (failed.length > 0) {
				setError(`Could not read ${failed.join(", ")}. Try PNG or JPEG.`);
			} else if (imagesSupported === false) {
				setError("Selected model may not support images.");
			}
		} finally {
			setUploading(false);
		}
	};

	const handleDocuments = async (files: FileList | null) => {
		if (!files?.length) return;
		setError(null);
		setUploading(true);
		try {
			const form = new FormData();
			for (const file of Array.from(files)) form.append("file", file);
			const res = await fetch("/api/attachments/upload", { method: "POST", body: form });
			const data = (await res.json().catch(() => ({}))) as { paths?: string[]; error?: string };
			if (!res.ok || !data.paths?.length) {
				setError(data.error ?? "Upload failed.");
				return;
			}
			editorRef.current?.dispatchEvent(new CustomEvent(INSERT_FILE_PATHS_EVENT, { detail: data.paths }));
		} catch {
			setError("Could not upload file.");
		} finally {
			setUploading(false);
		}
	};

	return (
		<div ref={containerRef} className="relative shrink-0">
			<input
				ref={cameraInputRef}
				type="file"
				accept="image/*"
				capture="environment"
				hidden
				onChange={(e) => {
					handleImages(e.currentTarget.files);
					e.currentTarget.value = "";
				}}
			/>
			<input
				ref={photoInputRef}
				type="file"
				accept="image/*"
				multiple
				hidden
				onChange={(e) => {
					handleImages(e.currentTarget.files);
					e.currentTarget.value = "";
				}}
			/>
			<input
				ref={fileInputRef}
				type="file"
				multiple
				hidden
				onChange={(e) => {
					void handleDocuments(e.currentTarget.files);
					e.currentTarget.value = "";
				}}
			/>
			<button
				type="button"
				data-testid="mobile-attach"
				aria-label="Attach photo or file"
				aria-expanded={menuOpen}
				disabled={uploading}
				onClick={() => {
					setError(null);
					setMenuOpen((v) => !v);
				}}
				className="flex size-10 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
			>
				{uploading ? <Loader2Icon className="size-4 animate-spin" /> : <ImagePlusIcon className="size-4" />}
			</button>
			{(menuOpen || error) && (
				<div
					role={menuOpen ? "menu" : "status"}
					className="absolute right-0 bottom-12 z-50 w-44 rounded-lg border bg-card p-1 text-xs shadow-xl"
				>
					{menuOpen ? (
						<>
							{clipboard && (
								<>
									<button
										type="button"
										role="menuitem"
										className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left hover:bg-accent"
										onClick={() => {
											setMenuOpen(false);
											cameraInputRef.current?.click();
										}}
									>
										<CameraIcon className="size-3.5" />
										Take photo
									</button>
									<button
										type="button"
										role="menuitem"
										className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left hover:bg-accent"
										onClick={() => {
											setMenuOpen(false);
											photoInputRef.current?.click();
										}}
									>
										<ImagePlusIcon className="size-3.5" />
										Photo library
									</button>
								</>
							)}
							<button
								type="button"
								role="menuitem"
								className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left hover:bg-accent"
								onClick={() => {
									setMenuOpen(false);
									fileInputRef.current?.click();
								}}
							>
								<FileUpIcon className="size-3.5" />
								Upload file / PDF
							</button>
						</>
					) : (
						<p className="px-2 py-1 text-destructive">{error}</p>
					)}
				</div>
			)}
		</div>
	);
}
