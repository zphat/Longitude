// Text layout: font strings, measuring, wrapping and the store normalizer
// that keeps text layer boxes hugging their text. Layouts are cached by the
// props that affect them; the cache is dropped whenever the fonts they use
// change (a face of a family they name loads, the font list changes, or
// store.remeasure() runs after a font became ready). Faces that load for
// other families (the font picker's samples) leave layouts and the
// renderer's text composites alone.
//
// Box model, in content space (box centered on 0,0):
//   content block = the lines (first line ascent to last line descent)
//   pad = room for stroke, second outline and the background pill
//   box (w, h) = content + 2 * pad   (wrap "fixed": w is the layer's own w)

let registry = null;
let unsubscribe = null;
let epoch = 0;
let measureCtx;
let lsSupported = false;
const cache = new Map();
const metricsCache = new Map();
const CACHE_LIMIT = 400;
// Faces laid out since the last bump, one entry per face (style, weight and
// stack at a fixed size: readiness does not depend on the size, so a resize
// drag adds nothing): face -> document.fonts.check() at the time (null when it
// cannot be told), and the stacks lowercased for fontInUse().
const fontReady = new Map();
const usedFonts = new Set();
let fontsOverflow = false;

const FALLBACKS = {
  anton: '"Anton", Impact, "Arial Narrow Bold", sans-serif',
  impact: 'Impact, "Anton", "Arial Narrow Bold", sans-serif',
  "bebas neue": '"Bebas Neue", Impact, sans-serif',
  "arial black": '"Arial Black", "Arial Bold", Arial, sans-serif',
};

// Tell layout and rendering which FontRegistry to use (optional). Also
// subscribes to its 'load' event so cached layouts refresh.
export function useFonts(fonts) {
  if (fonts === registry) return;
  unsubscribe?.();
  unsubscribe = null;
  registry = fonts || null;
  if (registry?.addEventListener) {
    const onLoad = (e) => {
      if (fontInUse(e?.detail?.family)) bumpTextEpoch();
    };
    const onChange = () => bumpTextEpoch();
    registry.addEventListener("load", onLoad);
    registry.addEventListener("change", onChange);
    unsubscribe = () => {
      registry.removeEventListener("load", onLoad);
      registry.removeEventListener("change", onChange);
    };
  }
  bumpTextEpoch();
}

export function getFonts() {
  return registry;
}

// Changes whenever fonts change; render caches compare against it.
export function textEpoch() {
  return epoch;
}

export function bumpTextEpoch() {
  epoch++;
  cache.clear();
  metricsCache.clear();
  fontReady.clear();
  usedFonts.clear();
  fontsOverflow = false;
}

const familyKey = (family) => String(family ?? "").trim().replace(/^["']+|["']+$/g, "").toLowerCase();

// Whether a face of `family` loading can change a layout made since the last
// bump (true when unsure). Over-matching ("Inter" in "Interstate") only costs
// a re-layout.
export function fontInUse(family) {
  const key = familyKey(family);
  if (!key || fontsOverflow) return true;
  for (const f of usedFonts) if (f.includes(key)) return true;
  return false;
}

function checkFont(font) {
  try {
    const set = globalThis.document?.fonts;
    return typeof set?.check === "function" ? !!set.check(font) : null;
  } catch {
    return null;
  }
}

function noteFont(layer) {
  const face = fontString(layer, 16);
  if (fontReady.has(face) || fontsOverflow) return;
  if (fontReady.size >= CACHE_LIMIT) {
    fontsOverflow = true;
    return;
  }
  fontReady.set(face, checkFont(face));
  usedFonts.add(fontStack(layer.font).toLowerCase());
}

// Whether a font laid out since the last bump changed readiness, or that
// cannot be told (no document.fonts): then cached layouts may be stale.
export function fontsChanged() {
  if (fontsOverflow) return true;
  for (const [font, was] of fontReady) if (was === null || checkFont(font) !== was) return true;
  return false;
}

let docFontsHooked = false;
function hookDocumentFonts() {
  if (docFontsHooked) return;
  docFontsHooked = true;
  try {
    globalThis.document?.fonts?.addEventListener?.("loadingdone", (e) => {
      const faces = e?.fontfaces ? Array.from(e.fontfaces) : [];
      if (!faces.length || faces.some((f) => fontInUse(f?.family))) bumpTextEpoch();
    });
  } catch {}
}

function getCtx() {
  if (measureCtx !== undefined) return measureCtx;
  measureCtx = null;
  try {
    if (typeof OffscreenCanvas === "function") measureCtx = new OffscreenCanvas(8, 8).getContext("2d");
    if (!measureCtx && typeof document !== "undefined") measureCtx = document.createElement("canvas").getContext("2d");
  } catch {
    measureCtx = null;
  }
  if (measureCtx) {
    lsSupported = "letterSpacing" in measureCtx;
    if ("textRendering" in measureCtx) measureCtx.textRendering = "geometricPrecision";
    hookDocumentFonts();
  }
  return measureCtx;
}

// Whether canvas letterSpacing is used (else glyphs are placed one by one).
export function letterSpacingSupported() {
  getCtx();
  return lsSupported;
}

const quote = (family) => `"${String(family || "").replace(/["\\]/g, "")}"`;

export function fontStack(family) {
  try {
    const s = registry?.stack?.(family);
    if (typeof s === "string" && s.trim()) return s;
  } catch {}
  return FALLBACKS[String(family || "").toLowerCase()] || `${quote(family)}, sans-serif`;
}

// CSS font shorthand for a text layer, for example 'italic 700 140px "Anton", Impact, sans-serif'.
export function fontString(layer, size = layer.size) {
  const s = Math.max(0.5, Math.round(Number(size) * 100) / 100 || 0);
  const w = Math.max(1, Math.min(1000, Math.round(Number(layer.weight) || 400)));
  return `${layer.italic ? "italic " : ""}${w} ${s}px ${fontStack(layer.font)}`;
}

export function displayText(layer) {
  let t = String(layer.text ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
  if (layer.uppercase) t = t.toUpperCase();
  return t;
}

export function spacingPx(layer) {
  return ((Number(layer.letterSpacing) || 0) / 1000) * layer.size;
}

function charCount(s) {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

// Rough widths for environments without a canvas (tests, workers without
// OffscreenCanvas). Good enough to keep boxes sensible.
function approxWidth(s, size) {
  let w = 0;
  for (const ch of s) {
    if (ch === " ") w += 0.28;
    else if (/[A-Z]/.test(ch)) w += 0.62;
    else if (/[0-9]/.test(ch)) w += 0.56;
    else if (/[a-z]/.test(ch)) w += 0.52;
    else if (/[.,:;'!|il]/.test(ch)) w += 0.26;
    else w += 0.6;
  }
  return w * size;
}

let lastFont = "";
let lastSpacing = "";
function prep(ctx, font, spacing) {
  if (font !== lastFont) {
    ctx.font = font;
    lastFont = font;
  }
  if (lsSupported) {
    const ls = `${spacing}px`;
    if (ls !== lastSpacing) {
      ctx.letterSpacing = ls;
      lastSpacing = ls;
    }
  }
}

function makeMeasurer(font, size, spacing) {
  const ctx = getCtx();
  if (!ctx) {
    return {
      width: (s) => {
        const n = charCount(s);
        return approxWidth(s, size) + (n > 1 ? spacing * (n - 1) : 0);
      },
      raw: (s) => approxWidth(s, size),
      ink: () => ({ ascent: size * 0.72, descent: size * 0.02 }),
    };
  }
  return {
    width(s) {
      if (!s) return 0;
      prep(ctx, font, lsSupported ? spacing : 0);
      const w = ctx.measureText(s).width;
      const n = charCount(s);
      if (lsSupported) return w - (n > 0 ? spacing : 0);
      return w + (n > 1 ? spacing * (n - 1) : 0);
    },
    raw(s) {
      if (!s) return 0;
      prep(ctx, font, 0);
      return ctx.measureText(s).width;
    },
    ink(s) {
      if (!s || !s.trim()) return null;
      prep(ctx, font, lsSupported ? spacing : 0);
      const m = ctx.measureText(s);
      const a = m.actualBoundingBoxAscent;
      const d = m.actualBoundingBoxDescent;
      return Number.isFinite(a) && Number.isFinite(d) ? { ascent: a, descent: d } : null;
    },
  };
}

function fontMetrics(font, size) {
  const hit = metricsCache.get(font);
  if (hit) return hit;
  const ctx = getCtx();
  let ascent = size * 0.92;
  let descent = size * 0.24;
  if (ctx) {
    prep(ctx, font, 0);
    const m = ctx.measureText("HÁgjpqy|");
    if (Number.isFinite(m.fontBoundingBoxAscent) && m.fontBoundingBoxAscent > 0) {
      ascent = m.fontBoundingBoxAscent;
      descent = Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent : descent;
    } else if (Number.isFinite(m.actualBoundingBoxAscent) && m.actualBoundingBoxAscent > 0) {
      ascent = m.actualBoundingBoxAscent;
      descent = Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : descent;
    }
  }
  const out = { ascent, descent };
  if (metricsCache.size > CACHE_LIMIT) metricsCache.clear();
  metricsCache.set(font, out);
  return out;
}

// Extra room around the text block for stroke, second outline and pill.
export function textPad(layer) {
  const sw = layer.stroke?.on ? Math.max(0, layer.stroke.width) : 0;
  const s2 = layer.stroke2?.on ? Math.max(0, layer.stroke2.width) : 0;
  const strokeReach = sw + s2;
  const bgX = layer.bg?.on ? Math.max(0, layer.bg.padX) : 0;
  const bgY = layer.bg?.on ? Math.max(0, layer.bg.padY) : 0;
  return { x: Math.max(strokeReach, bgX), y: Math.max(strokeReach, bgY) };
}

function breakWord(word, maxW, measure) {
  const chars = Array.from(word);
  let lo = 1;
  let hi = chars.length - 1;
  let fit = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (measure(chars.slice(0, mid).join("")) <= maxW + 0.01) {
      fit = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return [chars.slice(0, fit).join(""), chars.slice(fit).join("")];
}

// Greedy wrap on spaces; words wider than the line are broken by character.
export function wrapParagraph(par, maxW, measure) {
  if (!(maxW > 0) || measure(par) <= maxW + 0.01) return [par];
  const out = [];
  let line = null;
  for (const word of par.split(" ")) {
    if (line === null) {
      line = word;
    } else {
      const cand = `${line} ${word}`;
      if (measure(cand) <= maxW + 0.01) {
        line = cand;
        continue;
      }
      out.push(line);
      line = word;
    }
    while (charCount(line) > 1 && measure(line) > maxW + 0.01) {
      const [head, tail] = breakWord(line, maxW, measure);
      out.push(head);
      line = tail;
    }
  }
  if (line !== null) out.push(line);
  return out;
}

function layoutKey(layer, font, spacing, pad) {
  const fixed = layer.wrap === "fixed";
  return [
    font,
    spacing,
    layer.lineHeight,
    layer.align,
    fixed ? `f${layer.w}` : "a",
    layer.uppercase ? 1 : 0,
    layer.curve || 0,
    pad.x,
    pad.y,
    layer.text,
  ].join("\u0001");
}

// Layout in content space with the box centered on 0,0. Each line's x is its
// left edge after alignment and y is its baseline. width/height are the box
// size (same as measureBox).
export function layoutText(layer, fonts) {
  if (fonts && fonts !== registry) useFonts(fonts);
  const font = fontString(layer);
  const spacing = spacingPx(layer);
  const pad = textPad(layer);
  const key = layoutKey(layer, font, spacing, pad);
  const hit = cache.get(key);
  if (hit) return hit;

  noteFont(layer);
  const size = layer.size;
  const measure = makeMeasurer(font, size, spacing);
  const { ascent, descent } = fontMetrics(font, size);
  const lineHeightPx = size * layer.lineHeight;
  const fixed = layer.wrap === "fixed";
  const minW = size * 0.5;
  const boxW = fixed ? Math.max(layer.w, pad.x * 2 + minW) : 0;
  const maxW = fixed ? Math.max(1, boxW - pad.x * 2) : Infinity;

  const texts = [];
  for (const par of displayText(layer).split("\n")) {
    if (fixed) texts.push(...wrapParagraph(par, maxW, measure.width));
    else texts.push(par);
  }
  const widths = texts.map((t) => measure.width(t));
  const contentW = Math.max(size * 0.2, ...widths);
  const contentH = ascent + descent + (texts.length - 1) * lineHeightPx;
  const width = fixed ? boxW : contentW + pad.x * 2;
  const height = contentH + pad.y * 2;
  const top = -height / 2 + pad.y;

  let l = Infinity;
  let r = -Infinity;
  let inkT = Infinity;
  let inkB = -Infinity;
  const lines = texts.map((text, i) => {
    const w = widths[i];
    let x;
    if (layer.align === "left") x = -width / 2 + pad.x;
    else if (layer.align === "right") x = width / 2 - pad.x - w;
    else x = -w / 2;
    const y = top + ascent + i * lineHeightPx;
    const ink = measure.ink(text);
    const inkAscent = ink ? ink.ascent : ascent * 0.8;
    const inkDescent = ink ? ink.descent : 0;
    if (text) {
      l = Math.min(l, x);
      r = Math.max(r, x + w);
    }
    if (ink) {
      inkT = Math.min(inkT, y - inkAscent);
      inkB = Math.max(inkB, y + inkDescent);
    }
    return { text, width: w, x, y, inkAscent, inkDescent };
  });
  if (l === Infinity) {
    l = -contentW / 2;
    r = contentW / 2;
  }
  const blockT = top;
  const blockB = top + contentH;
  if (inkT === Infinity) {
    inkT = blockT;
    inkB = blockB;
  }

  const out = {
    lines,
    width,
    height,
    contentWidth: contentW,
    contentHeight: contentH,
    ascent,
    descent,
    lineHeightPx,
    pad,
    block: { l, t: blockT, r, b: blockB },
    ink: { l, t: inkT, r, b: inkB },
    font,
    spacing,
  };
  if (layer.curve) bend(out, layer.curve, size, fixed);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

// Bends a finished layout along a circle: positive arches up, negative down,
// 100 is most of a full turn. Every glyph gets a place and an angle (out.arc),
// and the box, block and ink bounds become those of the bent text.
const MAX_TURN = Math.PI * 1.8;
function bend(out, curve, size, fixed = false) {
  const up = curve > 0;
  const turn = (Math.min(100, Math.abs(curve)) / 100) * MAX_TURN;
  const midY = (out.block.t + out.block.b) / 2;
  const midX = (out.block.l + out.block.r) / 2;
  const R = Math.max(out.contentWidth / turn, out.contentHeight * 0.6, size * 0.5);
  const glyphs = [];
  const b = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  // A point of the straight layout on the circle, and the angle there.
  const at = (x, y) => {
    const a = (x - midX) / R;
    const rad = Math.max(size * 0.1, up ? R - (y - midY) : R + (y - midY));
    return { x: rad * Math.sin(a), y: up ? R - rad * Math.cos(a) : rad * Math.cos(a) - R, a: up ? a : -a };
  };
  const reach = (x, y) => {
    const p = at(x, y);
    b.l = Math.min(b.l, p.x);
    b.r = Math.max(b.r, p.x);
    b.t = Math.min(b.t, p.y);
    b.b = Math.max(b.b, p.y);
  };
  for (const line of out.lines) {
    if (!line.text) continue;
    const offs = glyphOffsets(line, out);
    for (let i = 0; i < offs.length; i++) {
      const w = (i + 1 < offs.length ? offs[i + 1].x : line.width) - offs[i].x;
      const cx = line.x + offs[i].x + w / 2;
      glyphs.push({ ch: offs[i].ch, w, ...at(cx, line.y) });
      reach(cx - w / 2, line.y - line.inkAscent);
      reach(cx + w / 2, line.y - line.inkAscent);
      reach(cx - w / 2, line.y + line.inkDescent);
      reach(cx + w / 2, line.y + line.inkDescent);
    }
  }
  if (!glyphs.length) return;
  const ox = -(b.l + b.r) / 2;
  const oy = -(b.t + b.b) / 2;
  for (const g of glyphs) {
    g.x += ox;
    g.y += oy;
  }
  const half = Math.min(Math.PI, out.contentWidth / 2 / R);
  out.arc = { glyphs, up, cx: ox, cy: (up ? R : -R) + oy, R, half, band: out.contentHeight };
  out.contentWidth = b.r - b.l;
  out.contentHeight = b.b - b.t;
  // A fixed width is where the words wrap: bending them must not change it.
  if (!fixed) out.width = Math.max(size * 0.2, out.contentWidth) + out.pad.x * 2;
  out.height = out.contentHeight + out.pad.y * 2;
  out.block = out.ink = { l: -out.contentWidth / 2, r: out.contentWidth / 2, t: -out.contentHeight / 2, b: out.contentHeight / 2 };
}

// Per-glyph x offsets for a line, used to draw letter spacing when canvas
// letterSpacing is not available. Cached on the line object.
export function glyphOffsets(line, layout) {
  if (line.offsets) return line.offsets;
  const ctx = getCtx();
  const chars = Array.from(line.text);
  const offsets = [];
  let prefix = "";
  for (let i = 0; i < chars.length; i++) {
    let w;
    if (ctx) {
      prep(ctx, layout.font, 0);
      w = prefix ? ctx.measureText(prefix).width : 0;
    } else {
      w = approxWidth(prefix, Number(layout.font.match(/(\d+(?:\.\d+)?)px/)?.[1]) || 16);
    }
    offsets.push({ ch: chars[i], x: w + i * layout.spacing });
    prefix += chars[i];
  }
  line.offsets = offsets;
  return offsets;
}

export function measureBox(layer) {
  const l = layoutText(layer);
  return { w: l.width, h: l.height };
}

const round2 = (v) => Math.round(v * 100) / 100;

// Keeps text boxes in sync with their text. New layers keep their center.
// Otherwise the horizontal anchor follows the alignment (left edge, center,
// right edge) and the vertical anchor is the top while typing or reflowing
// and the center for style changes, all in the layer's rotated frame.
export function textNormalizer(layer, doc, prev) {
  if (layer.type !== "text") return undefined;
  const m = measureBox(layer);
  const w = round2(m.w);
  const h = round2(m.h);
  const dw = w - layer.w;
  const dh = h - layer.h;
  if (Math.abs(dw) < 0.01 && Math.abs(dh) < 0.01) return undefined;
  if (!prev) return { w, h };
  let sx = layer.align === "left" ? dw / 2 : layer.align === "right" ? -dw / 2 : 0;
  const reflow = prev.text !== layer.text || (layer.wrap === "fixed" && (prev.w !== layer.w || prev.wrap !== layer.wrap));
  let sy = reflow ? dh / 2 : 0;
  if (layer.flipX) sx = -sx;
  if (layer.flipY) sy = -sy;
  const r = ((layer.rotation || 0) * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { w, h, x: layer.x + sx * c - sy * s, y: layer.y + sx * s + sy * c };
}

// Registers the text normalizer on a store and re-measures once. Returns a
// dispose function. Pass the FontRegistry when there is one.
export function installTextNormalizer(store, fonts) {
  if (fonts) useFonts(fonts);
  const off = store.addNormalizer(textNormalizer);
  // Font loads trigger remeasures for every family (the font picker loads
  // dozens of samples); only a change to a font the text uses drops layouts.
  const onRemeasure = () => {
    if (fontsChanged()) bumpTextEpoch();
  };
  store.addEventListener("remeasure", onRemeasure);
  store.remeasure();
  return () => {
    off();
    store.removeEventListener("remeasure", onRemeasure);
  };
}
