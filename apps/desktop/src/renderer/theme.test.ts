// Checks the window's colours in styles.css, for the light and the dark
// theme, against WCAG AA: 4.5:1 for text, 3:1 for the focus ring and icons.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "styles.css"), "utf8");

/** The colour variables in a block of CSS, by name. */
function variables(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/gu)].map((match) => [match[1]!, match[2]!]));
}

const light = variables(/:root\s*\{([\s\S]*?)\n\}/u.exec(css)![1]!);
const dark = { ...light, ...variables(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([\s\S]*?)\}/u.exec(css)![1]!) };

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
  ["text", ["bg", "surface", "raised", "hover", "selected", "field", "danger-bg"]],
  ["muted", ["bg", "surface", "raised", "hover", "selected", "field"]],
  ["on-accent", ["accent-fill", "accent-fill-hover"]],
  ["danger", ["surface", "hover", "danger-bg"]],
  ["success", ["success-bg"]]
];

/** Not text: the focus ring and the selected tab's icon. */
const GRAPHIC_PAIRS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["accent", ["bg", "surface", "selected"]]
];

describe.each([["light", light], ["dark", dark]] as const)("the %s theme", (_name, theme) => {
  it("defines every colour it uses", () => {
    for (const [foreground, backgrounds] of [...TEXT_PAIRS, ...GRAPHIC_PAIRS]) {
      for (const name of [foreground, ...backgrounds]) expect(theme[name], name).toMatch(/^#[0-9A-Fa-f]{6}$/u);
    }
  });

  it.each(TEXT_PAIRS)("draws %s text at 4.5:1 or more on each background", (foreground, backgrounds) => {
    for (const background of backgrounds) {
      expect(contrast(theme[foreground]!, theme[background]!), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(GRAPHIC_PAIRS)("draws %s at 3:1 or more on each background", (foreground, backgrounds) => {
    for (const background of backgrounds) {
      expect(contrast(theme[foreground]!, theme[background]!), `${foreground} on ${background}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the stylesheet", () => {
  it("uses solid colours and the system font, and loads nothing from the internet", () => {
    expect(css).not.toMatch(/gradient|backdrop-filter|blur\(|@import|url\(|@font-face|Inter\b/u);
    expect(css).toMatch(/--font: "Segoe UI Variable Text", "Segoe UI", system-ui, Ubuntu, Cantarell, "Noto Sans", sans-serif;/u);
    expect(css).toMatch(/--mono: "Cascadia Mono", Consolas, ui-monospace, monospace;/u);
  });

  // The logo puff in motion.css is the only motion, covered by its own test (motion-css.test.ts).
  it("does not animate", () => {
    expect(css).not.toMatch(/transition|animation|@keyframes/u);
  });

  it("uses only the spacing scale for margins, padding and gaps", () => {
    // -12px pulls a borderless button back into line with the text above it.
    const allowed = new Set(["0", "4px", "8px", "12px", "16px", "24px", "32px", "-12px", "auto"]);
    for (const match of css.matchAll(/(?:^|[\s;{])(margin|padding|gap)(?:-[a-z]+)?:\s*([^;]+);/gmu)) {
      for (const value of match[2]!.trim().split(/\s+/u)) {
        expect(allowed.has(value), `${match[1]}: ${match[2]}`).toBe(true);
      }
    }
  });
});
