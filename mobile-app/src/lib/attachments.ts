import * as FileSystemLegacy from "expo-file-system/legacy";
import type { ChatAttachment } from "../types";

const ATTACHMENTS_DIR = `${FileSystemLegacy.documentDirectory ?? ""}lh-attachments/`;

function safeExt(name: string, fallback: string): string {
	const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, "_");
	const idx = cleaned.lastIndexOf(".");
	return idx > 0 ? cleaned.slice(idx) : fallback;
}

async function ensureDir(): Promise<void> {
	if (!FileSystemLegacy.documentDirectory) return;
	const info = await FileSystemLegacy.getInfoAsync(ATTACHMENTS_DIR);
	if (!info.exists) {
		await FileSystemLegacy.makeDirectoryAsync(ATTACHMENTS_DIR, { intermediates: true });
	}
}

export async function persistPickedAttachment(opts: {
	sourceUri?: string;
	base64Fallback?: string;
	kind: "image" | "pdf";
	name: string;
	mimeType: string;
	sizeBytes?: number;
}): Promise<ChatAttachment> {
	await ensureDir();
	const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
	const ext = safeExt(opts.name, opts.kind === "pdf" ? ".pdf" : ".jpg");
	const destUri = `${ATTACHMENTS_DIR}${id}${ext}`;

	try {
		if (opts.sourceUri && FileSystemLegacy.documentDirectory) {
			await FileSystemLegacy.copyAsync({ from: opts.sourceUri, to: destUri });
			return {
				kind: opts.kind,
				name: opts.name,
				mimeType: opts.mimeType,
				localUri: destUri,
				sizeBytes: opts.sizeBytes,
			};
		}
		if (opts.base64Fallback && FileSystemLegacy.documentDirectory) {
			await FileSystemLegacy.writeAsStringAsync(destUri, opts.base64Fallback, {
				encoding: FileSystemLegacy.EncodingType.Base64,
			});
			return {
				kind: opts.kind,
				name: opts.name,
				mimeType: opts.mimeType,
				localUri: destUri,
				sizeBytes: opts.sizeBytes,
			};
		}
	} catch {
		// Fall back to original sourceUri if copy fails
	}

	return {
		kind: opts.kind,
		name: opts.name,
		mimeType: opts.mimeType,
		localUri: opts.sourceUri,
		sizeBytes: opts.sizeBytes,
	};
}

export async function readAttachmentBase64(attachment: ChatAttachment | null | undefined): Promise<string | null> {
	if (!attachment?.localUri) return null;
	try {
		const info = await FileSystemLegacy.getInfoAsync(attachment.localUri);
		if (!info.exists) return null;
		return await FileSystemLegacy.readAsStringAsync(attachment.localUri, {
			encoding: FileSystemLegacy.EncodingType.Base64,
		});
	} catch {
		return null;
	}
}

export function parseAttachmentJson(raw: string | null | undefined): ChatAttachment | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as Partial<ChatAttachment>;
		if (!parsed || (parsed.kind !== "image" && parsed.kind !== "pdf")) return null;
		return {
			kind: parsed.kind,
			name: typeof parsed.name === "string" && parsed.name ? parsed.name : parsed.kind === "pdf" ? "document.pdf" : "image.jpg",
			mimeType: typeof parsed.mimeType === "string" && parsed.mimeType ? parsed.mimeType : parsed.kind === "pdf" ? "application/pdf" : "image/jpeg",
			localUri: typeof parsed.localUri === "string" ? parsed.localUri : undefined,
			sizeBytes: typeof parsed.sizeBytes === "number" ? parsed.sizeBytes : undefined,
			storageId: typeof parsed.storageId === "string" ? parsed.storageId : undefined,
			remoteUrl: typeof parsed.remoteUrl === "string" ? parsed.remoteUrl : undefined,
			uploadStatus:
				parsed.uploadStatus === "local" ||
				parsed.uploadStatus === "uploading" ||
				parsed.uploadStatus === "uploaded" ||
				parsed.uploadStatus === "failed"
					? parsed.uploadStatus
					: undefined,
		};
	} catch {
		return null;
	}
}

export async function cacheDownloadedAttachment(
	remoteUrl: string,
	attachment: ChatAttachment,
): Promise<ChatAttachment> {
	await ensureDir();
	if (!FileSystemLegacy.documentDirectory) return attachment;
	const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
	const ext = safeExt(attachment.name, attachment.kind === "pdf" ? ".pdf" : ".jpg");
	const destUri = `${ATTACHMENTS_DIR}${id}${ext}`;
	const res = await FileSystemLegacy.downloadAsync(remoteUrl, destUri);
	if (res.status >= 200 && res.status < 300) {
		return {
			...attachment,
			localUri: res.uri,
			remoteUrl,
			uploadStatus: "uploaded",
		};
	}
	throw new Error(`Download failed (${res.status})`);
}
