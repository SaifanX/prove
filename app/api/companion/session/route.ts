import { NextResponse } from "next/server";
import { COMPANION_COOKIE_NAME, extractCompanionToken, readSettingsRecord, verifyCompanionToken } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	if (readSettingsRecord()?.companion?.enabled !== true) {
		return NextResponse.json({ ok: false, error: "Companion access is disabled." }, { status: 403 });
	}
	const token = extractCompanionToken(request.headers);
	const device = token ? verifyCompanionToken(token) : null;
	if (!device) {
		return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
	}
	return NextResponse.json({ ok: true, device }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
	if (readSettingsRecord()?.companion?.enabled !== true) {
		return NextResponse.json({ ok: false, error: "Companion access is disabled." }, { status: 403 });
	}
	const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
	const token = (typeof body?.token === "string" ? body.token.trim() : null) ?? extractCompanionToken(request.headers);
	const device = token ? verifyCompanionToken(token) : null;
	if (!token || !device) {
		return NextResponse.json({ ok: false, error: "Invalid or revoked companion token." }, { status: 401 });
	}
	const response = NextResponse.json({ ok: true, device }, { headers: { "Cache-Control": "no-store" } });
	response.cookies.set(COMPANION_COOKIE_NAME, token, {
		httpOnly: true,
		sameSite: "lax",
		path: "/",
		maxAge: 60 * 60 * 24 * 365,
	});
	return response;
}
