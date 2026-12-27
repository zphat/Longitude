// Hex colors, read and written. No DOM.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");

// "#abc", "abc", "#aabbcc", "#aabbccdd" (also 4 digits) -> { r, g, b, a } or null.
export function parseHex(str) {
  if (typeof str !== "string") return null;
  let s = str.trim().replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(s)) return null;
  if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join("");
  if (s.length !== 6 && s.length !== 8) return null;
  const n = (i) => parseInt(s.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: s.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 };
}

// { r, g, b, a } -> "#rrggbb", or "#rrggbbaa" when a < 1 and alpha is allowed.
export function toHex({ r, g, b, a = 1 }, { alpha = true } = {}) {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  const aa = Math.round(clamp(Number.isFinite(a) ? a : 1, 0, 1) * 255);
  return alpha && aa < 255 ? base + hex2(aa) : base;
}

export function normalizeHex(str, { alpha = true } = {}) {
  const c = parseHex(str);
  return c ? toHex(c, { alpha }) : null;
}
