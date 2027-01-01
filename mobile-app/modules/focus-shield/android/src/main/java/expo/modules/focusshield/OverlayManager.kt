package expo.modules.focusshield

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

object OverlayManager {
    private var overlayView: View? = null
    private var windowManager: WindowManager? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var tickerRunnable: Runnable? = null

    private fun formatRemaining(ms: Long): String {
        val totalSec = maxOf(0L, (ms + 999L) / 1000L)
        val mins = totalSec / 60L
        val secs = totalSec % 60L
        return String.format("%02d:%02d", mins, secs)
    }

    fun show(
        ctx: Context,
        titleText: String,
        subtitleText: String,
        cfg: ShieldConfigState,
        onReturnToApp: () -> Unit
    ) {
        mainHandler.post {
            if (overlayView != null) return@post
            if (!Settings.canDrawOverlays(ctx)) {
                onReturnToApp()
                return@post
            }

            val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            windowManager = wm
            val view = LayoutInflater.from(ctx).inflate(R.layout.layout_shield_overlay, null)

            view.findViewById<TextView>(R.id.shield_title).text = titleText
            view.findViewById<TextView>(R.id.shield_subtitle).text = subtitleText

            val interceptBadge = view.findViewById<TextView>(R.id.shield_intercept_badge)
            val todayCount = try {
                val cal = java.util.Calendar.getInstance().apply {
                    set(java.util.Calendar.HOUR_OF_DAY, 0)
                    set(java.util.Calendar.MINUTE, 0)
                    set(java.util.Calendar.SECOND, 0)
                    set(java.util.Calendar.MILLISECOND, 0)
                }
                org.json.JSONArray(ShieldStore.readIntercepts(ctx, cal.timeInMillis)).length()
            } catch (_: Throwable) {
                0
            }
            interceptBadge.text = if (todayCount > 0) "Intercept #$todayCount today" else "Intercepted"

            val countdownView = view.findViewById<TextView>(R.id.shield_countdown)
            val progressBar = view.findViewById<ProgressBar>(R.id.shield_progress)
            val totalSpanMs = maxOf(1L, cfg.activeUntilMs - System.currentTimeMillis())

            val tick = object : Runnable {
                override fun run() {
                    val leftMs = cfg.activeUntilMs - System.currentTimeMillis()
                    if (leftMs <= 0L) {
                        countdownView.text = "00:00"
                        progressBar.progress = 0
                        dismiss()
                        return
                    }
                    countdownView.text = formatRemaining(leftMs)
                    val pct = ((leftMs.toDouble() / totalSpanMs.toDouble()) * 100.0).toInt().coerceIn(0, 100)
                    progressBar.progress = pct
                    mainHandler.postDelayed(this, 1000L)
                }
            }
            if (cfg.activeUntilMs > System.currentTimeMillis()) {
                countdownView.visibility = View.VISIBLE
                progressBar.visibility = View.VISIBLE
                tickerRunnable = tick
                tick.run()
            } else {
                countdownView.visibility = View.GONE
                progressBar.visibility = View.GONE
            }

            val frictionBox = view.findViewById<LinearLayout>(R.id.shield_friction_box)
            val frictionPrompt = view.findViewById<TextView>(R.id.shield_friction_prompt)
            val frictionInput = view.findViewById<EditText>(R.id.shield_friction_input)
            val frictionCount = view.findViewById<TextView>(R.id.shield_friction_count)
            val returnBtn = view.findViewById<Button>(R.id.shield_return_btn)

            val showTypingGate = cfg.frictionMode == "typing" && !cfg.strictMode
            if (showTypingGate) {
                frictionBox.visibility = View.VISIBLE
                val targetPhrase = cfg.unlockSentence.trim()
                frictionPrompt.text = "Type to unlock 5m grace:\n\"$targetPhrase\""
                frictionCount.text = "0 / ${targetPhrase.length}"

                val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                frictionInput.setOnFocusChangeListener { _, hasFocus ->
                    if (hasFocus) cm?.setPrimaryClip(ClipData.newPlainText("", ""))
                }
                frictionInput.addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: Editable?) {
                        val typed = s?.toString() ?: ""
                        if (typed.isEmpty()) {
                            frictionCount.text = "0 / ${targetPhrase.length}"
                            return
                        }
                        if (!targetPhrase.startsWith(typed)) {
                            s?.clear()
                            frictionCount.text = "0 / ${targetPhrase.length}"
                            return
                        }
                        frictionCount.text = "${typed.length} / ${targetPhrase.length}"
                        if (typed == targetPhrase) {
                            ShieldStore.setGraceWindow(ctx, 5 * 60_000L)
                            dismiss()
                        }
                    }
                })
            } else {
                frictionBox.visibility = View.GONE
            }

            returnBtn.setOnClickListener {
                dismiss()
                onReturnToApp()
                val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
                if (launch != null) ctx.startActivity(launch)
            }

            view.setOnKeyListener { _, keyCode, _ ->
                keyCode == KeyEvent.KEYCODE_BACK
            }

            val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }

            // Do NOT set FLAG_ALT_FOCUSABLE_IM or FLAG_NOT_FOCUSABLE when typing gate is active
            // so the Android soft keyboard receives focus normally.
            val flags = if (showTypingGate) {
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
            } else {
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            }

            @Suppress("DEPRECATION")
            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType,
                flags,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.CENTER
                if (showTypingGate) {
                    softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                }
            }

            try {
                wm.addView(view, params)
                overlayView = view
            } catch (_: Throwable) {
                overlayView = null
            }
        }
    }

    fun dismiss() {
        mainHandler.post {
            tickerRunnable?.let { mainHandler.removeCallbacks(it) }
            tickerRunnable = null
            val view = overlayView ?: return@post
            try {
                windowManager?.removeViewImmediate(view)
            } catch (_: Throwable) {
            } finally {
                overlayView = null
            }
        }
    }
}
