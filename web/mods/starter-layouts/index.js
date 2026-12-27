// Starter layouts: three more compositions for the Layouts drawer and Home.
//
// Shows api.layouts.register(). A layout is a canvas size, a background and a
// function that returns layers, bottom first. A layer with `slot` is a place
// for a photo ("photo" fills its box, "person" stands on its bottom edge).
// Longitude arranges the layers again for other canvas shapes, so one
// description works for thumbnails, Shorts and square covers.

export const manifest = {
  id: "starter-layouts",
  name: "Starter layouts",
  version: "2.0.0",
  author: "Longitude",
  homepage: "https://github.com/zphat/Longitude/tree/main/web/mods/starter-layouts",
  description: "Three more layouts to start from: a quote, a countdown and a map pin.",
  apiVersion: 1,
};

const text = (name, value, x, y, size, extra = {}) => ({ type: "text", name, text: value, x, y, size, font: "Anton", color: "#ffffff", uppercase: true, lineHeight: 0.98, ...extra });
const photo = (name, x, y, w, h, extra = {}) => ({ type: "image", slot: "photo", name, x, y, w, h, ...extra });

export const LAYOUTS = [
  {
    id: "quote",
    label: "Quote",
    width: 1280,
    height: 720,
    background: { kind: "color", color: "#f4efe4" },
    layers: () => [
      { type: "image", slot: "person", name: "Speaker", x: 990, y: 390, w: 520, h: 660 },
      text("Mark", "“", 130, 190, 420, { font: "Archivo Black", color: "#ff5a36" }),
      text("Quote", "They told me\nnot to ask", 430, 370, 104, { font: "Archivo Black", color: "#171513", uppercase: false, align: "left" }),
    ],
  },
  {
    id: "countdown",
    label: "Countdown",
    width: 1280,
    height: 720,
    background: { kind: "gradient", from: "#101a3f", to: "#05070f", angle: 135 },
    layers: () => [
      photo("Photo", 900, 360, 760, 720),
      { type: "shape", shape: "rect", name: "Fade", x: 640, y: 360, w: 1280, h: 720, gradient: { on: true, from: "#070b1c", to: "#070b1c00", angle: 90 } },
      text("Number", "24", 300, 300, 400, { color: "#ffe14d" }),
      text("Unit", "hours left", 300, 560, 110),
    ],
  },
  {
    id: "map-pin",
    label: "Map pin",
    width: 1280,
    height: 720,
    background: { kind: "color", color: "#20262a" },
    layers: () => [
      photo("Map or place", 640, 360, 1280, 720),
      { type: "shape", shape: "ellipse", name: "Pin", x: 860, y: 290, w: 150, h: 150, fill: { on: true, color: "#ff2d2d" }, stroke: { on: true, color: "#ffffff", width: 16 } },
      text("Place", "Right here", 640, 600, 170, { stroke: { on: true, color: "#000000", width: 16 } }),
    ],
  },
];

export function activate(api) {
  // The page before an update can load this file once: no layouts there yet.
  if (!api.layouts) return;
  for (const layout of LAYOUTS) api.layouts.register({ ...layout, id: `starter-layouts.${layout.id}` });
}
