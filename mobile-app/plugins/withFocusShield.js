const { withAndroidManifest } = require("@expo/config-plugins");

const FOCUS_PERMISSIONS = [
	"android.permission.SYSTEM_ALERT_WINDOW",
	"android.permission.PACKAGE_USAGE_STATS",
	"android.permission.FOREGROUND_SERVICE",
	"android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
	"android.permission.QUERY_ALL_PACKAGES",
];

module.exports = function withFocusShield(config) {
	return withAndroidManifest(config, (cfg) => {
		const manifest = cfg.modResults;
		manifest.manifest["uses-permission"] = manifest.manifest["uses-permission"] || [];
		const existing = new Set(
			manifest.manifest["uses-permission"]
				.map((p) => p.$?.["android:name"])
				.filter(Boolean),
		);
		for (const perm of FOCUS_PERMISSIONS) {
			if (!existing.has(perm)) {
				manifest.manifest["uses-permission"].push({
					$: { "android:name": perm },
				});
			}
		}
		return cfg;
	});
};
