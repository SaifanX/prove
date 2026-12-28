import { NextResponse } from "next/server";
import { COMPANION_COOKIE_NAME, readSettingsRecord, redeemPairingCode } from "@/src/server";

export const dynamic = "force-dynamic";

function corsHeaders(request: Request): HeadersInit {
	const origin = request.headers.get("origin") ?? "*";
	return {
		"Access-Control-Allow-Origin": origin,
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-learnharness-companion",
		"Cache-Control": "no-store",
	};
}

export async function OPTIONS(request: Request) {
	return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: Request) {
	if (readSettingsRecord()?.companion?.enabled !== true) {
		return NextResponse.json(
			{ error: "Companion access is disabled on the desktop app." },
			{ status: 403, headers: corsHeaders(request) },
		);
	}
	const body = (await request.json().catch(() => null)) as { code?: unknown; deviceName?: unknown } | null;
	if (!body || typeof body.code !== "string" || !body.code.trim()) {
		return NextResponse.json({ error: "Pairing code is required." }, { status: 400, headers: corsHeaders(request) });
	}
	const paired = redeemPairingCode(body.code, typeof body.deviceName === "string" ? body.deviceName : undefined);
	if (!paired) {
		return NextResponse.json({ error: "Invalid or expired pairing code." }, { status: 401, headers: corsHeaders(request) });
	}
	const response = NextResponse.json(paired, { headers: corsHeaders(request) });
	response.cookies.set(COMPANION_COOKIE_NAME, paired.token, {
		httpOnly: true,
		sameSite: "lax",
		path: "/",
		maxAge: 60 * 60 * 24 * 365,
	});
	return response;
}
