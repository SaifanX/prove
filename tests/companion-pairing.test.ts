import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-companion-test-"));
process.env.LH_DATA_DIR = tempDir;

const { createPairingCode, redeemPairingCode, verifyCompanionToken, listCompanionDevices, revokeCompanionDevice, COMPANION_COOKIE_NAME } = await import("../src/server/companion.ts");
const { apiRequestRefusal } = await import("../src/server/desktop-access.ts");
const { parseCompanionSettingsBody } = await import("../src/server/settings-body.ts");
const { writeSettings } = await import("../src/store/settings.ts");

after(() => {
	fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("companion pairing and access control", () => {
	it("validates companion settings bodies", () => {
		assert.deepEqual(parseCompanionSettingsBody({ enabled: true, port: 3456, publicUrl: "https://my-pc.tailnet.ts.net/" }), {
			ok: true,
			settings: { enabled: true, port: 3456, publicUrl: "https://my-pc.tailnet.ts.net" },
		});
		assert.equal(parseCompanionSettingsBody({ port: 80 }).ok, false);
		assert.equal(parseCompanionSettingsBody({ publicUrl: "ftp://bad" }).ok, false);
	});

	it("pairs with a single-use code, authorizes requests when enabled, and revokes cleanly", () => {
		const secret = "a".repeat(64);
		const env = { LH_DESKTOP_SERVER: "1", LH_DESKTOP_API_SECRET: secret };

		const offer = createPairingCode(3456, "https://pc.tailnet.ts.net");
		assert.equal(offer.code.length, 6);
		assert.ok(offer.urls.includes("https://pc.tailnet.ts.net"));

		const paired = redeemPairingCode(offer.code.toLowerCase(), "Pixel 9");
		assert.ok(paired);
		assert.ok(paired.token.startsWith("lh_cmp_"));
		assert.equal(paired.device.name, "Pixel 9");

		// Single-use code cannot be redeemed twice.
		assert.equal(redeemPairingCode(offer.code), null);
		assert.ok(verifyCompanionToken(paired.token));
		assert.equal(listCompanionDevices().length, 1);

		// While companion access is disabled in settings, companion token is refused.
		writeSettings({ version: 1, companion: { enabled: false, port: 3456 } });
		const reqDisabled = new Request("http://192.168.1.50:3456/api/chats", {
			headers: { cookie: `${COMPANION_COOKIE_NAME}=${paired.token}` },
		});
		assert.ok(apiRequestRefusal(reqDisabled, env));

		// When companion access is enabled, paired token is accepted on desktop server.
		writeSettings({ version: 1, companion: { enabled: true, port: 3456 } });
		const reqCookie = new Request("http://192.168.1.50:3456/api/chats", {
			headers: { cookie: `${COMPANION_COOKIE_NAME}=${paired.token}` },
		});
		assert.equal(apiRequestRefusal(reqCookie, env), undefined);

		const reqBearer = new Request("http://pc.tailnet.ts.net/api/chats", {
			headers: { authorization: `Bearer ${paired.token}`, host: "pc.tailnet.ts.net" },
		});
		assert.equal(apiRequestRefusal(reqBearer, env), undefined);

		// Unpaired request without desktop secret is still refused.
		const reqAnon = new Request("http://192.168.1.50:3456/api/chats");
		assert.ok(apiRequestRefusal(reqAnon, env));

		// Revocation immediately invalidates the token.
		assert.equal(revokeCompanionDevice(paired.device.id), true);
		assert.equal(verifyCompanionToken(paired.token), null);
		assert.ok(apiRequestRefusal(reqCookie, env));
	});
});
