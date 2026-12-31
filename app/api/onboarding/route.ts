import { NextResponse } from "next/server";
import { readDesktopOnboarding, writeDesktopOnboarding } from "@/src/server";

export async function GET() {
	return NextResponse.json(readDesktopOnboarding());
}

export async function POST(req: Request) {
	const body = (await req.json().catch(() => ({}))) as {
		completed?: boolean;
		currentStep?: number;
		goals?: string[];
		firstTopicId?: string;
	};
	const saved = writeDesktopOnboarding({
		...(typeof body.completed === "boolean" ? { completed: body.completed } : {}),
		...(typeof body.currentStep === "number" ? { currentStep: body.currentStep } : {}),
		...(Array.isArray(body.goals) ? { goals: body.goals.filter((g): g is string => typeof g === "string") } : {}),
		...(typeof body.firstTopicId === "string" ? { firstTopicId: body.firstTopicId } : {}),
	});
	return NextResponse.json(saved);
}
