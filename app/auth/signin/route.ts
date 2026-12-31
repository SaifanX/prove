import { auth } from "@/src/lib/serverAuth";

interface RateBucket {
	count: number;
	resetAt: number;
}

const g = globalThis as typeof globalThis & { __lhAuthRateLimits?: Map<string, RateBucket> };
const buckets = (g.__lhAuthRateLimits ??= new Map<string, RateBucket>());

function clientKey(request: Request): string {
	const xff = request.headers.get("x-forwarded-for");
	if (xff) return xff.split(",")[0]!.trim();
	const realIp = request.headers.get("x-real-ip");
	if (realIp) return realIp.trim();
	return request.headers.get("host") ?? "local";
}

function checkRateLimit(key: string, maxRequests: number, windowMs: number): number | null {
	const now = Date.now();
	if (buckets.size > 2000) {
		for (const [k, b] of buckets) {
			if (b.resetAt <= now) buckets.delete(k);
		}
	}
	const entry = buckets.get(key);
	if (!entry || entry.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		return null;
	}
	entry.count += 1;
	if (entry.count > maxRequests) {
		return Math.max(1000, entry.resetAt - now);
	}
	return null;
}

export async function POST(request: Request) {
	const cloned = request.clone();
	const body = (await cloned.json().catch(() => null)) as { path?: unknown } | null;
	const fnPath = typeof body?.path === "string" ? body.path : "";
	const isSignUp = fnPath.includes("signUp");
	const ip = clientKey(request);

	const retryAfterMs = isSignUp
		? checkRateLimit(`signup:${ip}`, 5, 10 * 60 * 1000)
		: checkRateLimit(`signin:${ip}`, 15, 5 * 60 * 1000);

	if (retryAfterMs !== null) {
		return Response.json(
			{
				status: "error",
				userError: {
					error: "RATE_LIMITED",
					retryAfterMs,
				},
			},
			{
				status: 429,
				headers: {
					"Retry-After": String(Math.ceil(retryAfterMs / 1000)),
					"Cache-Control": "no-store",
				},
			},
		);
	}

	return auth.convexProxyHandler(request);
}
