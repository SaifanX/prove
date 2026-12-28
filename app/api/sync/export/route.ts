import { NextRequest, NextResponse } from "next/server";
import { exportSyncBundle, extractCompanionToken, readSettingsRecord, verifyCompanionToken } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function corsHeaders(req: Request): HeadersInit {
	return {
		"Access-Control-Allow-Origin": req.headers.get("origin") ?? "*",
		"Access-Control-Allow-Methods": "GET, OPTIONS",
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

export function GET(req: NextRequest) {
	if (!isAuthorized(req)) {
		return NextResponse.json({ error: "Pair this device in Settings → Mobile first." }, { status: 401, headers: corsHeaders(req) });
	}
	const since = req.nextUrl.searchParams.get("since") ?? undefined;
	return NextResponse.json(exportSyncBundle(since), { headers: corsHeaders(req) });
}
