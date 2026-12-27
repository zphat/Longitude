// The library drawer beside the rail: layouts, text looks, elements and My
// kit. One place for everything that goes on the canvas ready-made. It stays
// open while you work and never covers the design (the canvas makes room).

import { h, svg, clear, debounce } from "./dom.js";
import { icon } from "./icons.js";
import { iconButton } from "./controls.js";
import { createLayer } from "../core/model.js";
import { createCanvas } from "../core/effects.js";
import { layoutText } from "../core/textlayout.js";
import { renderToCanvas } from "../core/render.js";
import { shapePreviewPath } from "../core/shapes.js";

import { layoutCards } from "./layoutcards.js";
import { TEXT_STYLES, styleProps } from "../library/textstyles.js";
import { findEmoji } from "../library/emoji.js";
import { applyTextStyle, insertFromKit, saveToKit, useLayout } from "../features/compose.js";
import { readKit, removeFromKit, addToKit } from "../app/kit.js";
import { layouts } from "../library/layouts.js";
import { insertShape, overBackdrop } from "./shell.js";

export const TABS = [
  { id: "layouts", label: "Layouts" },
  { id: "text", label: "Text" },
  { id: "elements", label: "Elements" },
  { id: "kit", label: "My kit" },
];

const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

// ---- things to add -----------------------------------------------------------

function add(ctx, layers, label, { below = false } = {}) {
  const list = Array.isArray(layers) ? layers : [layers];
  const ids = ctx.store.add(list, { label, ...(below ? { index: overBackdrop(ctx.store.doc) } : {}) });
  if (list.length > 1) ctx.store.select(ids);
  ctx.editor?.setTool?.("select");
  ctx.editor?.flash?.(ids);
  return ids;
}

const fade = (name, angle, box) => ({
  name,
  make: (W, H) => {
    const b = box(W, H);
    return createLayer("shape", { shape: "rect", name: "Fade", ...b, fill: { on: true, color: "#000000" }, gradient: { on: true, from: "#000000e0", to: "#00000000", angle } });
  },
});

const LIGHT = [
  { ...fade("Fade up", 0, (W, H) => ({ x: W / 2, y: H * 0.7, w: W, h: H * 0.6 })), art: "linear-gradient(0deg, #000 0%, transparent 90%)" },
  { ...fade("Fade down", 180, (W, H) => ({ x: W / 2, y: H * 0.3, w: W, h: H * 0.6 })), art: "linear-gradient(180deg, #000 0%, transparent 90%)" },
  { ...fade("Fade left", 90, (W, H) => ({ x: W * 0.35, y: H / 2, w: W * 0.7, h: H })), art: "linear-gradient(90deg, #000 0%, transparent 90%)" },
  { ...fade("Fade right", 270, (W, H) => ({ x: W * 0.65, y: H / 2, w: W * 0.7, h: H })), art: "linear-gradient(270deg, #000 0%, transparent 90%)" },
];

// Small ready-made groups, sized from the canvas.
const BADGES = [
  { name: "Live", text: "LIVE", bg: "#e5202b", color: "#ffffff" },
  { name: "New", text: "NEW", bg: "#d1ff4a", color: "#10140a" },
  { name: "Part 2", text: "PART 2", bg: "#ffffff", color: "#121416" },
  { name: "Ends today", text: "ENDS TODAY", bg: "#ffc56b", color: "#231503" },
  { name: "Update", text: "UPDATE", bg: "#1f5bff", color: "#ffffff" },
  { name: "Not real", text: "NOT REAL", bg: "#121416", color: "#ffffff" },
];

function badge(W, H, b) {
  const size = Math.round(Math.min(W * 0.075, H * 0.12));
  return createLayer("text", {
    text: b.text,
    name: b.name,
    font: "Archivo Black",
    size,
    color: b.color,
    stroke: { on: false },
    bg: { on: true, color: b.bg, opacity: 1, padX: size * 0.34, padY: size * 0.08, radius: size * 0.2 },
    x: W * 0.5,
    y: H * 0.5,
  });
}

function numberBadge(W, H) {
  const s = Math.round(Math.min(W, H) * 0.24);
  return [
    createLayer("shape", { shape: "ellipse", name: "Badge", x: W / 2, y: H / 2, w: s, h: s, fill: { on: true, color: "#e5202b" }, stroke: { on: true, color: "#ffffff", width: s * 0.06 } }),
    createLayer("text", { text: "1", name: "Number", font: "Archivo Black", size: s * 0.62, color: "#ffffff", stroke: { on: false }, x: W / 2, y: H / 2 }),
  ];
}

// An emoji as a picture, so it looks the same on every computer and takes a
// sticker outline.
async function emojiLayer(ctx, char, words) {
  const S = 512;
  const c = createCanvas(S * 1.25, S * 1.25);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.font = `${S}px ${EMOJI_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(char, c.width / 2, c.height / 2 + S * 0.04);
  const box = inkBox(g.getImageData(0, 0, c.width, c.height));
  if (!box) throw Error("This computer has no picture for that emoji.");
  const out = createCanvas(box.w, box.h);
  out.getContext("2d").drawImage(c, -box.x, -box.y);
  const asset = await ctx.assets.addCanvas(out, { name: `${words}.png` });
  const { width: W, height: H } = ctx.store.doc;
  const side = Math.min(W, H) * 0.3;
  const k = side / Math.max(box.w, box.h);
  return createLayer("image", { asset, natW: box.w, natH: box.h, w: box.w * k, h: box.h * k, x: W / 2, y: H / 2, name: `${char} ${words.split(" ")[0]}` });
}

function inkBox({ data, width, height }) {
  let l = width;
  let t = height;
  let r = -1;
  let b = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 8) continue;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
    }
  }
  return r < 0 ? null : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}

// ---- small pieces ----------------------------------------------------------------

const heading = (text, extra) => h("div", { class: "lib-head" }, h("h3", null, text), extra || null);
const note = (text) => h("p", { class: "lib-note" }, text);

function tile(label, art, onClick, { tip } = {}) {
  const b = h("button", { type: "button", class: "lib-tile", "aria-label": label, "data-tip": tip || undefined }, h("span", { class: "lib-art" }, art), h("span", { class: "lib-name" }, label));
  b.addEventListener("click", onClick);
  return b;
}

// A text look drawn by the renderer on a small mid-dark card.
function lookTile(ctx, { name, look, text }, onClick, onRemove) {
  const art = h("canvas", { width: 268, height: 128, "aria-hidden": "true" });
  const b = h("button", { type: "button", class: "lib-look", "aria-label": `${name} style` }, art, h("span", { class: "lib-name" }, name));
  b.addEventListener("click", onClick);
  const draw = async () => {
    await ctx.fonts?.load?.(look.font, look.weight || 400, look.italic ? "italic" : "normal")?.catch?.(() => {});
    let layer = createLayer("text", { ...styleProps(look, 100), curve: look.curve || 0, text: text || name, size: 100, x: 134, y: 64 });
    const L = layoutText(layer);
    const k = Math.min(228 / L.width, 88 / L.height);
    const size = 100 * k;
    layer = createLayer("text", { ...styleProps(look, size), curve: look.curve || 0, text: text || name, size, x: 134, y: 64 });
    const c = await renderToCanvas({ width: 268, height: 128, background: { kind: "transparent" }, layers: [layer] }, { scale: 1, assets: ctx.assets, fonts: ctx.fonts });
    art.getContext("2d").drawImage(c, 0, 0);
  };
  draw().catch((err) => console.warn("A text look could not be drawn.", err));
  return onRemove ? withRemove(b, name, onRemove) : b;
}

function withRemove(el, name, onRemove) {
  const x = iconButton({ icon: "x", tip: "Remove from My kit", size: "sm" });
  x.classList.add("lib-x");
  x.setAttribute("aria-label", `Remove ${name} from My kit`);
  x.addEventListener("click", onRemove);
  return h("div", { class: "lib-item" }, el, x);
}

// ---- the tabs --------------------------------------------------------------------------

function layoutsTab(ctx, body) {
  const { width, height } = ctx.store.doc;
  body.append(
    note("Pick a starting point. Your photos move into it, and Undo brings the old design back."),
    h(
      "div",
      { class: ["lib-grid", "lay-grid", height > width * 1.2 && "tall"] },
      layoutCards(ctx, width, height, {
        side: 320,
        onPick: (def) => useLayout(ctx, def.id),
      }),
    ),
  );
  return { key: () => `${ctx.store.doc.width}x${ctx.store.doc.height}|${layouts.list().length}` };
}

function textTab(ctx, body) {
  const addBtn = h("button", { type: "button", class: "btn wide lib-add" }, icon("plus", { size: "sm" }), h("span", null, "Add plain text"), h("kbd", null, "T"));
  addBtn.addEventListener("click", () => {
    ctx.store.clearSelection();
    ctx.editor?.setTool?.("text");
    ctx.ui.toast?.("Click the canvas where the text goes", { id: "place-text", timeout: 2200 });
  });
  const hint = note("");
  const paint = () => {
    const n = ctx.store.selected().filter((l) => l.type === "text").length;
    hint.textContent = n ? (n > 1 ? `Pick a look for the ${n} selected texts.` : "Pick a look for the selected text.") : "Pick a look to add text with it.";
  };
  paint();
  const mine = readKit(ctx).styles;
  body.append(addBtn, hint);
  if (mine.length) body.append(heading("Yours"), h("div", { class: "lib-grid" }, mine.map((s) => lookTile(ctx, s, () => applyTextStyle(ctx, s.look), () => removeFromKit(ctx, "styles", s.id)))));
  if (mine.length) body.append(heading("Ready to use"));
  body.append(h("div", { class: "lib-grid" }, TEXT_STYLES.map((s) => lookTile(ctx, { name: s.label, look: s.look }, () => applyTextStyle(ctx, s.look)))));
  return { key: () => `text|${readKit(ctx).styles.map((s) => s.id).join()}`, paint };
}

function elementsTab(ctx, body) {
  const size = () => [ctx.store.doc.width, ctx.store.doc.height];
  const shapeTile = (def) => {
    const d = def.cover ? "" : shapePreviewPath(def.id, 40, 5);
    const art = d ? svg("svg", { viewBox: "0 0 40 40", "aria-hidden": "true" }, svg("path", { d })) : icon(def.icon || "square", { size: "lg" });
    const key = { rect: "R", ellipse: "O" }[def.id];
    if (!def.cover) {
      const b = h("button", { type: "button", class: "lib-shape", "aria-label": `Add ${def.label.toLowerCase()}`, "data-tip": key ? `${def.label}. Draw one with ${key}` : def.label }, art);
      b.addEventListener("click", () => insertShape(ctx, def.id));
      return b;
    }
    const pic = h("canvas", { "aria-hidden": "true" });
    const layer = createLayer("shape", { ...def.defaults, shape: def.id, x: 80, y: 60, w: 160, h: 120 });
    renderToCanvas({ width: 160, height: 120, background: { kind: "color", color: "#c22a2a" }, layers: [layer] }, { scale: 1, assets: ctx.assets, fonts: ctx.fonts }).then(
      (c) => {
        pic.width = c.width;
        pic.height = c.height;
        pic.getContext("2d").drawImage(c, 0, 0);
      },
      () => {},
    );
    return tile(def.label, pic, () => insertShape(ctx, def.id));
  };
  const list = ctx.shapes.list();
  body.append(heading("Shapes"), h("div", { class: "lib-shapes" }, list.filter((s) => !s.cover).map(shapeTile)));
  body.append(
    heading("Fades and rays"),
    h(
      "div",
      { class: "lib-grid three" },
      LIGHT.map((f) => tile(f.name, h("span", { class: "lib-fade", style: { background: f.art } }), () => add(ctx, f.make(...size()), "Add fade", { below: true }), { tip: "Darkens the photo so words are easy to read" })),
      list.filter((s) => s.cover).map(shapeTile),
    ),
  );
  body.append(
    heading("Badges"),
    h(
      "div",
      { class: "lib-badges" },
      BADGES.map((b) => {
        const el = h("button", { type: "button", class: "lib-badge", style: { background: b.bg, color: b.color }, "aria-label": `Add a badge: ${b.name}` }, b.text);
        el.addEventListener("click", () => add(ctx, badge(...size(), b), "Add badge"));
        return el;
      }),
      (() => {
        const el = h("button", { type: "button", class: "lib-badge round", "aria-label": "Add a number badge" }, "1");
        el.addEventListener("click", () => {
          const ids = add(ctx, numberBadge(...size()), "Add number");
          ctx.store.group(ids, { coalesce: "add" });
        });
        return el;
      })(),
    ),
  );
  const grid = h("div", { class: "lib-emoji" });
  const search = h("input", { type: "text", class: "input", placeholder: "Search or paste an emoji", "aria-label": "Search emoji", spellcheck: "false" });
  const paint = () => {
    const found = findEmoji(search.value);
    grid.replaceChildren(
      ...(found.length
        ? found.map((e) => {
            const b = h("button", { type: "button", "aria-label": e.words, "data-tip": e.words.split(" ")[0] }, e.char);
            b.addEventListener("click", async () => {
              try {
                add(ctx, await emojiLayer(ctx, e.char, e.words), "Add emoji");
              } catch (err) {
                ctx.ui.toast?.(err.message, { kind: "error" });
              }
            });
            return b;
          })
        : [note("Nothing by that name. Paste any emoji here to use it.")]),
    );
  };
  search.addEventListener("input", debounce(paint, 80));
  paint();
  body.append(heading("Emoji"), search, grid);
  return { key: () => `el|${ctx.shapes.list().length}` };
}

function kitTab(ctx, body) {
  const kit = readKit(ctx);
  const saveText = h("span", null, "");
  const save = h("button", { type: "button", class: "btn wide lib-add" }, icon("bookmark", { size: "sm" }), saveText);
  save.addEventListener("click", () => saveToKit(ctx));
  const addFile = h("button", { type: "button", class: "btn wide" }, icon("image-plus", { size: "sm" }), h("span", null, "Add a logo or picture"));
  const input = h("input", { type: "file", accept: "image/*,.svg", multiple: true, hidden: true });
  addFile.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    for (const f of input.files) {
      try {
        const asset = await ctx.assets.addBlob(f, { name: f.name });
        const m = ctx.assets.info(asset);
        addToKit(ctx, "images", { name: f.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 60), asset, mask: "", natW: m.w, natH: m.h, w: m.w, h: m.h, crop: { x: 0, y: 0, w: 1, h: 1 }, frame: "rect", radius: 0 });
      } catch (err) {
        ctx.ui.toast?.(err.message || "That picture could not be added.", { kind: "error" });
      }
    }
    input.value = "";
  });
  const paint = () => {
    const sel = ctx.store.selected();
    const kinds = new Set(sel.map((l) => (l.type === "text" ? "text look" : l.type === "image" ? "picture" : "color")));
    save.disabled = !sel.length;
    saveText.textContent = !sel.length ? "Select something to save it" : kinds.size > 1 ? "Save the selection" : `Save this ${[...kinds][0]}`;
  };
  paint();
  body.append(note("Logos, cutouts, text looks and colors you use again and again. They stay on this computer."), save, addFile, input);
  if (kit.images.length) {
    body.append(
      heading("Pictures"),
      h(
        "div",
        { class: "lib-grid three" },
        kit.images.map((it) => {
          const art = h("canvas", { width: 160, height: 160, "aria-hidden": "true" });
          const layer = createLayer("image", { ...it, type: "image", mask: it.mask || null, x: 80, y: 80, w: it.w * Math.min(140 / it.w, 140 / it.h), h: it.h * Math.min(140 / it.w, 140 / it.h) });
          if (layer.outline.on) layer.outline.width = Math.min(6, layer.outline.width);
          renderToCanvas({ width: 160, height: 160, background: { kind: "transparent" }, layers: [layer] }, { scale: 1, assets: ctx.assets, fonts: ctx.fonts }).then((c) => art.getContext("2d").drawImage(c, 0, 0), () => {});
          return withRemove(tile(it.name || "Picture", art, () => insertFromKit(ctx, it)), it.name || "picture", () => removeFromKit(ctx, "images", it.id));
        }),
      ),
    );
  }
  if (kit.styles.length) body.append(heading("Text looks"), h("div", { class: "lib-grid" }, kit.styles.map((s) => lookTile(ctx, s, () => applyTextStyle(ctx, s.look), () => removeFromKit(ctx, "styles", s.id)))));
  if (kit.colors.length) {
    body.append(
      heading("Colors"),
      h(
        "div",
        { class: "lib-colors" },
        kit.colors.map((c) => {
          const b = h("button", { type: "button", class: "lib-color", style: { background: c }, "data-tip": `${c}. Click to use it, right-click to remove it`, "aria-label": `Use ${c}` });
          b.addEventListener("click", () => useColor(ctx, c));
          b.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            removeFromKit(ctx, "colors", c);
          });
          return b;
        }),
      ),
    );
  }
  return { key: () => `kit|${JSON.stringify(readKit(ctx)).length}`, paint };
}

// A kit color on the selection, or as the canvas background with nothing selected.
function useColor(ctx, color) {
  const ids = ctx.store.selected().filter((l) => !l.locked && l.type !== "image").map((l) => l.id);
  if (!ids.length) return ctx.store.setDocProps({ background: { kind: "color", color } }, { label: "Background color" });
  return ctx.store.patch(ids, (l) => (l.type === "shape" ? (l.fill.on ? { fill: { color }, gradient: { on: false } } : { stroke: { color } }) : l.type === "text" ? { color, gradient: { on: false } } : { color }), { label: "Color" });
}

const BUILD = { layouts: layoutsTab, text: textTab, elements: elementsTab, kit: kitTab };

// ---- the drawer ----------------------------------------------------------------------------

let drawer = null;

function mount(ctx) {
  const title = h("h2", { class: "lib-title" });
  const close = iconButton({ icon: "x", tip: "Close", size: "sm" });
  const body = h("div", { class: "lib-body" });
  const el = h("aside", { class: "library island", id: "library", "aria-label": "Library", tabindex: "-1" }, h("header", { class: "lib-top" }, title, close), body);
  document.getElementById("app").append(el);
  let tab = null;
  let view = null;
  let key = "";
  const scroll = new Map();

  function build() {
    clear(body);
    view = BUILD[tab](ctx, body);
    key = view.key?.() || "";
    body.scrollTop = scroll.get(tab) || 0;
  }
  function open(id) {
    if (tab) scroll.set(tab, body.scrollTop);
    tab = BUILD[id] ? id : "layouts";
    title.textContent = TABS.find((t) => t.id === tab).label;
    build();
    document.body.classList.add("library-open");
    el.inert = false;
    ctx.emit("library", { tab });
  }
  function hide() {
    if (!tab) return;
    scroll.set(tab, body.scrollTop);
    const had = el.contains(document.activeElement);
    tab = null;
    el.inert = true;
    document.body.classList.remove("library-open");
    if (had) document.activeElement?.blur?.();
    ctx.emit("library", { tab: null });
  }
  function refresh() {
    if (!tab) return;
    if ((view.key?.() || "") !== key) {
      const top = body.scrollTop;
      build();
      body.scrollTop = top;
    } else {
      view.paint?.();
    }
  }
  close.addEventListener("click", hide);
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    hide();
  });
  ctx.store.addEventListener("selection", refresh);
  ctx.store.addEventListener("change", (e) => {
    if (!e.detail?.transient) refresh();
  });
  ctx.on("kit", refresh);
  // On a narrow window the drawer lies over the canvas, so using the canvas closes it.
  const over = () => matchMedia("(max-width: 1099px)").matches;
  document.getElementById("stage").addEventListener("pointerdown", () => over() && hide());
  body.addEventListener("click", (e) => {
    if (over() && e.target.closest(".lay-card, .lib-tile, .lib-look, .lib-shape, .lib-badge, .lib-emoji button")) hide();
  });
  el.inert = true;
  return { open, hide, get tab() { return tab; } };
}

export function toggleLibrary(ctx, tab, { keep = false } = {}) {
  drawer ||= mount(ctx);
  if (drawer.tab === tab && !keep) drawer.hide();
  else if (drawer.tab !== tab) requestAnimationFrame(() => drawer.open(tab));
  return { close: () => drawer.hide() };
}
