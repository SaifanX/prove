import { extractCompanionToken, revokeCompanionDevice } from "@/src/server";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
	if (extractCompanionToken(request.headers)) {
		return Response.json({ error: "Devices can only be revoked from the desktop host." }, { status: 403 });
	}
	const { id } = await ctx.params;
	if (!revokeCompanionDevice(id)) {
		return Response.json({ error: "Device not found" }, { status: 404 });
	}
	return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
