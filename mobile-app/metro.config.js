const fs = require("fs");
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

// On Windows + Node 24 inside OneDrive, readdir({ withFileTypes: true }) marks
// cloud-backed reparse-point files as isSymbolicLink() === true even when
// lstat().isSymbolicLink() === false, crashing Metro with EINVAL readlink.
if (process.platform === "win32") {
	const origIsSym = fs.Dirent.prototype.isSymbolicLink;
	fs.Dirent.prototype.isSymbolicLink = function isSymbolicLinkFixed() {
		if (!origIsSym.call(this)) return false;
		const dir = this.parentPath || this.path;
		if (!dir || !this.name) return true;
		try {
			return fs.lstatSync(path.join(dir, this.name)).isSymbolicLink();
		} catch {
			return true;
		}
	};
}

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

config.resolver = config.resolver || {};
config.resolver.blockList = [/[/\\]tests[/\\].*/];

module.exports = config;
