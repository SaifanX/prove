import { NextResponse } from "next/server";
import { readStudySummary } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
	return NextResponse.json(readStudySummary(), {
		headers: { "Cache-Control": "no-store" },
	});
}
