// Thumbnail check: looks at a design the way a viewer meets it (small, with
// the platform's own buttons on top) and says what will not work there. Most
// findings come with a fix that is one normal, undoable edit. Loaded with the
// feed preview (ui/feedpreview.js), which lists them.

import { aabb } from "../core/geometry.js";
import { displayText } from "../core/textlayout.js";
import { renderToCanvas } from "../core/render.js";
import { emptySlots } from "../editor/slots.js";

// How wide the design is where it is shown smallest and still has to be read:
// YouTube's "Up next" list (168 px) and a cover in a Spotify grid (about 160).
const SEEN_AT = 168;
const READABLE = 9; // px, font size at that width
const MOST_WORDS = 8;
const SAMPLE = 320; // px, the picture contrast is measured on

// ---- color ------------------------------------------------------------------------

export function rgbOf(hex) {
  const s = String(hex || "").replace("#", "");
  const f = s.length < 6 ? [...s].map((c) => c + c).join("") : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0);
}

export function luminance([r, g, b]) {
  const c = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

export function contrast(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const mix = (a, b) => a.map((v, i) => (v + b[i]) / 2);

// ---- boxes --------------------------------------------------------------------------

const area = (b) => Math.max(0, b.r - b.l) * Math.max(0, b.b - b.t);
const overlap = (a, b) => area({ l: Math.max(a.l, b.l), r: Math.min(a.r, b.r), t: Math.max(a.t, b.t), b: Math.min(a.b, b.b) });
const boxOf = (g, doc) => ({ l: g.x * doc.width, t: g.y * doc.height, r: (g.x + g.w) * doc.width, b: (g.y + g.h) * doc.height });

// The box of the letters: the layer's box without its air.
function wordsBox(l) {
  const b = aabb(l);
  const px = Math.min(l.size * 0.12, (b.r - b.l) * 0.1);
  const py = Math.min(l.size * 0.16, (b.b - b.t) * 0.16);
  return { l: b.l + px, r: b.r - px, t: b.t + py, b: b.b - py };
}

// The smallest move that takes box a off box b and keeps it on the canvas.
export function moveOff(a, b, doc, gap = 0) {
  const moves = [
    { x: b.l - gap - a.r, y: 0 },
    { x: b.r + gap - a.l, y: 0 },
    { x: 0, y: b.t - gap - a.b },
    { x: 0, y: b.b + gap - a.t },
  ];
  const fits = (m) => a.l + m.x >= 0 && a.r + m.x <= doc.width && a.t + m.y >= 0 && a.b + m.y <= doc.height;
  const ok = moves.filter(fits).sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
  return ok[0] || null;
}

// The move that brings box a inside box b, or null when it is too big for it.
export function moveInto(a, b) {
  if (a.r - a.l > b.r - b.l + 0.5 || a.b - a.t > b.b - b.t + 0.5) return null;
  return { x: Math.max(0, b.l - a.l) + Math.min(0, b.r - a.r), y: Math.max(0, b.t - a.t) + Math.min(0, b.b - a.b) };
}

// The edit that brings a layer's words (box) inside a target box: moved, and
// made smaller when they are too big for it.
export function bringInto(box, target) {
  const k = Math.min(1, (target.r - target.l) / Math.max(1, box.r - box.l), (target.b - target.t) / Math.max(1, box.b - box.t));
  const cx = (box.l + box.r) / 2;
  const cy = (box.t + box.b) / 2;
  const hw = ((box.r - box.l) / 2) * k;
  const hh = ((box.b - box.t) / 2) * k;
  const m = moveInto({ l: cx - hw, r: cx + hw, t: cy - hh, b: cy + hh }, target) || { x: 0, y: 0 };
  return (l) => ({ x: l.x + m.x, y: l.y + m.y, ...(k < 0.995 ? grow(l, k * 0.98) : {}) });
}

const quote = (l) => {
  const s = displayText(l).replace(/\s+/g, " ").trim();
  return `“${s.length > 22 ? `${s.slice(0, 21).trim()}…` : s}”`;
};
const words = (l) => displayText(l).split(/[\s/|·•]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
// Emoji and symbols are pictures, not words to read.
const isWords = (l) => words(l).length > 0;

// ---- the checks ------------------------------------------------------------------------

// Everything that needs no pixels. preset: the design's size preset or null.
// Returns [{ id, level: "fix" | "tip", title, text, layer, fix }], where fix is
// { label, undo, patch(layer) }.
export function checkLayout(doc, preset = null) {
  const out = [];
  const guides = preset?.guides || [];
  const texts = doc.layers.filter((l) => l.type === "text" && !l.hidden && l.opacity > 0.1 && isWords(l));
  const ratio = doc.width / doc.height;
  // Banners and pictures shown as circles have their own rules; the size
  // rule is for things seen small in a list.
  const listed = ratio > 0.5 && ratio < 2.2 && !guides.some((g) => g.kind === "circle" || g.label === "TV");
  const badge = guides.find((g) => g.kind === "badge") || (Math.abs(ratio - 16 / 9) < 0.03 && !guides.length ? { x: 0.862, y: 0.86, w: 0.115, h: 0.088 } : null);
  const zones = guides.filter((g) => g.kind === "zone");
  const safes = guides.filter((g) => g.kind === "safe");
  // The smallest safe area holds everywhere.
  const safe = safes.sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
  const circle = guides.find((g) => g.kind === "circle");
  const page = { l: 0, t: 0, r: doc.width, b: doc.height };
  const air = Math.min(doc.width, doc.height) * 0.03;
  const inner = { l: air, t: air, r: doc.width - air, b: doc.height - air };

  for (const l of texts) {
    const box = wordsBox(l);
    const shift = (m) => (x) => ({ x: x.x + m.x, y: x.y + m.y });
    const min = (READABLE * doc.width) / SEEN_AT;
    if (listed && l.size < min) {
      const k = Math.min(min / l.size, (doc.width * 0.94) / l.w, (doc.height * 0.94) / l.h);
      out.push({
        id: "small",
        level: "fix",
        layer: l.id,
        title: `${quote(l)} is too small`,
        text: "Nobody can read it in a list or on a phone.",
        fix: k > 1.04 ? { label: "Make it bigger", undo: "Bigger text", patch: (x) => grow(x, k) } : null,
      });
    }
    const off = area(box) - overlap(box, page);
    if (area(box) && off / area(box) > 0.05) {
      out.push({ id: "cut", level: "fix", layer: l.id, title: `${quote(l)} is cut off`, text: "Part of it is outside the picture.", fix: { label: "Bring it back in", undo: "Move text", patch: bringInto(box, inner) } });
      continue;
    }
    if (badge) {
      const b = boxOf(badge, doc);
      if (overlap(box, b) > area(b) * 0.12) {
        const m = moveOff(box, b, doc, doc.width * 0.012);
        out.push({ id: "badge", level: "fix", layer: l.id, title: `The video length covers ${quote(l)}`, text: "YouTube puts it in the bottom right corner.", fix: m && { label: "Move it clear", undo: "Move text", patch: shift(m) } });
        continue;
      }
    }
    if (zones.length || (safe && !(safe.w === 1 && safe.h === 1))) {
      const s = safe ? boxOf(safe, doc) : null;
      const covered = zones.length ? zones.reduce((n, z) => n + overlap(box, boxOf(z, doc)), 0) : area(box) - overlap(box, s);
      if (covered > area(box) * 0.1) {
        out.push({ id: "zone", level: "fix", layer: l.id, title: `${quote(l)} is outside the safe zone`, text: zones.length ? "The app's own buttons and titles cover it." : "Phones or desktops cut it off.", fix: s && { label: "Move it in", undo: "Move text", patch: bringInto(box, s) } });
        continue;
      }
    }
    if (circle) {
      const cx = circle.cx * doc.width;
      const cy = circle.cy * doc.height;
      const r = circle.r * Math.min(doc.width, doc.height);
      if ([[box.l, box.t], [box.r, box.t], [box.l, box.b], [box.r, box.b]].some(([x, y]) => Math.hypot(x - cx, y - cy) > r * 1.02)) {
        out.push({ id: "circle", level: "fix", layer: l.id, title: `${quote(l)} runs out of the circle`, text: "This picture is shown round.", fix: null });
      }
    }
  }

  const count = texts.reduce((n, l) => n + words(l).length, 0);
  if (listed && count > MOST_WORDS) out.push({ id: "words", level: "tip", title: `${count} words is a lot`, text: "Three to five big ones read faster.", fix: null });

  for (const l of doc.layers) {
    if (l.type !== "image" || !l.asset || l.hidden || !l.natW) continue;
    const k = Math.max(l.w / (l.natW * l.crop.w), l.h / (l.natH * l.crop.h));
    if (k > 1.6 && l.w * l.h > doc.width * doc.height * 0.12) {
      out.push({ id: "soft", level: "tip", layer: l.id, title: `${l.name || "A photo"} may look soft`, text: `It is shown at ${Math.round(k * 10) / 10}× its real size. A bigger file stays sharp.`, fix: null });
    }
  }
  const empty = emptySlots(doc);
  if (empty.length) {
    out.push({ id: "empty", level: "tip", layer: empty[0].id, title: empty.length === 1 ? "One photo place is still empty" : `${empty.length} photo places are still empty`, text: "Empty places are left out of the exported image.", fix: null });
  }
  return out;
}

// Text k times as big, with everything sized in pixels along with it.
function grow(l, k) {
  const r = (v) => Math.round(v * k * 10) / 10;
  return {
    size: Math.round(l.size * k),
    stroke: { width: r(l.stroke.width) },
    stroke2: { width: r(l.stroke2.width) },
    bg: { padX: r(l.bg.padX), padY: r(l.bg.padY), radius: r(l.bg.radius) },
    ...(l.wrap === "fixed" ? { w: l.w * k } : {}),
  };
}

// What carries the words' edges: an outline, a colored box, or a dark shadow.
function backedUp(l, color) {
  const strong = (on, c) => on && contrast(color, rgbOf(c)) >= 3;
  if (l.bg.on && l.bg.opacity > 0.6) return strong(true, l.bg.color);
  return strong(l.stroke.on && l.stroke.width >= l.size * 0.025, l.stroke.color) || strong(l.stroke2.on && l.stroke2.width >= l.size * 0.04, l.stroke2.color);
}

// Words against what is behind them. data: RGBA bytes of the design without
// its words, w x h px.
export function checkContrast(doc, data, w, h) {
  const out = [];
  const k = w / doc.width;
  for (const l of doc.layers) {
    if (l.type !== "text" || l.hidden || l.opacity <= 0.1 || !isWords(l)) continue;
    const color = l.gradient.on ? mix(rgbOf(l.gradient.from), rgbOf(l.gradient.to)) : rgbOf(l.color);
    if (backedUp(l, color)) continue;
    let low = 0;
    let n = 0;
    let sum = 0;
    if (l.bg.on && l.bg.opacity > 0.6) {
      n = 1;
      low = 1;
      sum = luminance(rgbOf(l.bg.color));
    } else {
      const b = wordsBox(l);
      const x0 = Math.max(0, Math.floor(b.l * k));
      const x1 = Math.min(w, Math.ceil(b.r * k));
      const y0 = Math.max(0, Math.floor(b.t * k));
      const y1 = Math.min(h, Math.ceil(b.b * k));
      const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 2500)));
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = (y * w + x) * 4;
          if (data[i + 3] < 128) continue;
          const px = [data[i], data[i + 1], data[i + 2]];
          sum += luminance(px);
          if (contrast(color, px) < 2.4) low++;
          n++;
        }
      }
    }
    if (n && low / n > 0.3) {
      // The outline that stands out from the words themselves.
      const edge = contrast(color, [0, 0, 0]) >= contrast(color, [255, 255, 255]) ? "#000000" : "#ffffff";
      out.push({
        id: "contrast",
        level: "fix",
        layer: l.id,
        title: `${quote(l)} blends into the background`,
        text: "An outline makes it stand out.",
        fix: { label: "Add an outline", undo: "Outline", patch: (x) => ({ stroke: { on: true, color: edge, width: Math.max(2, Math.round(x.size * 0.07)) } }) },
      });
    }
  }
  return out;
}

const ORDER = ["cut", "badge", "zone", "circle", "small", "contrast", "empty", "words", "soft"];

// A design that was just fitted to a new size: words the platform would cover
// or cut go where they show. Changes the doc's own layers (not in a store yet).
export function settle(doc, preset) {
  for (const id of ["cut", "zone", "badge"]) {
    for (const i of checkLayout(doc, preset)) {
      const l = i.id === id && i.fix && doc.layers.find((x) => x.id === i.layer);
      if (!l || l.group) continue;
      const { stroke, stroke2, bg, ...rest } = i.fix.patch(l);
      const k = rest.size ? rest.size / l.size : 1;
      Object.assign(l, rest);
      Object.assign(l.stroke, stroke);
      Object.assign(l.stroke2, stroke2);
      Object.assign(l.bg, bg);
      if (k !== 1) l.h *= k;
      if (k !== 1 && l.wrap !== "fixed") l.w *= k;
    }
  }
  return doc;
}

export async function checkDesign(ctx, doc = ctx.store.doc) {
  const preset = doc.preset ? ctx.presets?.get?.(doc.preset) || null : null;
  const found = checkLayout(doc, preset);
  try {
    const bare = { ...doc, layers: doc.layers.filter((l) => l.type !== "text") };
    const c = await renderToCanvas(bare, { scale: Math.min(1, SAMPLE / Math.max(doc.width, doc.height)), assets: ctx.assets, fonts: ctx.fonts });
    found.push(...checkContrast(doc, c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, c.width, c.height));
  } catch (err) {
    console.warn("The contrast check could not run.", err);
  }
  return found.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}

// Every fix there is, as one undo step. A fix can bring up another (bigger
// words reach the edge), so it looks again until nothing changes: size first,
// since it moves the edges, then one move per layer and round.
const FIRST = { small: 0, contrast: 1 };
export async function fixAll(ctx) {
  const { store } = ctx;
  const doc = store.doc;
  let n = 0;
  store.begin("Fix all");
  try {
    for (let round = 0; round < 6; round++) {
      const list = (await checkDesign(ctx)).filter((i) => i.fix).sort((a, b) => (FIRST[a.id] ?? 2) - (FIRST[b.id] ?? 2));
      if (store.doc.id !== doc.id) break;
      const done = new Set();
      for (const i of list) {
        if (done.has(i.layer) || !applyFix(ctx, i)) continue;
        done.add(i.layer);
        n++;
      }
      if (!done.size) break;
    }
  } finally {
    if (store.doc.id === doc.id) store.commit();
  }
  return n;
}

export function applyFix(ctx, issue) {
  if (!issue?.fix || !ctx.store.get(issue.layer)) return false;
  return ctx.store.patch(issue.layer, (l) => issue.fix.patch(l), { label: issue.fix.undo });
}
