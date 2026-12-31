import { NextResponse } from "next/server";
import { COMPANION_COOKIE_NAME, extractCompanionToken, readSettingsRecord, verifyCompanionToken } from "@/src/server";

export const dynamic = "force-dynamic";

function corsHeaders(request: Request): HeadersInit {
	return {
		"Access-Control-Allow-Origin": request.headers.get("origin") ?? "*",
		"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-learnharness-companion",
		"Cache-Control": "no-store",
	};
}

export async function OPTIONS(request: Request) {
	return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request: Request) {
	if (readSettingsRecord()?.companion?.enabled !== true) {
		return NextResponse.json({ ok: false, error: "Companion access is disabled." }, { status: 403, headers: corsHeaders(request) });
	}
	const token = extractCompanionToken(request.headers);
	const device = token ? verifyCompanionToken(token, { forceTouch: true }) : null;
	if (!device) {
		return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: corsHeaders(request) });
	}
	return NextResponse.json({ ok: true, device }, { headers: corsHeaders(request) });
}

export async function POST(request: Request) {
	if (readSettingsRecord()?.companion?.enabled !== true) {
		return NextResponse.json({ ok: false, error: "Companion access is disabled." }, { status: 403, headers: corsHeaders(request) });
	}
	const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
	const token = (typeof body?.token === "string" ? body.token.trim() : null) ?? extractCompanionToken(request.headers);
	const device = token ? verifyCompanionToken(token, { forceTouch: true }) : null;
	if (!token || !device) {
		return NextResponse.json({ ok: false, error: "Invalid or revoked companion token." }, { status: 401, headers: corsHeaders(request) });
	}
	const response = NextResponse.json({ ok: true, device }, { headers: corsHeaders(request) });
	response.cookies.set(COMPANION_COOKIE_NAME, token, {
		httpOnly: true,
		sameSite: "lax",
		path: "/",
		maxAge: 60 * 60 * 24 * 365,
	});
	return response;
}
