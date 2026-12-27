// The numbers in docs/DESIGN.md, enforced: spacing, type, weights and corners
// in every stylesheet and the website come from one scale.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const SPACE = new Set([0, 1, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80]);
const TEXT = new Set([11, 12, 13, 14, 16, 20, 28, 40, 56]);
const RADIUS = new Set([4, 8, 12, 16, 999, 9999]);
const WEIGHT = new Set([400, 500, 600, 700, 800]);
// Centers the slider's thumb on its 4 px track: (4 - 14) / 2.
const EXCEPT = new Set(["controls.css: margin-top: -5px"]);

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const blank = (m) => "\n".repeat(m.split("\n").length - 1);

const sheets = readdirSync(new URL("web/css/", root))
  .filter((f) => f.endsWith(".css"))
  .map((f) => [f, read(`web/css/${f}`)]);
const page = read("site/index.html");
sheets.push(["site/index.html", page.slice(page.indexOf("<style>") + 7, page.indexOf("</style>"))]);

for (const [name, raw] of sheets) {
  Deno.test(`design numbers: ${name}`, () => {
    // The mock feeds copy other sites' sizes, so they are left out.
    const css = raw
      .split("/* mock:start */")[0]
      .replace(/\/\*[\s\S]*?\*\//g, blank)
      .replace(/@font-face\s*\{[^}]*\}/g, blank);
    const bad = [];
    for (const m of css.matchAll(/^[ \t]*(padding|margin|gap|row-gap|column-gap|font-size|font-weight|border-radius)(-[a-z-]+)?\s*:\s*([^;]+);/gm)) {
      const [line, prop, , value] = m;
      const plain = value.replace(/(calc|min|max|clamp|var|env)\((?:[^()]|\([^()]*\))*\)/g, "");
      const wrong =
        prop === "font-weight"
          ? /^\d+$/.test(plain.trim()) && !WEIGHT.has(Number(plain))
          : [...plain.matchAll(/(-?[\d.]+)px/g)].some(([, n]) => {
              const v = Math.abs(Number(n));
              if (prop === "font-size") return !TEXT.has(v);
              if (prop === "border-radius") return !RADIUS.has(v);
              return !SPACE.has(v) && !(v > 80 && v % 8 === 0);
            });
      const text = line.trim().replace(/;$/, "");
      if (wrong && !EXCEPT.has(`${name}: ${text}`)) bad.push(`${name}:${css.slice(0, m.index).split("\n").length} ${text}`);
    }
    assert.deepEqual(bad, [], "use a value from docs/DESIGN.md");
  });
}

Deno.test("design tokens: every var() a stylesheet uses is defined somewhere", () => {
  const all = sheets.filter(([n]) => n !== "site/index.html").map(([, s]) => s).join("\n");
  const js = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL(dir, root), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}${e.name}/`);
      else if (e.name.endsWith(".js")) js.push(read(dir + e.name));
    }
  };
  walk("web/js/");
  const defined = new Set([...(all + js.join("\n") + read("web/index.html")).matchAll(/(--[a-z0-9-]+)["'`]?\s*[:,]/gi)].map((m) => m[1]));
  const missing = [...new Set([...all.matchAll(/var\((--[a-z0-9-]+)\s*\)/gi)].map((m) => m[1]))].filter((v) => !defined.has(v));
  assert.deepEqual(missing, []);
});
