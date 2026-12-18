// WO-012: pages and component rules hold no raw colour, pixel radius or font name; everything goes through a
// variable, so a theme never has to touch a page. Exceptions are listed below, each with its reason.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ALLOW: { file: string; pattern: RegExp; why: string }[] = [
  // the not_claude theme file is where the theme's raw values live (scoped to [data-theme='not_claude'])
  { file: "docs/design/themes/not_claude.css", pattern: /.*/, why: "theme block" },
];

const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = path.join(dir, f);
  return statSync(p).isDirectory() ? (f === "node_modules" ? [] : walk(p)) : [p];
});

/** CSS outside the :root and theme blocks. */
function componentCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/:root\s*\{[^}]*\}/g, "")
    .replace(/\[data-theme=[^\]]+\][^{]*\{[^}]*\}/g, "");
}

const RAW_COLOUR = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b(?!-)|\brgba?\(|\bhsla?\(/;

describe("no raw styles", () => {
  it("component CSS uses variables for colours, radii and fonts", () => {
    const problems: string[] = [];
    for (const f of ["docs/design/tokens.css", "app/globals.css"]) {
      const css = componentCss(readFileSync(f, "utf8"));
      for (const rule of css.split("}")) {
        const sel = rule.split("{")[0]?.trim();
        const body = rule.split("{")[1] ?? "";
        for (const d of body.split(";")) {
          const [prop, ...rest] = d.split(":");
          const p = prop?.trim(), v = rest.join(":").trim();
          if (!p || !v || p.startsWith("--")) continue;
          if (RAW_COLOUR.test(v)) problems.push(`${f} ${sel} { ${p}: ${v} }`);
          if (/radius/.test(p) && /^\d+(\.\d+)?px/.test(v)) problems.push(`${f} ${sel} { ${p}: ${v} }`);
          if (p === "font-family" && !/^var\(--font-/.test(v)) problems.push(`${f} ${sel} { ${p}: ${v} }`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
  it(".tsx files hold no colour, pixel radius or font literal", () => {
    const problems: string[] = [];
    for (const f of [...walk("app"), ...walk("components")].filter((x) => x.endsWith(".tsx"))) {
      const src = readFileSync(f, "utf8");
      src.split("\n").forEach((line, i) => {
        if (ALLOW.some((a) => f === a.file && a.pattern.test(line))) return;
        const code = line.replace(/href=\{?[`"][^`"]*[`"]\}?/g, "").replace(/#ev-|#s-|#src-|#skill-/g, "");
        if (/(["'`\s(:])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/.test(code) || /\brgba?\(/.test(code)) problems.push(`${f}:${i + 1} colour: ${line.trim().slice(0, 120)}`);
        if (/borderRadius:\s*\d/.test(code)) problems.push(`${f}:${i + 1} radius: ${line.trim().slice(0, 120)}`);
        if (/fontFamily:\s*["'`]/.test(code)) problems.push(`${f}:${i + 1} font: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(problems).toEqual([]);
  });
});
