package expo.modules.focusshield

import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

class FocusShieldModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("FocusShield")

        Function("syncConfig") { configJson: String ->
            val ctx = appContext.reactContext ?: return@Function false
            ShieldStore.saveConfig(ctx, configJson)
            true
        }

        Function("setFocusLock") { activeUntilMs: Double, strictMode: Boolean ->
            val ctx = appContext.reactContext ?: return@Function false
            ShieldStore.setActiveUntil(ctx, activeUntilMs.toLong(), strictMode)
            true
        }

        Function("clearFocusLock") {
            val ctx = appContext.reactContext ?: return@Function false
            ShieldStore.setActiveUntil(ctx, 0L, false)
            OverlayManager.dismiss()
            true
        }

        Function("getPermissionStatuses") {
            val ctx = appContext.reactContext ?: return@Function mapOf(
                "accessibility" to false,
                "overlay" to false,
                "usageStats" to false,
                "batteryUnrestricted" to false
            )
            mapOf(
                "accessibility" to isAccessibilityEnabled(ctx),
                "overlay" to Settings.canDrawOverlays(ctx),
                "usageStats" to hasUsageStatsPermission(ctx),
                "batteryUnrestricted" to isBatteryUnrestricted(ctx)
            )
        }

        Function("openPermissionSettings") { type: String ->
            val ctx = appContext.reactContext ?: return@Function false
            val intent = when (type) {
                "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}"))
                "usageStats" -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
                "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}"))
                else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
            }.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return@Function try {
                ctx.startActivity(intent)
                true
            } catch (_: Throwable) {
                false
            }
        }

        AsyncFunction("getInstalledApps") {
            val ctx = appContext.reactContext ?: return@AsyncFunction "[]"
            val pm = ctx.packageManager
            val apps = pm.getInstalledApplications(0)
                .filter { (it.flags and ApplicationInfo.FLAG_SYSTEM) == 0 || pm.getLaunchIntentForPackage(it.packageName) != null }
                .filter { it.packageName != ctx.packageName }
                .map { app ->
                    JSONObject().apply {
                        put("packageName", app.packageName)
                        put("label", pm.getApplicationLabel(app).toString())
                    }
                }
                .sortedBy { it.optString("label").lowercase() }
            JSONArray(apps).toString()
        }

        AsyncFunction("getAppUsageToday") {
            val ctx = appContext.reactContext ?: return@AsyncFunction "[]"
            if (!hasUsageStatsPermission(ctx)) return@AsyncFunction "[]"
            val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val end = System.currentTimeMillis()
            val start = end - 24 * 60 * 60 * 1000L
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end) ?: emptyList()
            val pm = ctx.packageManager
            val byPkg = mutableMapOf<String, Long>()
            for (s in stats) {
                if (s.totalTimeInForeground > 60_000L && s.packageName != ctx.packageName) {
                    byPkg[s.packageName] = (byPkg[s.packageName] ?: 0L) + s.totalTimeInForeground
                }
            }
            val list = byPkg.entries
                .sortedByDescending { it.value }
                .take(8)
                .map { (pkg, ms) ->
                    val label = try {
                        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
                    } catch (_: Throwable) { pkg }
                    JSONObject().apply {
                        put("packageName", pkg)
                        put("label", label)
                        put("minutesToday", (ms / 60_000L).toInt())
                    }
                }
            JSONArray(list).toString()
        }

        Function("getInterceptEvents") { sinceMs: Double ->
            val ctx = appContext.reactContext ?: return@Function "[]"
            ShieldStore.readIntercepts(ctx, sinceMs.toLong())
        }

        Function("clearInterceptEvents") {
            val ctx = appContext.reactContext ?: return@Function false
            ShieldStore.clearIntercepts(ctx)
            true
        }
    }

    private fun isAccessibilityEnabled(ctx: Context): Boolean {
        val expected = ComponentName(ctx, FocusAccessibilityService::class.java).flattenToString()
        val enabled = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return enabled.split(":").any { it.equals(expected, ignoreCase = true) }
    }

    private fun hasUsageStatsPermission(ctx: Context): Boolean {
        val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), ctx.packageName)
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), ctx.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    private fun isBatteryUnrestricted(ctx: Context): Boolean {
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }
}
