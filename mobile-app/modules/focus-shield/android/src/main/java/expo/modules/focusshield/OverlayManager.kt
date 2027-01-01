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
import android.widget.TextView

object OverlayManager {
    private var overlayView: View? = null
    private var windowManager: WindowManager? = null
    private val mainHandler = Handler(Looper.getMainLooper())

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

            val countdownView = view.findViewById<TextView>(R.id.shield_countdown)
            val remainingMs = cfg.activeUntilMs - System.currentTimeMillis()
            if (remainingMs > 0) {
                val mins = maxOf(1, ((remainingMs + 59_999L) / 60_000L).toInt())
                countdownView.text = "${mins}m remaining in Focus Lock"
                countdownView.visibility = View.VISIBLE
            } else {
                countdownView.visibility = View.GONE
            }

            val frictionBox = view.findViewById<LinearLayout>(R.id.shield_friction_box)
            val frictionPrompt = view.findViewById<TextView>(R.id.shield_friction_prompt)
            val frictionInput = view.findViewById<EditText>(R.id.shield_friction_input)
            val returnBtn = view.findViewById<Button>(R.id.shield_return_btn)

            val showTypingGate = cfg.frictionMode == "typing" && !cfg.strictMode
            if (showTypingGate) {
                frictionBox.visibility = View.VISIBLE
                val targetPhrase = cfg.unlockSentence.trim()
                frictionPrompt.text = "Type to unlock 5m grace:\n\"$targetPhrase\""

                val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                frictionInput.setOnFocusChangeListener { _, hasFocus ->
                    if (hasFocus) cm?.setPrimaryClip(ClipData.newPlainText("", ""))
                }
                frictionInput.addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: Editable?) {
                        val typed = s?.toString() ?: ""
                        if (typed.isEmpty()) return
                        if (!targetPhrase.startsWith(typed)) {
                            s?.clear()
                            return
                        }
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

            val flags = if (showTypingGate) {
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM
            } else {
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            }

            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType,
                flags,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.CENTER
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
