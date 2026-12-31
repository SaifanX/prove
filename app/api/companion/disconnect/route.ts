import { NextResponse } from "next/server";
import { extractCompanionToken, markCompanionDisconnected } from "@/src/server";

export const dynamic = "force-dynamic";

function corsHeaders(request: Request): HeadersInit {
	return {
		"Access-Control-Allow-Origin": request.headers.get("origin") ?? "*",
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-learnharness-companion",
		"Cache-Control": "no-store",
	};
}

export async function OPTIONS(request: Request) {
	return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: Request) {
	const token = extractCompanionToken(request.headers);
	const disconnected = token ? markCompanionDisconnected(token) : false;
	return NextResponse.json({ ok: true, disconnected }, { headers: corsHeaders(request) });
}
