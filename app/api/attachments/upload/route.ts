import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../../../config.ts";
import { quoteFilePath } from "@/src/core";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function sanitizeFilename(name: string): string {
	const base = path.basename(name).replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, "_").trim();
	return base.slice(0, 120) || "attachment";
}

export async function POST(request: Request) {
	const form = await request.formData().catch(() => null);
	if (!form) {
		return Response.json({ error: "Expected multipart form data." }, { status: 400 });
	}
	const files = form.getAll("file").filter((v): v is File => v instanceof File);
	if (files.length === 0) {
		return Response.json({ error: "No file provided." }, { status: 400 });
	}
	let total = 0;
	for (const file of files) {
		total += file.size;
		if (total > MAX_UPLOAD_BYTES) {
			return Response.json({ error: "Total upload size exceeds 25 MiB." }, { status: 413 });
		}
	}

	const batchDir = path.join(/* turbopackIgnore: true */ PATHS.data, "uploads", `${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`);
	fs.mkdirSync(batchDir, { recursive: true });
	const paths: string[] = [];
	const chips: string[] = [];
	for (const file of files) {
		const safeName = sanitizeFilename(file.name);
		const target = path.join(/* turbopackIgnore: true */ batchDir, safeName);
		const bytes = Buffer.from(await file.arrayBuffer());
		fs.writeFileSync(target, bytes);
		paths.push(target);
		chips.push(quoteFilePath(target));
	}
	return Response.json({ paths, chips }, { headers: { "Cache-Control": "no-store" } });
}
