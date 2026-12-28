import { COMPANION_DEFAULT_PORT } from "@/src/core";
import { createPairingCode, extractCompanionToken, readSettingsRecord } from "@/src/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
	if (extractCompanionToken(request.headers)) {
		return Response.json({ error: "Pairing codes can only be created from the desktop host." }, { status: 403 });
	}
	const companion = readSettingsRecord()?.companion;
	const port = companion?.port ?? COMPANION_DEFAULT_PORT;
	const pairing = createPairingCode(port, companion?.publicUrl);
	return Response.json(pairing, { headers: { "Cache-Control": "no-store" } });
}
