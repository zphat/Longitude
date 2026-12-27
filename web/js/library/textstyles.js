// One-click text looks. Widths and offsets are parts of the letter height, so
// a look is the same at any size. A look sets everything about the letters
// (font, colors, outlines, pill, shadow, glow) and leaves the words, the size,
// the place and the alignment alone.

import { clampNum } from "../core/model.js";

const NONE = { on: false };

// p(...) fills in what a look does not use, so changing looks leaves nothing behind.
function p(look) {
  return {
    font: "Anton",
    weight: 400,
    italic: false,
    color: "#ffffff",
    gradient: NONE,
    stroke: NONE,
    stroke2: NONE,
    bg: NONE,
    shadow: NONE,
    glow: NONE,
    uppercase: true,
    lineHeight: 1.05,
    letterSpacing: 0,
    ...look,
  };
}

const edge = (width, color = "#000000") => ({ on: true, color, width });
const drop = (dy, blur, opacity = 0.7, dx = 0, color = "#000000") => ({ on: true, dx, dy, blur, color, opacity });

export const TEXT_STYLES = [
  { id: "headline", label: "Headline", look: p({ stroke: edge(0.075), shadow: drop(0.05, 0.1, 0.6) }) },
  { id: "yellow-punch", label: "Punch", look: p({ color: "#ffe14d", stroke: edge(0.08), shadow: drop(0.055, 0.03, 0.9) }) },
  { id: "alert", label: "Alert", look: p({ font: "Archivo Black", color: "#ffffff", bg: { on: true, color: "#e5202b", opacity: 1, padX: 0.22, padY: 0.02, radius: 0.08 }, letterSpacing: -10 }) },
  { id: "marker-pill", label: "Label", look: p({ font: "Longitude Meridian", color: "#0d0f10", bg: { on: true, color: "#d1ff4a", opacity: 1, padX: 0.24, padY: 0.06, radius: 0.16 } }) },
  { id: "meme", label: "Meme", look: p({ font: "Impact", stroke: edge(0.055) }) },
  { id: "sticker", label: "Sticker", look: p({ font: "Luckiest Guy", color: "#ff4fa3", stroke: edge(0.09, "#ffffff"), stroke2: edge(0.05, "#16181a"), shadow: drop(0.06, 0.08, 0.45) }) },
  { id: "comic", label: "Comic", look: p({ font: "Bangers", color: "#ffe14d", stroke: edge(0.06), stroke2: edge(0.045, "#ff3b30"), letterSpacing: 20 }) },
  { id: "fire", label: "Heat", look: p({ gradient: { on: true, from: "#ffe45c", to: "#ff4a1c", angle: 180 }, stroke: edge(0.07, "#2a0705"), glow: { on: true, color: "#ff5a1f", size: 0.18, opacity: 0.55 } }) },
  { id: "ice", label: "Ice", look: p({ font: "Russo One", gradient: { on: true, from: "#ffffff", to: "#59c8ff", angle: 180 }, stroke: edge(0.06, "#06283f"), shadow: drop(0.05, 0.1, 0.5) }) },
  { id: "gold", label: "Gold", look: p({ font: "Archivo Black", gradient: { on: true, from: "#fff3b0", to: "#c98a1b", angle: 180 }, stroke: edge(0.045, "#3a2205"), shadow: drop(0.05, 0.12, 0.6), letterSpacing: -10 }) },
  { id: "neon", label: "Neon", look: p({ font: "Righteous", color: "#f6ffe0", uppercase: false, glow: { on: true, color: "#9dff1f", size: 0.24, opacity: 0.95 } }) },
  { id: "synth", label: "Synth", look: p({ font: "Monoton", color: "#ff5fd2", glow: { on: true, color: "#8a3dff", size: 0.2, opacity: 0.9 } }) },
  { id: "arcade", label: "Arcade", look: p({ font: "Longitude Gridline", color: "#5dff9b", shadow: drop(0.09, 0, 1, 0.09, "#0b3b22"), lineHeight: 1.2 }) },
  { id: "horror", label: "Horror", look: p({ font: "Creepster", color: "#ff2a2a", stroke: edge(0.03, "#1a0000"), glow: { on: true, color: "#ff0000", size: 0.16, opacity: 0.5 } }) },
  { id: "clean", label: "Clean", look: p({ font: "Poppins", weight: 700, uppercase: false, shadow: drop(0.02, 0.14, 0.45), lineHeight: 1.1, letterSpacing: -20 }) },
  { id: "handwritten", label: "Marker", look: p({ font: "Permanent Marker", uppercase: false, stroke: edge(0.05) }) },
];

const KEYS = Object.keys(p({}));
// The parts of a look measured in letter heights.
const SIZED = { stroke: ["width"], stroke2: ["width"], bg: ["padX", "padY", "radius"], shadow: ["dx", "dy", "blur"], glow: ["size"] };

function scaled(look, k) {
  const out = {};
  for (const key of KEYS) {
    const v = look[key];
    if (v === undefined) continue;
    if (v && typeof v === "object") {
      out[key] = { ...v };
      for (const f of SIZED[key] || []) if (typeof v[f] === "number") out[key][f] = Math.round(v[f] * k * 1000) / 1000;
    } else {
      out[key] = v;
    }
  }
  return out;
}

// Layer props for a look at a letter size.
export const styleProps = (look, size) => ({ ...scaled(look, clampNum(size, 4, 4000, 100)), ...(look.curve ? { curve: look.curve } : {}) });

// The look of a text layer, ready to keep or to put on another one.
export function styleOf(layer) {
  const out = scaled(layer, 1 / Math.max(1, layer.size));
  if (layer.curve) out.curve = layer.curve;
  return out;
}

export const styleById = (id) => TEXT_STYLES.find((s) => s.id === id) || null;
