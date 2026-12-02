// Checks static/ui.css, the side panel's and the options page's stylesheet,
// as apps/desktop/src/renderer/theme.test.ts checks the desktop app's: the
// colours are the desktop app's own, every text colour passes WCAG AA in the
// light and the dark theme (4.5:1, and 3:1 for dots and the focus ring), and
// the page uses solid colours, the system font, no animation and only the
// spacing scale.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "static", "ui.css"), "utf8");
const desktopCss = readFileSync(join(root, "..", "desktop", "src", "renderer", "styles.css"), "utf8");

/** The colour variables in a block of CSS, by name. */
function variables(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/gu)].map((match) => [match[1]!, match[2]!.toUpperCase()]));
}

function themes(source: string): { readonly light: Record<string, string>; readonly dark: Record<string, string> } {
  const light = variables(/:root\s*\{([\s\S]*?)\n\}/u.exec(source)![1]!);
  const dark = { ...light, ...variables(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([\s\S]*?)\}/u.exec(source)![1]!) };
  return { light, dark };
}

const ours = themes(css);
const desktop = themes(desktopCss);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** Every text colour, and each background it is drawn on. */
const TEXT_PAIRS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["text", ["bg", "surface", "raised", "hover", "selected", "field"]],
  ["muted", ["bg", "surface", "raised", "hover", "field"]],
  ["on-accent", ["accent-fill", "accent-fill-hover"]],
  // Links, and "Paste a request".
  ["accent", ["bg", "surface"]],
  // A request that was refused or failed, and one that is done.
  ["danger", ["surface"]],
  ["success", ["surface"]]
];

/** Not text: the focus ring, and the dots in the status pill and on requests. */
const GRAPHIC_PAIRS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["accent", ["bg", "surface", "raised"]],
  ["success", ["raised", "surface"]],
  ["warning", ["raised"]],
  ["muted", ["raised", "surface"]],
  ["danger", ["surface"]]
];

for (const [name, theme] of [["light", ours.light], ["dark", ours.dark]] as const) {
  describe(`the ${name} theme`, () => {
    it("uses the desktop app's colours, under the same names", () => {
      for (const [variable, value] of Object.entries(name === "light" ? desktop.light : desktop.dark)) {
        assert.equal(theme[variable], value, `--${variable}`);
      }
    });

    it("defines every colour it uses", () => {
      for (const [foreground, backgrounds] of [...TEXT_PAIRS, ...GRAPHIC_PAIRS]) {
        for (const color of [foreground, ...backgrounds]) assert.match(theme[color] ?? "", /^#[0-9A-F]{6}$/u, color);
      }
    });

    it("draws every text colour at 4.5:1 or more on each background", () => {
      for (const [foreground, backgrounds] of TEXT_PAIRS) {
        for (const background of backgrounds) {
          const ratio = contrast(theme[foreground]!, theme[background]!);
          assert.ok(ratio >= 4.5, `${foreground} on ${background}: ${ratio.toFixed(2)}`);
        }
      }
    });

    it("draws the dots and the focus ring at 3:1 or more", () => {
      for (const [foreground, backgrounds] of GRAPHIC_PAIRS) {
        for (const background of backgrounds) {
          const ratio = contrast(theme[foreground]!, theme[background]!);
          assert.ok(ratio >= 3, `${foreground} on ${background}: ${ratio.toFixed(2)}`);
        }
      }
    });
  });
}

describe("the stylesheet", () => {
  it("uses the desktop app's font stacks", () => {
    for (const variable of ["--font", "--mono"]) {
      const line = new RegExp(`${variable}: [^;]+;`, "u");
      assert.equal(line.exec(css)?.[0], line.exec(desktopCss)?.[0], variable);
    }
  });

  it("uses solid colours, and loads nothing from the internet", () => {
    assert.doesNotMatch(css, /gradient|backdrop-filter|blur\(|filter:|@import|url\(|@font-face|Inter\b|text-shadow/u);
  });

  // The logo puff in motion.css is the only motion, covered by its own test (motion-css.test.ts).
  it("does not animate", () => {
    assert.doesNotMatch(css, /transition|animation|@keyframes|transform/u);
  });

  it("uses only the spacing scale for margins, padding and gaps", () => {
    const allowed = new Set(["0", "4px", "8px", "12px", "16px", "24px", "32px", "auto"]);
    for (const match of css.matchAll(/(?:^|[\s;{])(margin|padding|gap|row-gap|column-gap)(?:-[a-z]+)?:\s*([^;]+);/gmu)) {
      for (const value of match[2]!.trim().split(/\s+/u)) {
        assert.ok(allowed.has(value), `${match[1]}: ${match[2]}`);
      }
    }
  });

  it("rounds cards by 8px and buttons and inputs by 6px", () => {
    const radii = new Set([...css.matchAll(/border-radius:\s*([^;]+);/gu)].map((match) => match[1]!.trim()));
    for (const radius of radii) assert.ok(["8px", "6px", "999px", "50%"].includes(radius), radius);
  });
});

describe("the pages' own text", () => {
  it("has no dashes or emoji", () => {
    for (const file of ["static/panel.html", "static/options.html", "src/panel.ts", "src/pairing.ts", "src/options.ts", "src/lib/status.ts", "src/lib/panel-view.ts"]) {
      const text = readFileSync(join(root, file), "utf8");
      assert.doesNotMatch(text, /[–—]/u, `${file} has a dash`);
      assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${file} has an emoji`);
    }
  });
});
