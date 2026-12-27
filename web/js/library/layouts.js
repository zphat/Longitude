// Layouts: starting points with photo slots, each an ordinary design you can
// change in every part. They are drawn at one size and fitted to the canvas
// they are used on (library/adapt.js), so they are data only: no pictures.
//
// Mods add their own with api.layouts.register({ id, label, width, height,
// for, background, layers }).

import { layouts } from "../features/presets.js";
import { createLayer, createDoc } from "../core/model.js";
import { measureBox, textPad } from "../core/textlayout.js";
import { styleById, styleProps } from "./textstyles.js";
import { adaptDoc } from "./adapt.js";

export { layouts };

// ---- short forms for the data below ------------------------------------------

const words = (text, style, x, y, size, extra = {}) => ({ type: "text", text, x, y, size, ...styleProps(styleById(style).look, size), ...extra });
const shape = (kind, x, y, w, h, color, extra = {}) => ({ type: "shape", shape: kind, x, y, w, h, fill: { on: true, color }, ...extra });
const slot = (kind, name, x, y, w, h, extra = {}) => ({ type: "image", slot: kind, name, x, y, w, h, ...extra });
const fade = (x, y, w, h, angle, from, to = "#00000000") => shape("rect", x, y, w, h, "#000000", { name: "Fade", gradient: { on: true, from, to, angle } });
const sticker = (width, color = "#ffffff") => ({ outline: { on: true, color, width } });
const gradient = (from, to, angle = 135) => ({ kind: "gradient", from, to, angle });
const plain = (color) => ({ kind: "color", color });

// ---- wide: video thumbnails ----------------------------------------------------

const WIDE = [
  {
    id: "big-reaction",
    label: "Big reaction",
    background: gradient("#7a1016", "#16060a", 120),
    layers: () => [
      shape("rays", 640, 360, 1280, 720, "#ffffff12", { name: "Rays", params: { count: 16, turn: 8 } }),
      slot("person", "You", 952, 396, 580, 648, sticker(12)),
      words("I was", "headline", 330, 216, 176),
      words("wrong", "yellow-punch", 372, 432, 246, { rotation: -3 }),
    ],
  },
  {
    id: "point-at-it",
    label: "Point at it",
    background: plain("#22282b"),
    layers: () => [
      slot("photo", "Photo", 640, 360, 1280, 720),
      fade(640, 590, 1280, 260, 0, "#000000d9"),
      { type: "shape", shape: "ellipse", name: "Circle", x: 850, y: 270, w: 290, h: 270, fill: { on: false }, stroke: { on: true, color: "#ff2d2d", width: 16 } },
      { type: "arrow", name: "Arrow", x: 560, y: 330, w: 300, h: 170, a: [0.05, 0.92], b: [0.95, 0.2], c: [0.42, 0.1], color: "#ff2d2d", width: 20 },
      words("What is this?", "headline", 640, 610, 150),
    ],
  },
  {
    id: "text-behind",
    label: "Text behind",
    background: plain("#2a3438"),
    layers: () => [
      slot("photo", "Background", 640, 360, 1280, 720),
      fade(640, 200, 1280, 400, 180, "#00000080"),
      words("Tokyo", "headline", 640, 290, 430, { stroke: { on: false }, color: "#ffffff" }),
      slot("person", "You", 640, 420, 560, 600),
    ],
  },
  {
    id: "is-it-real",
    label: "Case file",
    background: plain("#e9e2d0"),
    layers: () => [
      shape("rect", 640, 360, 1280, 720, "#d9cfb6", { name: "Desk edge", gradient: { on: true, from: "#00000000", to: "#7a6a4059", angle: 180 } }),
      shape("rect", 356, 372, 560, 610, "#ffffff", { name: "Print", rotation: -4, shadow: { on: true, dx: 0, dy: 16, blur: 40, color: "#3a2f12", opacity: 0.4 } }),
      slot("photo", "Photo", 353, 340, 504, 480, { rotation: -4 }),
      words("Is this", "headline", 942, 196, 132, { color: "#1a1a17", stroke: { on: false }, shadow: { on: false } }),
      words("a scam?", "headline", 942, 350, 172, { color: "#d3222a", stroke: { on: false }, shadow: { on: false } }),
      words("Case 07", "alert", 942, 526, 68, { rotation: -5, bg: { on: true, color: "#1a1a17", opacity: 1, padX: 22, padY: 4, radius: 6 } }),
    ],
  },
  {
    id: "versus",
    label: "Versus",
    background: gradient("#1f5bff", "#0d2a86", 160),
    layers: () => [
      shape("rect", 1090, 360, 860, 1100, "#e5202b", { name: "Right side", rotation: 9 }),
      slot("person", "Left", 296, 410, 520, 620),
      slot("person", "Right", 984, 410, 520, 620),
      shape("burst", 640, 330, 300, 280, "#ffe14d", { stroke: { on: true, color: "#111111", width: 12 }, params: { points: 14, inner: 0.76 } }),
      words("VS", "headline", 640, 332, 160, { color: "#111111", stroke: { on: false }, shadow: { on: false } }),
    ],
  },
  {
    id: "before-after",
    label: "Before and after",
    background: plain("#15191b"),
    layers: () => [
      slot("photo", "Before", 317, 360, 634, 720),
      slot("photo", "After", 963, 360, 634, 720),
      shape("rect", 640, 360, 12, 720, "#ffffff", { name: "Divider" }),
      words("Before", "alert", 200, 84, 64, { bg: { on: true, color: "#111111", opacity: 1, padX: 22, padY: 4, radius: 8 } }),
      words("After", "marker-pill", 1110, 84, 70),
      shape("ellipse", 640, 360, 136, 136, "#ffffff", { name: "Badge" }),
      { type: "arrow", name: "Arrow", x: 640, y: 360, w: 84, h: 60, a: [0.02, 0.5], b: [0.98, 0.5], color: "#111111", width: 14, headSize: 2.6 },
    ],
  },
  {
    id: "day-count",
    label: "Challenge day",
    background: plain("#101416"),
    layers: () => [
      slot("photo", "Photo", 640, 360, 1280, 720),
      fade(400, 360, 800, 720, 90, "#050607f2"),
      words("Day", "headline", 196, 190, 150),
      words("30", "fire", 268, 420, 400),
    ],
  },
  {
    id: "screenshot",
    label: "Screenshot story",
    background: gradient("#0f3b36", "#06110f", 140),
    layers: () => [
      slot("photo", "Screenshot", 452, 300, 760, 440, { rotation: -3, radius: 24, ...sticker(10) }),
      slot("person", "You", 1040, 420, 460, 600),
      words("They lied", "alert", 452, 610, 124, { rotation: -2 }),
    ],
  },
  {
    id: "top-five",
    label: "Top list",
    background: gradient("#3b1fa8", "#130a3a", 150),
    layers: () => [
      words("Top 5", "yellow-punch", 640, 156, 226),
      slot("photo", "First", 226, 480, 372, 380, { radius: 28, ...sticker(8) }),
      slot("photo", "Second", 640, 480, 372, 380, { radius: 28, ...sticker(8) }),
      slot("photo", "Third", 1054, 480, 372, 380, { radius: 28, ...sticker(8) }),
    ],
  },
  {
    id: "headline-news",
    label: "News bar",
    background: plain("#1b2124"),
    layers: () => [
      slot("photo", "Photo", 640, 360, 1280, 720),
      fade(640, 540, 1280, 360, 0, "#000000e6"),
      shape("rect", 14, 520, 28, 260, "#e5202b", { name: "Bar" }),
      words("New report", "alert", 84, 432, 54, { align: "left" }),
      words("Nobody saw this\ncoming", "clean", 70, 562, 104, { align: "left", weight: 900, font: "Montserrat", lineHeight: 0.98 }),
    ],
  },
  {
    id: "how-to",
    label: "Clean how-to",
    background: plain("#f4f3ee"),
    layers: () => [
      slot("photo", "Photo", 924, 360, 600, 600, { radius: 40 }),
      words("Step by step", "marker-pill", 92, 176, 46, { align: "left" }),
      words("Fix it\nin ten\nminutes", "clean", 80, 420, 112, { align: "left", color: "#14181a", shadow: { on: false }, weight: 900, lineHeight: 0.98 }),
    ],
  },
  {
    id: "boss-fight",
    label: "Game moment",
    background: gradient("#ff8a1c", "#b3121d", 160),
    layers: () => [
      shape("speed", 640, 360, 1280, 720, "#2a0508", { name: "Speed lines", params: { count: 70, clear: 0.7 } }),
      slot("person", "Character", 640, 400, 620, 640, sticker(12)),
      words("Impossible", "comic", 640, 596, 210, { rotation: -3 }),
    ],
  },
];

// ---- square: covers and posts ----------------------------------------------------

const SQUARE = [
  {
    id: "podcast-face",
    label: "Podcast cover",
    background: gradient("#ffb84d", "#ff5b3a", 160),
    layers: () => [
      words("The\nLate Call", "clean", 72, 224, 138, { align: "left", font: "Unbounded", weight: 800, color: "#1c0b06", shadow: { on: false }, lineHeight: 1 }),
      slot("person", "Host", 610, 700, 680, 600),
      words("Every Friday", "marker-pill", 92, 916, 46, { align: "left", color: "#fff4e6", bg: { on: true, color: "#1c0b06", opacity: 1, padX: 22, padY: 10, radius: 40 } }),
    ],
  },
  {
    id: "playlist-sun",
    label: "Playlist",
    background: gradient("#251a5e", "#ff5f7a", 180),
    layers: () => [
      shape("ellipse", 500, 470, 560, 560, "#ffd36b", { name: "Sun", gradient: { on: true, from: "#ffe89a", to: "#ff6a5e", angle: 180 } }),
      shape("rect", 500, 566, 620, 14, "#251a5e", { name: "Line" }),
      shape("rect", 500, 616, 620, 22, "#3c2065", { name: "Line" }),
      shape("rect", 500, 676, 620, 34, "#5b286c", { name: "Line" }),
      words("Night drive", "clean", 500, 862, 116, { font: "Righteous", weight: 400, color: "#ffffff", shadow: { on: false } }),
    ],
  },
  {
    id: "album-photo",
    label: "Album",
    background: plain("#1a1d1f"),
    layers: () => [
      slot("photo", "Photo", 500, 500, 1000, 1000),
      fade(500, 800, 1000, 400, 0, "#000000cc"),
      words("Slow light", "clean", 64, 846, 118, { align: "left", font: "Syne", weight: 800, shadow: { on: false } }),
      words("Your name", "clean", 66, 934, 40, { align: "left", weight: 700, color: "#ffffffcc", shadow: { on: false }, letterSpacing: 40 }),
    ],
  },
  {
    id: "episode-number",
    label: "Episode",
    background: plain("#d1ff4a"),
    layers: () => [
      words("12", "headline", 340, 286, 460, { font: "Archivo Black", color: "#0f1412", stroke: { on: false }, shadow: { on: false }, letterSpacing: -50 }),
      slot("photo", "Guest", 690, 680, 500, 500, { frame: "ellipse", ...sticker(14, "#0f1412") }),
      words("with\nyour\nguest", "clean", 72, 806, 84, { align: "left", color: "#0f1412", shadow: { on: false }, lineHeight: 0.98 }),
    ],
  },
  {
    id: "type-poster",
    label: "Type poster",
    background: plain("#e8402a"),
    layers: () => [
      words("Loud\nthoughts\nonly", "clean", 64, 420, 176, { align: "left", font: "Archivo Black", weight: 400, color: "#fff3e2", shadow: { on: false }, lineHeight: 0.92, letterSpacing: -30 }),
      shape("rect", 500, 846, 872, 6, "#fff3e2", { name: "Rule" }),
      words("A show about saying it", "clean", 64, 902, 48, { align: "left", color: "#fff3e2", shadow: { on: false } }),
    ],
  },
];

const BUILT_IN = new Set();
for (const def of [...WIDE.map((d) => ({ width: 1280, height: 720, for: "wide", ...d })), ...SQUARE.map((d) => ({ width: 1000, height: 1000, for: "square", ...d }))]) {
  if (layouts.has(def.id)) continue; // a mod took the name
  layouts.register(def);
  BUILT_IN.add(def.id);
}

// ---- using them -----------------------------------------------------------------

export const shapeOf = (w, h) => (w / h > 1.2 ? "wide" : w / h > 0.85 ? "square" : "tall");

// The layouts to offer for a canvas, best matches first. Every layout can be
// fitted to every shape; tall canvases start from the ones that stack well.
const STACKS = new Set(["big-reaction", "is-it-real", "screenshot", "boss-fight", "point-at-it", "day-count", "podcast-face", "album-photo", "type-poster", "playlist-sun"]);
export function layoutsFor(w, h) {
  const kind = shapeOf(w, h);
  // The built-in ones first; a mod may have registered before this file ran.
  const list = layouts.list().sort((a, b) => BUILT_IN.has(b.id) - BUILT_IN.has(a.id));
  if (kind === "tall") return list.filter((l) => STACKS.has(l.id) || l.for === "tall" || !BUILT_IN.has(l.id));
  const fits = (l) => (l.for || shapeOf(l.width, l.height)) === kind;
  return [...list.filter(fits), ...list.filter((l) => !fits(l) && (STACKS.has(l.id) || !BUILT_IN.has(l.id)))];
}

// The words the layouts come with, to tell them from words someone typed.
export function layoutWords() {
  const out = new Set(["Your text"]);
  for (const def of layouts.list()) {
    try {
      for (const l of typeof def.layers === "function" ? def.layers() : def.layers) if (l.text) out.add(l.text);
    } catch {}
  }
  return out;
}

const memo = new Map();

// A design made from a layout for a W x H canvas (new layer ids every time).
// Its fonts load first: the words are measured to place them.
export async function layoutDoc(id, W, H, fonts = null) {
  const def = layouts.get(id);
  if (!def) return null;
  let base = memo.get(id);
  if (base?.def !== def) {
    const raw = typeof def.layers === "function" ? def.layers() : def.layers;
    const doc = createDoc({ width: def.width, height: def.height, background: def.background });
    doc.layers = raw.map((l) => createLayer(l.type, { ...l, name: l.name || (l.type === "text" ? "" : undefined) })).filter(Boolean);
    await fonts?.ensureDoc?.(doc).catch?.(() => {});
    for (const l of doc.layers) {
      if (l.type !== "text") continue;
      const m = measureBox(l);
      l.w = m.w;
      l.h = m.h;
      // Left-aligned words give their left edge as x in the data above.
      if (l.align === "left") l.x += m.w / 2 - textPad(l).x;
    }
    memo.set(id, (base = { def, doc }));
  }
  return adaptDoc(base.doc, W, H);
}
