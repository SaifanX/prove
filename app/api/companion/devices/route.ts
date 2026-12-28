import { COMPANION_DEFAULT_PORT } from "@/src/core";
import { detectCompanionUrls, extractCompanionToken, listCompanionDevices, readSettingsRecord } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	if (extractCompanionToken(request.headers)) {
		return Response.json({ error: "Device list can only be managed from the desktop host." }, { status: 403 });
	}
	const companion = readSettingsRecord()?.companion;
	const port = companion?.port ?? COMPANION_DEFAULT_PORT;
	return Response.json(
		{
			enabled: companion?.enabled === true,
			port,
			publicUrl: companion?.publicUrl ?? "",
			urls: detectCompanionUrls(port, companion?.publicUrl),
			devices: listCompanionDevices(),
		},
		{ headers: { "Cache-Control": "no-store" } },
	);
}
