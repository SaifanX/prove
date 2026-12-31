import { NextResponse } from "next/server";
import { extractCompanionToken, readSettingsRecord, verifyCompanionToken } from "@/src/server";

export const dynamic = "force-dynamic";

function corsHeaders(request: Request): HeadersInit {
	const origin = request.headers.get("origin") ?? "*";
	return {
		"Access-Control-Allow-Origin": origin,
		"Access-Control-Allow-Methods": "GET, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-learnharness-companion",
		"Cache-Control": "no-store",
	};
}

export async function OPTIONS(request: Request) {
	return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request: Request) {
	const enabled = readSettingsRecord()?.companion?.enabled === true;
	if (!enabled) {
		return NextResponse.json(
			{ ok: false, error: "Companion access is disabled on the desktop app." },
			{ status: 403, headers: corsHeaders(request) },
		);
	}
	const token = extractCompanionToken(request.headers);
	const device = token ? verifyCompanionToken(token, { forceTouch: true }) : null;
	return NextResponse.json(
		{
			ok: true,
			name: "Prove",
			version: process.env.LH_VERSION ?? "",
			...(device ? { device } : {}),
		},
		{ headers: corsHeaders(request) },
	);
}
