package expo.modules.focusshield

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class ShieldConfigState(
    val enabled: Boolean,
    val lockDuringTimer: Boolean,
    val blockShortsReels: Boolean,
    val blockUnmappedBrowsers: Boolean,
    val strictMode: Boolean,
    val frictionMode: String,
    val unlockSentence: String,
    val blockedPackages: Set<String>,
    val blockedUrls: List<String>,
    val activeUntilMs: Long,
    val graceUntilMs: Long
)

object ShieldStore {
    private const val PREF_NAME = "prove_focus_shield_prefs"
    private const val KEY_CONFIG = "config_json"
    private const val KEY_GRACE_UNTIL = "grace_until_ms"
    private const val KEY_INTERCEPTS = "intercept_events_json"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun saveConfig(ctx: Context, jsonStr: String) {
        prefs(ctx).edit().putString(KEY_CONFIG, jsonStr).apply()
    }

    fun setActiveUntil(ctx: Context, activeUntilMs: Long, strictMode: Boolean) {
        val cur = loadConfig(ctx)
        val obj = JSONObject().apply {
            put("enabled", activeUntilMs > System.currentTimeMillis())
            put("lockDuringTimer", cur.lockDuringTimer)
            put("blockShortsReels", cur.blockShortsReels)
            put("blockUnmappedBrowsers", cur.blockUnmappedBrowsers)
            put("strictMode", strictMode)
            put("frictionMode", cur.frictionMode)
            put("unlockSentence", cur.unlockSentence)
            put("blockedPackages", JSONArray(cur.blockedPackages.toList()))
            put("blockedUrls", JSONArray(cur.blockedUrls))
            put("activeUntilMs", activeUntilMs)
        }
        prefs(ctx).edit().putString(KEY_CONFIG, obj.toString()).apply()
    }

    fun setGraceWindow(ctx: Context, durationMs: Long) {
        prefs(ctx).edit().putLong(KEY_GRACE_UNTIL, System.currentTimeMillis() + durationMs).apply()
    }

    fun loadConfig(ctx: Context): ShieldConfigState {
        val raw = prefs(ctx).getString(KEY_CONFIG, null)
        val grace = prefs(ctx).getLong(KEY_GRACE_UNTIL, 0L)
        if (raw.isNullOrBlank()) {
            return ShieldConfigState(
                enabled = false,
                lockDuringTimer = true,
                blockShortsReels = true,
                blockUnmappedBrowsers = false,
                strictMode = false,
                frictionMode = "typing",
                unlockSentence = "I am choosing temporary distraction over my long term mastery",
                blockedPackages = emptySet(),
                blockedUrls = emptyList(),
                activeUntilMs = 0L,
                graceUntilMs = grace
            )
        }
        return try {
            val obj = JSONObject(raw)
            val pkgs = mutableSetOf<String>()
            val pkgArr = obj.optJSONArray("blockedPackages")
            if (pkgArr != null) {
                for (i in 0 until pkgArr.length()) {
                    val v = pkgArr.optString(i).trim()
                    if (v.isNotEmpty()) pkgs.add(v)
                }
            }
            val urls = mutableListOf<String>()
            val urlArr = obj.optJSONArray("blockedUrls")
            if (urlArr != null) {
                for (i in 0 until urlArr.length()) {
                    val v = urlArr.optString(i).trim().lowercase()
                    if (v.isNotEmpty()) urls.add(v)
                }
            }
            ShieldConfigState(
                enabled = obj.optBoolean("enabled", false),
                lockDuringTimer = obj.optBoolean("lockDuringTimer", true),
                blockShortsReels = obj.optBoolean("blockShortsReels", true),
                blockUnmappedBrowsers = obj.optBoolean("blockUnmappedBrowsers", false),
                strictMode = obj.optBoolean("strictMode", false),
                frictionMode = obj.optString("frictionMode", "typing"),
                unlockSentence = obj.optString("unlockSentence", "I am choosing temporary distraction over my long term mastery"),
                blockedPackages = pkgs,
                blockedUrls = urls,
                activeUntilMs = obj.optLong("activeUntilMs", 0L),
                graceUntilMs = grace
            )
        } catch (_: Throwable) {
            ShieldConfigState(false, true, true, false, false, "typing", "I am choosing temporary distraction over my long term mastery", emptySet(), emptyList(), 0L, grace)
        }
    }

    fun isShieldActiveNow(cfg: ShieldConfigState): Boolean {
        val now = System.currentTimeMillis()
        if (cfg.graceUntilMs > now) return false
        return cfg.enabled || cfg.activeUntilMs > now
    }

    @Synchronized
    fun appendIntercept(ctx: Context, packageName: String, label: String, reason: String) {
        val raw = prefs(ctx).getString(KEY_INTERCEPTS, "[]")
        val arr = try { JSONArray(raw) } catch (_: Throwable) { JSONArray() }
        val ev = JSONObject().apply {
            put("id", "int_${System.currentTimeMillis()}_${(Math.random() * 10000).toInt()}")
            put("packageName", packageName)
            put("label", label)
            put("reason", reason)
            put("occurredAt", System.currentTimeMillis())
        }
        arr.put(ev)
        val trimmed = JSONArray()
        val start = maxOf(0, arr.length() - 250)
        for (i in start until arr.length()) trimmed.put(arr.get(i))
        prefs(ctx).edit().putString(KEY_INTERCEPTS, trimmed.toString()).apply()
    }

    @Synchronized
    fun readIntercepts(ctx: Context, sinceMs: Long): String {
        val raw = prefs(ctx).getString(KEY_INTERCEPTS, "[]")
        val arr = try { JSONArray(raw) } catch (_: Throwable) { return "[]" }
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            if (item.optLong("occurredAt", 0L) >= sinceMs) out.put(item)
        }
        return out.toString()
    }

    @Synchronized
    fun clearIntercepts(ctx: Context) {
        prefs(ctx).edit().putString(KEY_INTERCEPTS, "[]").apply()
    }
}
