package expo.modules.focusshield

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class FocusAccessibilityService : AccessibilityService() {

    private var lastScanMs = 0L
    private var lastBlockedKey = ""
    private var lastBlockedAtMs = 0L

    private val mappedBrowsers = mapOf(
        "com.android.chrome" to "com.android.chrome:id/url_bar",
        "com.chrome.beta" to "com.chrome.beta:id/url_bar",
        "com.microsoft.emmx" to "com.microsoft.emmx:id/url_bar",
        "com.brave.browser" to "com.brave.browser:id/url_bar",
        "com.opera.browser" to "com.opera.browser:id/url_field",
        "org.mozilla.firefox" to "org.mozilla.firefox:id/mozac_browser_toolbar_url_view",
        "com.sec.android.app.sbrowser" to "com.sec.android.app.sbrowser:id/location_bar_edit_text"
    )

    private val unmappedBrowsers = setOf(
        "org.mozilla.focus",
        "com.duckduckgo.mobile.android",
        "com.opera.mini.native",
        "com.UCMobile.intl"
    )

    private val shortsViewIds = mapOf(
        "com.google.android.youtube" to listOf(
            "com.google.android.youtube:id/reel_recycler",
            "com.google.android.youtube:id/reel_watch_fragment_root"
        ),
        "com.instagram.android" to listOf(
            "com.instagram.android:id/clips_viewer_view_pager",
            "com.instagram.android:id/clips_video_container"
        ),
        "com.zhiliaoapp.musically" to listOf(
            "com.zhiliaoapp.musically:id/view_pager"
        ),
        "com.ss.android.ugc.trill" to listOf(
            "com.ss.android.ugc.trill:id/view_pager"
        ),
        "com.snapchat.android" to listOf(
            "com.snapchat.android:id/spotlight_feed_container"
        )
    )

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg == packageName) return

        val cfg = ShieldStore.loadConfig(applicationContext)
        if (!ShieldStore.isShieldActiveNow(cfg)) return

        // 1. Strict / Invincible Mode prevents Settings bypass & Play Store installs
        if (cfg.strictMode && (pkg == "com.android.settings" || pkg == "com.android.vending")) {
            triggerBlock(pkg, "Settings / Store Locked", "settings", "Settings & installs are locked while Focus Shield strict mode is active.", cfg)
            return
        }

        // 2. Whole-App Blacklist
        if (cfg.blockedPackages.contains(pkg)) {
            triggerBlock(pkg, appLabel(pkg), "app", "${appLabel(pkg)} is blocked while Focus Shield is active.", cfg)
            return
        }

        // 3. Unmapped Browsers Block
        if (cfg.blockUnmappedBrowsers && unmappedBrowsers.contains(pkg)) {
            triggerBlock(pkg, appLabel(pkg), "url", "Unfiltered browsers are blocked during Focus Shield.", cfg)
            return
        }

        val now = System.currentTimeMillis()
        if (now - lastScanMs < 180L) return
        lastScanMs = now

        val root = rootInActiveWindow ?: return

        // 4. Short-form Video Feed Guard (YouTube Shorts / IG Reels / Spotlight)
        if (cfg.blockShortsReels && shortsViewIds.containsKey(pkg)) {
            val markers = shortsViewIds[pkg] ?: emptyList()
            for (vid in markers) {
                val found = try { root.findAccessibilityNodeInfosByViewId(vid) } catch (_: Throwable) { null }
                if (!found.isNullOrEmpty()) {
                    triggerBlock(pkg, "${appLabel(pkg)} Short-Form", "shorts_reels", "Reels/Shorts blocked — search or DMs remain open.", cfg)
                    return
                }
            }
        }

        // 5. Mapped Browser URL Bar Guard
        if (cfg.blockedUrls.isNotEmpty() && mappedBrowsers.containsKey(pkg)) {
            val urlId = mappedBrowsers[pkg]!!
            val nodes = try { root.findAccessibilityNodeInfosByViewId(urlId) } catch (_: Throwable) { null }
            val urlText = nodes?.firstOrNull()?.text?.toString()?.lowercase()?.trim() ?: ""
            if (urlText.isNotEmpty()) {
                val matched = cfg.blockedUrls.firstOrNull { rule -> urlText.contains(rule) }
                if (matched != null) {
                    triggerBlock(pkg, matched, "url", "Blocked site ($matched) during Focus Shield.", cfg)
                }
            }
        }
    }

    private fun triggerBlock(pkg: String, label: String, reason: String, subtitle: String, cfg: ShieldConfigState) {
        val now = System.currentTimeMillis()
        val key = "$pkg:$reason"
        if (key == lastBlockedKey && now - lastBlockedAtMs < 1500L) return
        lastBlockedKey = key
        lastBlockedAtMs = now

        ShieldStore.appendIntercept(applicationContext, pkg, label, reason)
        OverlayManager.show(
            ctx = applicationContext,
            titleText = "Blocked: $label",
            subtitleText = subtitle,
            cfg = cfg
        ) {
            performGlobalAction(GLOBAL_ACTION_HOME)
        }
    }

    private fun appLabel(pkg: String): String {
        return try {
            val ai = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(ai).toString()
        } catch (_: Throwable) {
            pkg
        }
    }

    override fun onInterrupt() {}
}
