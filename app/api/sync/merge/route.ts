import { NextRequest, NextResponse } from "next/server";
import { isValidSyncBundle } from "@/src/core";
import { extractCompanionToken, mergeSyncBundle, readSettingsRecord, verifyCompanionToken } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function corsHeaders(req: Request): HeadersInit {
	return {
		"Access-Control-Allow-Origin": req.headers.get("origin") ?? "*",
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-learnharness-companion",
		"Cache-Control": "no-store",
	};
}

function isAuthorized(req: NextRequest): boolean {
	if (readSettingsRecord()?.companion?.enabled === true) {
		const token = extractCompanionToken(req.headers);
		if (token && verifyCompanionToken(token)) return true;
	}
	const host = (req.headers.get("host") ?? "").toLowerCase();
	if (host.startsWith("localhost") || host.startsWith("127.0.0.1") || host.startsWith("[::1]")) {
		return true;
	}
	return false;
}

export function OPTIONS(req: NextRequest) {
	return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export async function POST(req: NextRequest) {
	if (!isAuthorized(req)) {
		return NextResponse.json({ error: "Pair this device in Settings → Mobile first." }, { status: 401, headers: corsHeaders(req) });
	}
	const body = (await req.json().catch(() => null)) as unknown;
	if (!isValidSyncBundle(body)) {
		return NextResponse.json({ error: "Invalid sync bundle payload." }, { status: 400, headers: corsHeaders(req) });
	}
	return NextResponse.json(mergeSyncBundle(body), { headers: corsHeaders(req) });
}
