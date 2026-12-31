import React, { useMemo, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { hasLatex, type MarkdownBlock } from "../lib/markdown-blocks";
import { useTheme } from "../theme/themes";
import { KATEX_MIN_JS } from "./katex-inline";

export { hasLatex };

const MAX_HEIGHT_CACHE = 300;
const heightCache = new Map<string, number>();

function readCachedHeight(key: string): number | undefined {
	return heightCache.get(key);
}

function writeCachedHeight(key: string, value: number): void {
	if (heightCache.has(key)) heightCache.delete(key);
	else if (heightCache.size >= MAX_HEIGHT_CACHE) {
		const oldest = heightCache.keys().next().value;
		if (oldest !== undefined) heightCache.delete(oldest);
	}
	heightCache.set(key, value);
}

/**
 * Auto-sizing offline KaTeX WebView block (renders real stacked fractions, roots, integrals,
 * matrices, links, and coalesced prose/list derivations with zero flicker on scroll recycle).
 */
export const KatexWebBlock = React.memo(function KatexWebBlock({
	content,
	richBlocks,
	displayMode = false,
	fontSize = 15,
	bold = false,
	muted = false,
	nonInteractive = false,
}: {
	content?: string;
	richBlocks?: MarkdownBlock[];
	displayMode?: boolean;
	fontSize?: number;
	bold?: boolean;
	muted?: boolean;
	nonInteractive?: boolean;
}) {
	const { theme } = useTheme();
	const payloadKey = useMemo(() => {
		const sourceKey = richBlocks ? JSON.stringify(richBlocks) : (content ?? "");
		return `${displayMode ? "d" : "i"}:${fontSize}:${bold ? 1 : 0}:${sourceKey}`;
	}, [content, richBlocks, displayMode, fontSize, bold]);

	const [height, setHeight] = useState<number>(() => {
		const cached = readCachedHeight(payloadKey);
		if (cached) return cached;
		if (richBlocks) return Math.max(44, richBlocks.length * 30);
		return displayMode ? 52 : Math.round(fontSize * 1.9);
	});

	const html = useMemo(() => {
		const fg = muted ? theme.textMuted : theme.text;
		const codeFg = theme.code;
		const codeBg = theme.surface;
		const linkFg = theme.accent;
		const payloadJson = JSON.stringify({
			content: content ?? "",
			richBlocks: richBlocks ?? null,
		});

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
  .section { display: flex; flex-direction: column; gap: 7px; }
  .h1 { font-size: 19px; font-weight: 700; margin-top: 4px; }
  .h2 { font-size: 17px; font-weight: 700; margin-top: 4px; }
  .h3 { font-size: 15px; font-weight: 600; margin-top: 2px; }
  .list-row { display: flex; gap: 8px; align-items: flex-start; }
  .marker { color: ${theme.textMuted}; min-width: 16px; font-size: 14px; }
  .list-body { flex: 1; min-width: 0; }
  a { color: ${linkFg}; text-decoration: underline; }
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
  var payload = ${payloadJson};

  function norm(raw) {
    return String(raw || "").replace(/\\\\\\\\([a-zA-Z()\\[\\]])/g, "\\\\$1");
  }

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
      .replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^)\\s]+)\\)/g, '<a href="$2" data-href="$2">$1</a>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
      .replace(/\\*([^*\\n]+)\\*/g, "<em>$1</em>")
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>");
  }

  function renderInlineAndMath(str) {
    var raw = norm(str);
    var re = /(\\$\\$[\\s\\S]+?\\$\\$|\\\\\\[[\\s\\S]+?\\\\\\]|\\\\\\([\\s\\S]+?\\\\\\)|\\$[^$\\n]+?\\$)/g;
    var last = 0;
    var m;
    var out = "";
    while ((m = re.exec(raw)) !== null) {
      if (m.index > last) out += formatInlineMarkdown(raw.slice(last, m.index));
      var tok = m[0];
      if (tok.startsWith("$$") && tok.endsWith("$$")) {
        out += '<span class="math-display">' + renderMath(tok.slice(2, -2), true) + '</span>';
      } else if (tok.startsWith("\\\\[") && tok.endsWith("\\\\]")) {
        out += '<span class="math-display">' + renderMath(tok.slice(2, -2), true) + '</span>';
      } else if (tok.startsWith("\\\\(") && tok.endsWith("\\\\)")) {
        out += renderMath(tok.slice(2, -2), false);
      } else if (tok.startsWith("$") && tok.endsWith("$")) {
        var inner = tok.slice(1, -1).trim();
        if (/^\\d+(?:[.,]\\d+)?$/.test(inner)) {
          out += esc(tok);
        } else {
          out += renderMath(inner, false);
        }
      }
      last = re.lastIndex;
    }
    if (last < raw.length) out += formatInlineMarkdown(raw.slice(last));
    return out;
  }

  var html = "";
  if (Array.isArray(payload.richBlocks)) {
    html = '<div class="section">';
    for (var i = 0; i < payload.richBlocks.length; i++) {
      var b = payload.richBlocks[i];
      if (b.kind === "heading") {
        var cls = b.level === 1 ? "h1" : b.level === 2 ? "h2" : "h3";
        html += '<div class="' + cls + '">' + renderInlineAndMath(b.text) + '</div>';
      } else if (b.kind === "ul") {
        html += '<div class="list-row" style="padding-left:' + (4 + (b.indent || 0) * 14) + 'px"><span class="marker">•</span><div class="list-body">' + renderInlineAndMath(b.text) + '</div></div>';
      } else if (b.kind === "ol") {
        html += '<div class="list-row" style="padding-left:' + (4 + (b.indent || 0) * 14) + 'px"><span class="marker">' + esc(b.marker || "1.") + '</span><div class="list-body">' + renderInlineAndMath(b.text) + '</div></div>';
      } else {
        html += '<div>' + renderInlineAndMath(b.text || "") + '</div>';
      }
    }
    html += '</div>';
  } else if (${displayMode ? "true" : "false"}) {
    html = '<span class="math-display">' + renderMath(norm(payload.content), true) + '</span>';
  } else {
    html = renderInlineAndMath(payload.content);
  }

  var root = document.getElementById("root");
  root.innerHTML = html;
  root.addEventListener("click", function(ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest("a") : null;
    if (a && a.dataset && a.dataset.href) {
      ev.preventDefault();
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: "link", url: a.dataset.href }));
      }
    }
  });

  function postHeight() {
    var h = root.getBoundingClientRect().height;
    if (window.ReactNativeWebView && h > 0) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: "height", height: Math.ceil(h + 4) }));
    }
  }
  postHeight();
  setTimeout(postHeight, 60);
})();
</script>
</body>
</html>`;
	}, [content, richBlocks, displayMode, fontSize, bold, muted, theme.text, theme.textMuted, theme.code, theme.surface, theme.accent]);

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
					const raw = e.nativeEvent.data;
					if (raw.startsWith("{")) {
						try {
							const parsed = JSON.parse(raw) as { type?: string; height?: number; url?: string };
							if (parsed.type === "link" && parsed.url && /^https?:\/\//i.test(parsed.url)) {
								void Linking.openURL(parsed.url).catch(() => {});
								return;
							}
							if (parsed.type === "height" && typeof parsed.height === "number" && parsed.height > 10) {
								writeCachedHeight(payloadKey, parsed.height);
								if (Math.abs(parsed.height - height) > 1) {
									setHeight(parsed.height);
								}
								return;
							}
						} catch { /* fall through */ }
					}
					const h = Number(raw);
					if (Number.isFinite(h) && h > 10) {
						writeCachedHeight(payloadKey, h);
						if (Math.abs(h - height) > 1) {
							setHeight(h);
						}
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
