// Checks static/motion.css, the side panel's only motion: the logo puff in
// the header. It animates the logo and nothing else, is over by 720 ms and
// plays once, moves only transform and opacity, is off for anyone who asks
// for reduced motion, and draws nothing of its own. ui.css stays still (see
// "does not animate" in ui-css.test.ts). The desktop app's motion.css has the
// same test, in apps/desktop/src/renderer/motion-css.test.ts.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGO = ".app-logo";
const LAST_FRAME_MS = 720;

const source = readFileSync(join(root, "static", "motion.css"), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");

interface Block { readonly prelude: string; readonly body: string }

/** The top-level blocks of some CSS: each one's prelude and the text between its braces. */
function blocks(text: string): Block[] {
  const found: Block[] = [];
  let start = 0;
  let open = -1;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "{") {
      if (depth === 0) open = index;
      depth += 1;
    } else if (text[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        found.push({ prelude: text.slice(start, open).trim(), body: text.slice(open + 1, index) });
        start = index + 1;
      }
    }
  }
  // Anything left over (a statement such as @import, or an unclosed block)
  // is kept as a block of its own, so the tests below report it.
  const rest = text.slice(start).trim();
  if (rest !== "") found.push({ prelude: rest, body: "" });
  return found;
}

function declarations(body: string): Array<{ readonly property: string; readonly value: string }> {
  return body.split(";").map((part) => part.trim()).filter((part) => part !== "").map((part) => {
    const colon = part.indexOf(":");
    return { property: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() };
  });
}

const topLevel = blocks(source);
const keyframes = topLevel.filter((block) => block.prelude.startsWith("@keyframes"));
const media = topLevel.filter((block) => block.prelude.startsWith("@media"));
/** Every style rule, at the top level or inside @media. */
const rules = [
  ...topLevel.filter((block) => !block.prelude.startsWith("@")),
  ...media.flatMap((block) => blocks(block.body))
];

/** Splits a value on the commas that are not inside brackets. */
function layers(value: string): string[] {
  return value.replace(/\([^)]*\)/gu, "()").split(",").map((layer) => layer.trim());
}

function milliseconds(time: string): number {
  return time.endsWith("ms") ? Number(time.slice(0, -2)) : Number(time.slice(0, -1)) * 1000;
}

describe("motion.css", () => {
  it("animates only the logo", () => {
    assert.ok(rules.length > 0);
    for (const rule of rules) assert.equal(rule.prelude, LOGO);
    for (const block of topLevel.filter((candidate) => candidate.prelude.startsWith("@"))) {
      assert.match(block.prelude, /^@keyframes [a-z-]+$|^@media \(prefers-reduced-motion: reduce\)$/u);
    }
    // And the logo is the only thing on the extension's pages that carries the class.
    const pages = readdirSync(join(root, "static")).filter((file) => file.endsWith(".html")).map((file) => join(root, "static", file));
    const scripts = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts")).map((file) => join(root, "src", file));
    const uses = [...pages, ...scripts].flatMap((file) => [...readFileSync(file, "utf8").matchAll(/<(\w+)[^>]*class="app-logo"|app-logo/gu)]);
    assert.deepEqual(uses.map((use) => use[1]), ["img"]);
  });

  it(`is over by ${LAST_FRAME_MS} ms and plays once`, () => {
    assert.doesNotMatch(source, /infinite|alternate/u);
    const animations = rules.flatMap((rule) => declarations(rule.body))
      .filter((declaration) => declaration.property === "animation" && declaration.value !== "none");
    assert.ok(animations.length > 0);
    for (const layer of animations.flatMap((declaration) => layers(declaration.value))) {
      const tokens = layer.split(/\s+/u);
      const [duration = 0, delay = 0] = tokens.filter((token) => /^-?[\d.]+m?s$/u.test(token)).map(milliseconds);
      assert.ok(delay + duration <= LAST_FRAME_MS, layer);
      assert.ok(duration > 0, layer);
      const iterations = tokens.filter((token) => /^[\d.]+$/u.test(token)).map(Number);
      for (const count of iterations) assert.ok(count <= 1, layer);
    }
  });

  it("moves only transform and opacity", () => {
    assert.doesNotMatch(source, /transition/u);
    for (const rule of rules) {
      for (const { property } of declarations(rule.body)) assert.equal(property, "animation");
    }
    assert.ok(keyframes.length > 0);
    for (const frame of keyframes.flatMap((block) => blocks(block.body))) {
      for (const { property, value } of declarations(frame.body)) {
        assert.ok(["opacity", "transform", "animation-timing-function"].includes(property), `${property}: ${value}`);
        if (property === "transform") assert.match(value, /^scale\([\d.]+\)$/u);
      }
    }
  });

  it("is off for anyone who asks for reduced motion", () => {
    const reduce = media.filter((block) => block.prelude === "@media (prefers-reduced-motion: reduce)");
    assert.equal(reduce.length, 1);
    assert.deepEqual(
      blocks(reduce[0]!.body).map((rule) => [rule.prelude, declarations(rule.body)]),
      [[LOGO, [{ property: "animation", value: "none" }]]]
    );
  });

  it("draws nothing of its own and loads nothing", () => {
    assert.doesNotMatch(source, /#[0-9A-Fa-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|gradient|blur\(|filter|@import|url\(|@font-face|color|background|shadow/iu);
  });
});
