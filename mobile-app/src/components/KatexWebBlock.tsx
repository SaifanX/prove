import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { useTheme } from "../theme/themes";
import { KATEX_MIN_JS } from "./katex-inline";

/**
 * Fast-path classifier: only spawn an offline 292KB KaTeX WebView when a formula
 * actually requires 2D math typesetting (display blocks, stacked fractions, roots,
 * integrals, matrices, multi-character braced superscripts/subscripts).
 * Simple inline math ($x^2$, $\theta$, $0.2 < 0.3$) renders at 0ms in native <Text>.
 */
export function hasLatex(text: string): boolean {
	if (!text) return false;
	if (!text.includes("$") && !text.includes("\\")) return false;
	return (
		/\$\$[\s\S]+?\$\$/.test(text) ||
		/\\\[[\s\S]+?\\\]/.test(text) ||
		/\\(?:frac|dfrac|tfrac|sqrt|sum|int|iint|oint|prod|lim|binom|begin\{|matrix|pmatrix|bmatrix|cases|overline|underline|stackrel|vec|hat|bar)\b/.test(text) ||
		/(?:\^|_)\{[^}]{2,}\}/.test(text)
	);
}

/**
 * Auto-sizing offline KaTeX WebView block (renders real stacked fractions, roots, integrals,
 * matrices, and inline markdown cleanly via Chromium/WebKit MathML + KaTeX).
 */
export const KatexWebBlock = React.memo(function KatexWebBlock({
	content,
	displayMode = false,
	fontSize = 15,
	bold = false,
	muted = false,
	nonInteractive = false,
}: {
	content: string;
	displayMode?: boolean;
	fontSize?: number;
	bold?: boolean;
	muted?: boolean;
	nonInteractive?: boolean;
}) {
	const { theme } = useTheme();
	const [height, setHeight] = useState(displayMode ? 52 : Math.round(fontSize * 1.9));

	const html = useMemo(() => {
		const fg = muted ? theme.textMuted : theme.text;
		const codeFg = theme.code;
		const codeBg = theme.surface;
		const safeContent = JSON.stringify(content);
		return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    background: transparent;
    color: ${fg};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: ${fontSize}px;
    font-weight: ${bold ? 600 : 400};
    line-height: 1.55;
    overflow: hidden;
    ${displayMode ? "text-align: center;" : ""}
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.88em;
    color: ${codeFg};
    background: ${codeBg};
    padding: 1px 5px;
    border-radius: 4px;
  }
  math { font-size: 1.12em; }
  .math-display {
    display: block;
    overflow-x: auto;
    padding: 6px 2px;
    text-align: center;
  }
</style>
<script>${KATEX_MIN_JS}</script>
</head>
<body>
<div id="root"></div>
<script>
(function() {
  var raw = ${safeContent};
  // Normalize double-escaped LaTeX like \\\\frac -> \\frac and \\\\( -> \\(
  raw = raw.replace(/\\\\\\\\([a-zA-Z()\\[\\]])/g, "\\\\$1");

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function renderMath(tex, display) {
    try {
      if (window.katex) {
        return window.katex.renderToString(tex.trim(), {
          throwOnError: false,
          displayMode: !!display,
          output: "mathml"
        });
      }
    } catch (e) {}
    return "<code>" + esc(tex) + "</code>";
  }

  function formatInlineMarkdown(s) {
    return esc(s)
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
      .replace(/\\*([^*\\n]+)\\*/g, "<em>$1</em>")
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>");
  }

  var html = "";
  if (${displayMode ? "true" : "false"}) {
    html = '<span class="math-display">' + renderMath(raw, true) + '</span>';
  } else {
    var re = /(\\$\\$[\\s\\S]+?\\$\\$|\\\\\\[[\\s\\S]+?\\\\\\]|\\\\\\([\\s\\S]+?\\\\\\)|\\$[^$\\n]+?\\$)/g;
    var last = 0;
    var m;
    while ((m = re.exec(raw)) !== null) {
      if (m.index > last) {
        html += formatInlineMarkdown(raw.slice(last, m.index));
      }
      var tok = m[0];
      if (tok.startsWith("$$") && tok.endsWith("$$")) {
        html += '<span class="math-display">' + renderMath(tok.slice(2, -2), true) + '</span>';
      } else if (tok.startsWith("\\\\[") && tok.endsWith("\\\\]")) {
        html += '<span class="math-display">' + renderMath(tok.slice(2, -2), true) + '</span>';
      } else if (tok.startsWith("\\\\(") && tok.endsWith("\\\\)")) {
        html += renderMath(tok.slice(2, -2), false);
      } else if (tok.startsWith("$") && tok.endsWith("$")) {
        var inner = tok.slice(1, -1).trim();
        if (/^\\d+(?:[.,]\\d+)?$/.test(inner)) {
          html += esc(tok);
        } else {
          html += renderMath(inner, false);
        }
      }
      last = re.lastIndex;
    }
    if (last < raw.length) {
      html += formatInlineMarkdown(raw.slice(last));
    }
  }

  document.getElementById("root").innerHTML = html;

  function postHeight() {
    var h = document.getElementById("root").getBoundingClientRect().height;
    if (window.ReactNativeWebView && h > 0) {
      window.ReactNativeWebView.postMessage(String(Math.ceil(h + 4)));
    }
  }
  postHeight();
  setTimeout(postHeight, 60);
})();
</script>
</body>
</html>`;
	}, [content, displayMode, fontSize, bold, muted, theme.text, theme.textMuted, theme.code, theme.surface]);

	return (
		<View
			pointerEvents={nonInteractive ? "none" : "auto"}
			style={[styles.wrap, { height }]}
		>
			<WebView
				originWhitelist={["*"]}
				source={{ html }}
				scrollEnabled={false}
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				backgroundColor="transparent"
				style={styles.webview}
				onMessage={(e) => {
					const h = Number(e.nativeEvent.data);
					if (Number.isFinite(h) && h > 10 && Math.abs(h - height) > 1) {
						setHeight(h);
					}
				}}
			/>
		</View>
	);
});

const styles = StyleSheet.create({
	wrap: { width: "100%", overflow: "hidden", backgroundColor: "transparent" },
	webview: { backgroundColor: "transparent", flex: 1 },
});
