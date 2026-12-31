import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	coalesceLatexProse,
	formatLatex,
	hasLatex,
	parseBlocks,
	tokenizeCodeLine,
} from "../src/lib/markdown-blocks.ts";

describe("markdown-blocks & LaTeX parser", () => {
	it("distinguishes real LaTeX from dollar currency", () => {
		assert.equal(hasLatex("That book costs $5 or $12.50 today."), false);
		assert.equal(hasLatex("Compute $\\frac{3}{10} + \\sqrt{16}$ cleanly."), true);
		assert.equal(hasLatex("$$\\int_0^1 x^2 dx$$"), true);
	});

	it("formats nested fractions and symbols in offline fallback formatter", () => {
		const out = formatLatex("\\\\frac{1}{5} \\le \\\\frac{3}{10}");
		assert.equal(out, "(1) / (5) ≤ (3) / (10)");
	});

	it("coalesces consecutive LaTeX bullets into one shared WebView block", () => {
		const md = [
			"Consider momentum:",
			"- Impulse is $J = \\Delta p = F \\Delta t$",
			"- When $\\frac{dp}{dt} = 0$, momentum is conserved",
			"- Check units: $\\text{kg}\\cdot\\text{m/s}$",
		].join("\n");

		const blocks = parseBlocks(md);
		assert.equal(blocks.length, 4);
		const coalesced = coalesceLatexProse(blocks);
		assert.equal(coalesced.length, 2);
		assert.equal(coalesced[0]?.kind, "p");
		assert.equal(coalesced[1]?.kind, "rich_latex");
		if (coalesced[1]?.kind === "rich_latex") {
			assert.equal(coalesced[1].blocks.length, 3);
		}
	});

	it("parses Markdown tables, display blocks, callouts, and lists cleanly", () => {
		const md = [
			"# Kinematics",
			"",
			"| Term | Unit | Formula |",
			"| --- | --- | --- |",
			"| Velocity | m/s | $v = d/t$ |",
			"",
			"> [!IMPORTANT] Always check sign conventions.",
			"",
			"```ts",
			"const v = 9.8 * t; // free fall",
			"```",
		].join("\n");

		const blocks = parseBlocks(md);
		assert.equal(blocks[0]?.kind, "heading");
		assert.equal(blocks[1]?.kind, "table");
		if (blocks[1]?.kind === "table") {
			assert.deepEqual(blocks[1].headers, ["Term", "Unit", "Formula"]);
			assert.equal(blocks[1].rows.length, 1);
			assert.equal(blocks[1].rows[0]?.[1], "m/s");
		}
		assert.equal(blocks[2]?.kind, "callout");
		assert.equal(blocks[3]?.kind, "code");
	});

	it("tokenizes code lines into keyword, number, and comment spans", () => {
		const tokens = tokenizeCodeLine("const x = 42; // answer");
		assert.ok(tokens.some((t) => t.kind === "keyword" && t.text === "const"));
		assert.ok(tokens.some((t) => t.kind === "number" && t.text === "42"));
		assert.ok(tokens.some((t) => t.kind === "comment" && t.text.includes("// answer")));
	});
});
