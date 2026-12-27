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

// A move is { k, cx, cy, x, y }: k times as big around (cx, cy), then shifted.
const place = (b, m) => ({
  l: m.cx + (b.l - m.cx) * m.k + m.x,
  r: m.cx + (b.r - m.cx) * m.k + m.x,
  t: m.cy + (b.t - m.cy) * m.k + m.y,
  b: m.cy + (b.b - m.cy) * m.k + m.y,
});
const shift = (box, by) => by && { k: 1, cx: (box.l + box.r) / 2, cy: (box.t + box.b) / 2, ...by };

// The same move as an edit of a layer.
const patchFor = (m) => (l) => ({
  x: m.cx + (l.x - m.cx) * m.k + m.x,
  y: m.cy + (l.y - m.cy) * m.k + m.y,
  ...(m.k < 0.995 ? { ...grow(l, m.k * 0.98), w: l.w * m.k * 0.98, h: l.h * m.k * 0.98 } : {}),
});

// The move that brings a box inside a target box, smaller when it is too big.
function into(box, target) {
  const k = Math.min(1, (target.r - target.l) / Math.max(1, box.r - box.l), (target.b - target.t) / Math.max(1, box.b - box.t));
  const m = { ...shift(box, { x: 0, y: 0 }), k };
  return { ...m, ...(moveInto(place(box, m), target) || {}) };
}
export const bringInto = (box, target) => patchFor(into(box, target));

const join = (list) => list.reduce((a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) }));

// What moves as one: a text layer, or the whole group it is in. id -> unit.
function wordUnits(doc, texts) {
  const units = new Map();
  for (const l of texts) {
    const list = l.group ? doc.layers.filter((x) => x.group === l.group) : [l];
    const same = l.group && units.get(texts.find((x) => x.group === l.group).id);
    units.set(l.id, same || {
      ids: list.map((x) => x.id),
      group: !!l.group,
      locked: list.some((x) => x.locked),
      box: l.group ? join(list.filter((x) => !x.hidden).map(aabb)) : wordsBox(l),
    });
  }
  return units;
}

// The fix for one unit, as { layers, patch }. When the move would put its words
// on other words, those join in and all of them move as one block, so lines
// keep their order. solve(box) gives the move; others: units with the same
// problem, which are going to move too.
function moveTogether(units, unit, solve, others = []) {
  const all = [...new Set(units.values())];
  const goals = new Map(others.filter((o) => !o.locked).map((o) => [o, solve(o.box)]));
  const goal = (o) => (goals.get(o) ? place(o.box, goals.get(o)) : o.box);
  const set = new Set([unit]);
  let best = null;
  for (;;) {
    const list = [...set];
    const m = solve(join(list.map((u) => u.box)));
    // A group keeps its size: only plain text can be made smaller.
    if (!m || list.some((u) => u.locked || (u.group && m.k < 0.995))) return best;
    best = { layers: list.flatMap((u) => u.ids), patch: patchFor(m) };
    const hit = all.find((o) => !set.has(o) && list.some((u) => overlap(place(u.box, m), goal(o)) > overlap(u.box, o.box) + 1));
    if (!hit) return best;
    set.add(hit);
  }
}

// How far apart two boxes have to go when they grow j and k times around their
// own points a.x, a.y and b.x, b.y, so the gap between them grows with them:
// [times the distance across, times the distance down]. Only the side on which
// they are apart counts, so lines above each other stay where they are across.
function spreadOf(a, j, b, k) {
  const along = (lo, hi, at) => {
    const [p, m, q, n] = a[at] <= b[at] ? [a, j, b, k] : [b, k, a, j];
    const d = q[at] - p[at];
    const [x, y] = [p.box[hi] - p[at], q[at] - q.box[lo]];
    return { gap: d - x - y, by: d > 1 ? (x * m + y * n + (d - x - y) * Math.min(m, n)) / d : 1 };
  };
  const across = along("l", "r", "x");
  const down = along("t", "b", "y");
  const most = Math.max(j, k);
  return across.gap > down.gap ? [Math.min(most, across.by), 1] : [1, Math.min(most, down.by)];
}

// Small words made readable (size: the font size to reach), as fixes by layer
// id. Lines that would grow into each other grow as one block and move apart,
// so they keep their order and their gaps. When the block has no room it grows
// as far as it can, and it steps aside when it would cover other words.
const WORTH = 1.04; // growing less than this is not worth a fix
function growPlans(small, size, units, doc, inner) {
  const [w, hgt] = [doc.width * 0.94, doc.height * 0.94];
  // A line grows from the edge it is aligned to.
  const edge = (align, b) => (align === "left" ? b.l : align === "right" ? b.r : (b.l + b.r) / 2);
  const lines = small.map((l) => {
    const { box } = units.get(l.id);
    return { l, box, x: edge(l.align, box), y: (box.t + box.b) / 2 };
  });
  // The moves that take these lines to a font size.
  const grown = (list, to) => {
    const ks = list.map(({ l }) => Math.max(1, Math.min(to / l.size, w / l.w, hgt / l.h)));
    const s = [1, 1];
    for (let i = 1; i < list.length; i++) {
      for (let j = 0; j < i; j++) spreadOf(list[i], ks[i], list[j], ks[j]).forEach((v, n) => (s[n] = Math.max(s[n], v)));
    }
    const box = join(list.map((o) => o.box));
    const cx = edge(list.every((o) => o.l.align === list[0].l.align) ? list[0].l.align : "center", box);
    const cy = (box.t + box.b) / 2;
    return list.map((o, i) => ({ k: ks[i], cx: o.x, cy: o.y, x: (o.x - cx) * (s[0] - 1), y: (o.y - cy) * (s[1] - 1) }));
  };
  const boxAt = (list, moves) => join(list.map((o, i) => place(o.box, moves[i])));
  const by = (moves, d) => moves.map((m) => ({ ...m, x: m.x + d.x, y: m.y + d.y }));
  const block = (list) => {
    let moves = grown(list, size);
    if (list.length === 1) return { list, moves };
    const fits = (b) => b.r - b.l <= w && b.b - b.t <= hgt;
    if (!fits(boxAt(list, moves))) {
      let lo = Math.min(...list.map((o) => o.l.size));
      for (let hi = size, i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (fits(boxAt(list, grown(list, mid)))) lo = mid;
        else hi = mid;
      }
      moves = grown(list, Math.floor(lo));
    }
    // A block that was well inside the picture stays inside.
    const old = join(list.map((o) => o.box));
    const back = overlap(old, inner) > area(old) - 1 && moveInto(boxAt(list, moves), inner);
    return { list, moves: back ? by(moves, back) : moves };
  };
  // Do these lines, moved, cover more of another box than they did?
  const covers = (list, moves, box, move) => list.some((o, i) => overlap(place(o.box, moves[i]), move ? place(box, move) : box) > overlap(o.box, box) + 1);
  const meet = (a, moves, b) => b.list.some((o, i) => covers(a.list, moves, o.box, b.moves[i]));
  const worth = (b) => b.moves.some((m) => m.k > WORTH);

  let blocks = lines.map((o) => block([o])).filter(worth);
  for (let i = 0; i < blocks.length; i++) {
    const j = blocks.findIndex((o, n) => n !== i && meet(blocks[i], blocks[i].moves, o));
    if (j < 0) continue;
    const both = block([...blocks[i].list, ...blocks[j].list]);
    blocks = [both, ...blocks.filter((_, n) => n !== i && n !== j)];
    i = -1; // the bigger block may reach others
  }

  const plans = new Map();
  const growing = new Set(blocks.flatMap((b) => b.list.map((o) => units.get(o.l.id))));
  const still = [...new Set(units.values())].filter((u) => !growing.has(u));
  for (const b of blocks) {
    if (!worth(b)) continue;
    const hitAt = (moves) => {
      const u = still.find((x) => covers(b.list, moves, x.box));
      if (u) return u.box;
      const o = blocks.find((x) => x !== b && meet(b, moves, x));
      return o && boxAt(o.list, o.moves);
    };
    const hit = hitAt(b.moves);
    const off = hit && moveOff(boxAt(b.list, b.moves), hit, doc);
    if (off && !hitAt(by(b.moves, off))) b.moves = by(b.moves, off);
    const moves = new Map(b.list.map((o, i) => [o.l.id, b.moves[i]]));
    const patch = (l) => {
      const { k, x, y } = moves.get(l.id);
      return { ...(k > 1.005 ? grow(l, k) : {}), ...(x || y ? { x: l.x + x, y: l.y + y } : {}) };
    };
    for (const id of moves.keys()) plans.set(id, { label: moves.size > 1 ? "Make them bigger" : "Make it bigger", undo: "Bigger text", layers: [...moves.keys()], patch });
  }
  return plans;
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
// { label, undo, layers, patch(layer) } or null when there is no safe edit.
export function checkLayout(doc, preset = null) {
  const out = [];
  const guides = preset?.guides || [];
  const texts = doc.layers.filter((l) => l.type === "text" && !l.hidden && l.opacity > 0.1 && isWords(l));
  const ratio = doc.width / doc.height;
  // Banners and pictures shown as circles have their own rules; the size
  // rule is for things seen small in a list.
  const listed = ratio > 0.5 && ratio < 2.2 && !guides.some((g) => g.kind === "circle" || g.label === "TV");
  const badge = guides.find((g) => g.kind === "badge") || (Math.abs(ratio - 16 / 9) < 0.03 && !guides.length && (!preset || preset.custom || preset.group === "YouTube") ? { x: 0.862, y: 0.86, w: 0.115, h: 0.088 } : null);
  const zones = guides.filter((g) => g.kind === "zone");
  const safes = guides.filter((g) => g.kind === "safe");
  // The smallest safe area holds everywhere.
  const safe = safes.sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
  const circle = guides.find((g) => g.kind === "circle");
  const page = { l: 0, t: 0, r: doc.width, b: doc.height };
  const air = Math.min(doc.width, doc.height) * 0.03;
  const inner = { l: air, t: air, r: doc.width - air, b: doc.height - air };

  const units = wordUnits(doc, texts);
  const isCut = (box) => area(box) > 0 && (area(box) - overlap(box, page)) / area(box) > 0.05;
  const onBadge = (box) => !!badge && overlap(box, boxOf(badge, doc)) > area(boxOf(badge, doc)) * 0.12;
  const safeBox = safe ? boxOf(safe, doc) : null;
  const inZone = (box) => {
    if (!zones.length && !(safe && !(safe.w === 1 && safe.h === 1))) return false;
    const covered = zones.length ? zones.reduce((n, z) => n + overlap(box, boxOf(z, doc)), 0) : area(box) - overlap(box, safeBox);
    return covered > area(box) * 0.1;
  };
  const problem = (box) => (isCut(box) ? "cut" : onBadge(box) ? "badge" : inZone(box) ? "zone" : "");
  const kinds = new Map(texts.map((l) => [l.id, problem(wordsBox(l))]));
  const same = (kind) => texts.filter((l) => kinds.get(l.id) === kind).map((l) => units.get(l.id));
  const fix = (l, kind, solve, label) => {
    const f = moveTogether(units, units.get(l.id), solve, same(kind));
    return f && { label, undo: "Move text", ...f };
  };

  const min = (READABLE * doc.width) / SEEN_AT;
  const small = listed ? texts.filter((l) => l.size < min) : [];
  // Making only the words of a group bigger would break it.
  const bigger = growPlans(small.filter((l) => !l.locked && !l.group), Math.ceil(min), units, doc, inner);

  for (const l of texts) {
    const box = wordsBox(l);
    const kind = kinds.get(l.id);
    if (small.includes(l)) {
      out.push({
        id: "small",
        level: "fix",
        layer: l.id,
        title: `${quote(l)} is too small`,
        text: "Nobody can read it in a list or on a phone.",
        fix: bigger.get(l.id) || null,
      });
    }
    if (kind === "cut") {
      out.push({ id: "cut", level: "fix", layer: l.id, title: `${quote(l)} is cut off`, text: "Part of it is outside the picture.", fix: fix(l, kind, (b) => into(b, inner), "Bring it back in") });
      continue;
    }
    if (kind === "badge") {
      const off = (b) => shift(b, moveOff(b, boxOf(badge, doc), doc, doc.width * 0.012));
      out.push({ id: "badge", level: "fix", layer: l.id, title: `The video length covers ${quote(l)}`, text: "YouTube puts it in the bottom right corner.", fix: fix(l, kind, off, "Move it clear") });
      continue;
    }
    if (kind === "zone") {
      out.push({ id: "zone", level: "fix", layer: l.id, title: `${quote(l)} is outside the safe zone`, text: zones.length ? "The app's own buttons and titles cover it." : "Phones or desktops cut it off.", fix: safeBox && fix(l, kind, (b) => into(b, safeBox), "Move it in") });
      continue;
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
        fix: l.locked ? null : { label: "Add an outline", undo: "Outline", layers: [l.id], patch: (x) => ({ stroke: { on: true, color: edge, width: Math.max(2, Math.round(x.size * 0.07)) } }) },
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
    const done = new Set();
    for (;;) {
      const i = checkLayout(doc, preset).find((x) => x.id === id && x.fix && !done.has(x.layer));
      if (!i) break;
      done.add(i.layer);
      for (const l of doc.layers) {
        if (!i.fix.layers.includes(l.id)) continue;
        const { stroke, stroke2, bg, ...rest } = i.fix.patch(l);
        Object.assign(l, rest);
        if (stroke) Object.assign(l.stroke, stroke);
        if (stroke2) Object.assign(l.stroke2, stroke2);
        if (bg) Object.assign(l.bg, bg);
      }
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
        if (i.fix.layers.some((id) => done.has(id)) || !applyFix(ctx, i)) continue;
        for (const id of i.fix.layers) done.add(id);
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
  return ctx.store.patch(issue.fix.layers, (l) => issue.fix.patch(l), { label: issue.fix.undo });
}
