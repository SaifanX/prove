"use strict";

const { createHash, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const DESKTOP_HEADER = "x-learnharness-desktop";
const COMPANION_COOKIE = "lh_companion";

function sha256Hex(value) {
	return createHash("sha256").update(value).digest("hex");
}

function createCompanionTokenVerifier(dataDir) {
	const file = path.join(dataDir, "companion-devices.json");
	let cachedMtime = -1;
	let cachedSize = -1;
	let cachedHashes = [];

	function loadHashes() {
		try {
			const stat = fs.statSync(file);
			if (stat.mtimeMs === cachedMtime && stat.size === cachedSize) return cachedHashes;
			const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
			cachedMtime = stat.mtimeMs;
			cachedSize = stat.size;
			cachedHashes = Array.isArray(parsed?.devices)
				? parsed.devices
						.map((d) => (typeof d?.tokenHash === "string" ? Buffer.from(d.tokenHash, "utf8") : null))
						.filter(Boolean)
				: [];
			return cachedHashes;
		} catch {
			cachedMtime = -1;
			cachedSize = -1;
			cachedHashes = [];
			return cachedHashes;
		}
	}

	return function isAuthorized(req) {
		const token = extractToken(req.headers);
		if (!token || !token.startsWith("lh_cmp_")) return false;
		const hashes = loadHashes();
		if (hashes.length === 0) return false;
		const candidate = Buffer.from(sha256Hex(token), "utf8");
		return hashes.some((stored) => stored.length === candidate.length && timingSafeEqual(stored, candidate));
	};
}

function extractToken(headers) {
	const auth = headers["authorization"];
	if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
		const token = auth.slice(7).trim();
		if (token) return token;
	}
	const direct = headers["x-learnharness-companion"];
	if (typeof direct === "string" && direct.trim()) return direct.trim();
	const cookie = headers["cookie"];
	if (typeof cookie === "string") {
		for (const part of cookie.split(";")) {
			const eq = part.indexOf("=");
			if (eq === -1) continue;
			if (part.slice(0, eq).trim() === COMPANION_COOKIE) {
				try {
					return decodeURIComponent(part.slice(eq + 1).trim());
				} catch {
					return part.slice(eq + 1).trim();
				}
			}
		}
	}
	return null;
}

function isPublicPath(pathname, method) {
	if (pathname === "/companion/connect" && (method === "GET" || method === "HEAD")) return true;
	if (pathname === "/api/companion/ping" && (method === "GET" || method === "OPTIONS")) return true;
	if (pathname === "/api/companion/pair" && (method === "POST" || method === "OPTIONS")) return true;
	if (pathname === "/api/companion/session" && (method === "POST" || method === "GET")) return true;
	if ((method === "GET" || method === "HEAD") && (pathname.startsWith("/_next/") || pathname === "/icon.svg" || pathname === "/favicon.ico")) {
		return true;
	}
	return false;
}

function readCompanionSettings(dataDir) {
	try {
		const raw = JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8"));
		const companion = raw?.companion;
		const enabled = companion?.enabled === true;
		const port =
			typeof companion?.port === "number" && Number.isInteger(companion.port) && companion.port >= 1024 && companion.port <= 65535
				? companion.port
				: 3456;
		return { enabled, port };
	} catch {
		return { enabled: false, port: 3456 };
	}
}

function createCompanionProxyManager({ targetOrigin, dataDir, desktopSecret, log }) {
	const target = new URL(targetOrigin);
	const isAuthorized = createCompanionTokenVerifier(dataDir);
	let server = null;
	let currentPort = null;

	function stop() {
		if (!server) return Promise.resolve();
		const closing = server;
		server = null;
		currentPort = null;
		return new Promise((resolve) => closing.close(() => resolve()));
	}

	async function sync() {
		const { enabled, port } = readCompanionSettings(dataDir);
		if (!enabled) {
			if (server) {
				await stop();
				log("companion proxy: stopped");
			}
			return { enabled: false, port };
		}
		if (server && currentPort === port) return { enabled: true, port };
		await stop();

		const nextServer = http.createServer((req, res) => {
			const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
			const method = (req.method || "GET").toUpperCase();
			const publicRoute = isPublicPath(url.pathname, method);
			const authed = isAuthorized(req);

			if (!publicRoute && !authed) {
				if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
					res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
					res.end(JSON.stringify({ error: "Companion authentication required." }));
					return;
				}
				res.writeHead(302, { Location: "/companion/connect", "Cache-Control": "no-store" });
				res.end();
				return;
			}

			const headers = { ...req.headers };
			for (const name of Object.keys(headers)) {
				if (name.toLowerCase() === DESKTOP_HEADER) delete headers[name];
			}
			headers.host = target.host;
			if (desktopSecret) headers[DESKTOP_HEADER] = desktopSecret;

			const proxyReq = http.request(
				{
					hostname: target.hostname,
					port: Number(target.port),
					path: req.url,
					method,
					headers,
				},
				(proxyRes) => {
					res.writeHead(proxyRes.statusCode || 502, {
						...proxyRes.headers,
						"x-accel-buffering": "no",
					});
					proxyRes.pipe(res);
				},
			);
			proxyReq.on("error", (err) => {
				if (!res.headersSent) {
					res.writeHead(502, { "Content-Type": "application/json" });
					res.end(JSON.stringify({ error: `Companion proxy error: ${err.message}` }));
				} else {
					res.end();
				}
			});
			req.pipe(proxyReq);
		});

		nextServer.on("upgrade", (req, socket, head) => {
			if (!isAuthorized(req)) {
				socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
				socket.destroy();
				return;
			}
			const upstream = net.connect(Number(target.port), target.hostname, () => {
				const hdrLines = [`${req.method || "GET"} ${req.url || "/"} HTTP/${req.httpVersion || "1.1"}`];
				for (const [k, v] of Object.entries(req.headers)) {
					if (k.toLowerCase() === DESKTOP_HEADER) continue;
					const key = k.toLowerCase() === "host" ? "host" : k;
					const val = k.toLowerCase() === "host" ? target.host : v;
					if (Array.isArray(val)) {
						for (const item of val) hdrLines.push(`${key}: ${item}`);
					} else if (val !== undefined) {
						hdrLines.push(`${key}: ${val}`);
					}
				}
				if (desktopSecret) hdrLines.push(`${DESKTOP_HEADER}: ${desktopSecret}`);
				upstream.write(`${hdrLines.join("\r\n")}\r\n\r\n`);
				if (head && head.length) upstream.write(head);
				upstream.pipe(socket);
				socket.pipe(upstream);
			});
			upstream.on("error", () => socket.destroy());
			socket.on("error", () => upstream.destroy());
		});

		await new Promise((resolve, reject) => {
			nextServer.once("error", reject);
			nextServer.listen(port, "0.0.0.0", () => {
				nextServer.removeListener("error", reject);
				resolve();
			});
		});
		server = nextServer;
		currentPort = port;
		log(`companion proxy: listening on 0.0.0.0:${port} -> ${targetOrigin}`);
		return { enabled: true, port };
	}

	return { sync, stop };
}

module.exports = { createCompanionProxyManager, readCompanionSettings };
