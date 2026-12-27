// Commands that change several layers or make a new design from this one.
// Loaded the first time one is used (ui/ondemand.js).

import { cloneLayer, createLayer, createDoc, normalizeDoc, uid } from "../core/model.js";
import { styleOf, styleProps, styleById } from "../library/textstyles.js";
import { adaptDoc } from "../library/adapt.js";
import { settle } from "./check.js";
import { addToKit } from "../app/kit.js";
import { removeBackground } from "../ui/inspector.js";
import { loadDesign, session } from "../ui/commands-core.js";

const plain = (v) => structuredClone(v);
const pickKeys = (l, keys) => Object.fromEntries(keys.map((k) => [k, plain(l[k])]));

// ---- copy and paste a look ----------------------------------------------------

const LOOKS = {
  image: ["adjust", "filters", "outline", "frame", "radius", "opacity", "blend", "shadow", "glow"],
  shape: ["fill", "gradient", "stroke", "opacity", "blend", "shadow", "glow"],
  arrow: ["color", "width", "head", "tail", "headSize", "sketch", "opacity", "shadow", "glow"],
  path: ["color", "width", "smoothing", "opacity", "shadow", "glow"],
};
let copied = null;

export function copyStyle(ctx) {
  const l = ctx.store.selected()[0];
  if (!l) return false;
  copied = l.type === "text" ? { type: "text", look: styleOf(l) } : { type: l.type, look: pickKeys(l, LOOKS[l.type]) };
  ctx.ui.toast?.("Style copied. Select another layer and paste it.", { kind: "ok", id: "style", timeout: 2400 });
  return true;
}

// Same kind of layer: the whole look. Another kind: the shadow and glow.
export function pasteStyle(ctx) {
  if (!copied) {
    ctx.ui.toast?.("Copy a layer's style first.", { kind: "info", id: "style" });
    return false;
  }
  const ids = ctx.store.selected().filter((l) => !l.locked).map((l) => l.id);
  return ctx.store.patch(
    ids,
    (l) => {
      if (l.type !== copied.type) {
        if (copied.type === "text") return null;
        return pickKeys(copied.look, ["shadow", "glow"].filter((k) => copied.look[k]));
      }
      return l.type === "text" ? { curve: 0, ...styleProps(copied.look, l.size) } : plain(copied.look);
    },
    { label: "Paste style" },
  );
}

export const hasCopiedStyle = () => !!copied;

// ---- text looks ----------------------------------------------------------------

export async function applyTextStyle(ctx, look, { label = "Text style" } = {}) {
  await ctx.fonts?.load?.(look.font, look.weight || 400, look.italic ? "italic" : "normal")?.catch?.(() => {});
  const texts = ctx.store.selected().filter((l) => l.type === "text" && !l.locked);
  if (texts.length) {
    ctx.store.patch(texts.map((l) => l.id), (l) => ({ curve: 0, ...styleProps(look, l.size) }), { label });
    return texts.map((l) => l.id);
  }
  const doc = ctx.store.doc;
  const size = Math.round(Math.min(doc.height * 0.22, doc.width * 0.13));
  const layer = createLayer("text", { text: "Your text", size, x: doc.width / 2, y: doc.height / 2, ...styleProps(look, size) });
  const ids = ctx.store.add(layer, { label: "Add text" });
  ctx.editor?.setTool?.("select");
  ctx.editor?.startTextEdit?.(ids[0]);
  return ids;
}

// ---- a cutout and its background as two layers ------------------------------------

async function ensureCutout(ctx, id) {
  if (ctx.store.get(id)?.mask) return true;
  await removeBackground(ctx, [id]);
  return !!ctx.store.get(id)?.mask;
}

// The whole picture at the size it has on the canvas now (a cutout's box is
// trimmed to the subject; this session may no longer know the first box).
export function wholePicture(l) {
  const w = l.w / l.crop.w;
  const hgt = l.h / l.crop.h;
  const dx = (0.5 - (l.crop.x + l.crop.w / 2)) * w * (l.flipX ? -1 : 1);
  const dy = (0.5 - (l.crop.y + l.crop.h / 2)) * hgt * (l.flipY ? -1 : 1);
  const r = ((l.rotation || 0) * Math.PI) / 180;
  return { crop: { x: 0, y: 0, w: 1, h: 1 }, w, h: hgt, x: l.x + dx * Math.cos(r) - dy * Math.sin(r), y: l.y + dx * Math.sin(r) + dy * Math.cos(r) };
}

// The picture as it was, under its own cutout. Returns the new layer's props.
function backdropOf(ctx, l, extra = {}) {
  const box = ctx.bg?.untrimProps?.(l.id) || wholePicture(l);
  return { ...cloneLayer(l), ...box, mask: null, group: "", name: "Background", outline: { ...l.outline, on: false }, shadow: { ...l.shadow, on: false }, glow: { ...l.glow, on: false }, ...extra };
}

export async function splitSubject(ctx, id, { blur = 0, dim = 0 } = {}) {
  if (!(await ensureCutout(ctx, id))) return false;
  const l = ctx.store.get(id);
  const at = ctx.store.doc.layers.findIndex((x) => x.id === id);
  const adjust = { ...l.adjust, blur: Math.max(l.adjust.blur, blur), brightness: Math.max(-100, l.adjust.brightness - dim) };
  ctx.store.add([backdropOf(ctx, l, { adjust })], { index: at, select: false, label: blur ? "Blur the background" : "Split subject and background" });
  ctx.store.select([id], { deep: true });
  return true;
}

// Words between a person and their background, ready to type.
export async function textBehind(ctx, id) {
  if (!(await ensureCutout(ctx, id))) return false;
  const { store } = ctx;
  const l = store.get(id);
  const doc = store.doc;
  const look = styleById("headline").look;
  await ctx.fonts?.load?.(look.font)?.catch?.(() => {});
  const at = doc.layers.findIndex((x) => x.id === id);
  const size = Math.round(Math.min(doc.height * 0.5, doc.width * 0.26));
  const text = createLayer("text", { text: "WOW", ...styleProps(look, size), size, stroke: { on: false }, x: doc.width / 2, y: Math.max(size * 0.5, doc.height * 0.36) });
  const below = doc.layers.slice(0, at).some((x) => x.type === "image" && x.asset === l.asset && !x.mask);
  store.add(below ? [text] : [backdropOf(ctx, l), text], { index: at, select: false, label: "Text behind" });
  store.select([text.id]);
  ctx.editor?.startTextEdit?.(text.id);
  return true;
}

// ---- auto enhance -----------------------------------------------------------------

// Adjustments from the picture's own light: stretch a flat range, lift a dark
// one, add color where there is little. Pure, on RGBA bytes.
export function enhanceFrom(data) {
  const hist = new Array(256).fill(0);
  let n = 0;
  let sat = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    hist[y]++;
    sum += y;
    const max = Math.max(r, g, b);
    sat += max ? (max - Math.min(r, g, b)) / max : 0;
    n++;
  }
  if (n < 16) return null;
  const at = (q) => {
    let c = 0;
    for (let v = 0; v < 256; v++) if ((c += hist[v]) >= n * q) return v;
    return 255;
  };
  const range = at(0.98) - at(0.02);
  const mean = sum / n;
  const s = sat / n;
  const clamp = (v, a, b) => Math.round(Math.max(a, Math.min(b, v)));
  return {
    contrast: clamp(((225 - range) / 225) * 60 + 8, 6, 34),
    brightness: clamp((118 - mean) * 0.22, -12, 20),
    saturation: clamp((0.52 - s) * 70, 4, 28),
  };
}

export async function autoEnhance(ctx, ids) {
  let done = 0;
  ctx.store.begin("Auto enhance");
  try {
    for (const id of ids) {
      const l = ctx.store.get(id);
      const img = l?.asset ? await ctx.assets.loadImage(l.asset).catch(() => null) : null;
      if (!img) continue;
      const c = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
      const g = c.getContext("2d", { willReadFrequently: true });
      const w = img.width;
      const hgt = img.height;
      g.drawImage(img, l.crop.x * w, l.crop.y * hgt, l.crop.w * w, l.crop.h * hgt, 0, 0, 96, 96);
      const a = enhanceFrom(g.getImageData(0, 0, 96, 96).data);
      if (a && ctx.store.patch(id, { adjust: a })) done++;
    }
  } finally {
    ctx.store.commit();
  }
  return done;
}

// ---- another size, another version -----------------------------------------------------

export async function makeSize(ctx, { width, height, preset = null } = {}) {
  await session.autosave?.flush?.({ thumb: true });
  const src = ctx.store.doc;
  const p = preset ? ctx.presets?.get?.(preset) : ctx.presets?.find?.(width, height);
  const w = p?.width || width;
  const hgt = p?.height || height;
  const base = src.name.replace(/ \((?:[^()]*)\)$/, "");
  const doc = adaptDoc(src, w, hgt, { name: `${base} (${p && !p.custom ? p.label : `${w} × ${hgt}`})` });
  doc.preset = p && !p.custom ? p.id : null;
  settle(doc, p);
  await loadDesign(ctx, normalizeDoc(doc));
  await session.autosave?.markDirty?.();
  ctx.ui.toast?.("Made a copy in the new size. The first design is unchanged.", {
    kind: "ok",
    timeout: 6000,
    action: { label: "Back to it", run: () => ctx.commands.run("file.open", { id: src.id }) },
  });
  return ctx.store.doc;
}

const LETTERS = "ABCDEFGH";

// All versions in a set, by letter: [{ id, label, name, updated }].
export async function versionsOf(ctx, set) {
  if (!set) return [];
  return ctx.projects.versions(set);
}

// A copy of this design to try something else in, kept beside it as B, C, ...
export async function newVersion(ctx) {
  const { store } = ctx;
  if (!store.doc.versions) store.setVersions({ set: uid("set"), label: "A" });
  await session.autosave?.markDirty?.();
  const src = store.doc;
  const taken = new Set((await versionsOf(ctx, src.versions.set)).map((v) => v.label));
  taken.add(src.versions.label);
  const label = [...LETTERS].find((c) => !taken.has(c));
  if (!label) {
    ctx.ui.toast?.("Eight versions is the most one design can have.", { kind: "info" });
    return null;
  }
  const doc = normalizeDoc({ ...plain(src), id: uid("doc"), versions: { set: src.versions.set, label }, meta: { created: Date.now(), updated: Date.now() } });
  await loadDesign(ctx, doc);
  await session.autosave?.markDirty?.();
  ctx.emit("versions", { set: src.versions.set });
  ctx.ui.toast?.(`This is version ${label}. Change it, then compare them in Preview.`, { kind: "ok", timeout: 4200 });
  return store.doc;
}

// ---- my kit ------------------------------------------------------------------------------

export function saveToKit(ctx) {
  const sel = ctx.store.selected();
  let n = 0;
  for (const l of sel) {
    if (l.type === "image" && l.asset) {
      addToKit(ctx, "images", { name: l.name, asset: l.asset, mask: l.mask || "", natW: l.natW, natH: l.natH, crop: plain(l.crop), w: l.w, h: l.h, frame: l.frame, radius: l.radius, outline: plain(l.outline) });
      n++;
    } else if (l.type === "text") {
      addToKit(ctx, "styles", { name: l.text.split("\n")[0].slice(0, 24) || "My style", look: styleOf(l) });
      n++;
    } else {
      const color = l.type === "shape" ? (l.fill.on ? l.fill.color : l.stroke.color) : l.color;
      if (color) {
        addToKit(ctx, "colors", color);
        n++;
      }
    }
  }
  if (n) ctx.ui.toast?.("Saved to My kit", { kind: "ok", id: "kit", action: { label: "Open", run: () => ctx.commands.run("view.library", { tab: "kit" }) } });
  return n;
}

export function insertFromKit(ctx, item) {
  const doc = ctx.store.doc;
  const k = Math.min(1, (doc.width * 0.6) / item.w, (doc.height * 0.7) / item.h);
  const layer = createLayer("image", { ...plain(item), id: undefined, type: "image", mask: item.mask || null, w: item.w * k, h: item.h * k, x: doc.width / 2, y: doc.height / 2 });
  const ids = ctx.store.add(layer, { label: "Add from My kit" });
  ctx.editor?.flash?.(ids);
  return ids;
}

// ---- layouts --------------------------------------------------------------------------------

// A logo or an emoji, not the subject. A cutout's box is only as big as the
// person in it, so it counts as small much later than a photo does.
const isLogo = (img, doc) => img.slot === "logo" || img.w * img.h < doc.width * doc.height * (img.mask ? 0.02 : 0.08);

// Puts a layout on the open design. The pictures it already has go into the
// places, biggest first. Small ones (a logo, an emoji) stay on top, and photos
// without a place are kept as hidden layers, marked as parked so the next
// layout can use them. The words are the layout's own.
export async function useLayout(ctx, id) {
  const { layoutDoc, layoutWords } = await import("../library/layouts.js");
  const doc = ctx.store.doc;
  const next = await layoutDoc(id, doc.width, doc.height, ctx.fonts);
  if (!next) return false;
  const { isEmptySlot, fitPicture } = await import("../editor/slots.js");
  const own = doc.layers.filter((l) => l.type === "image" && l.asset).sort((a, b) => a.hidden - b.hidden || b.w * b.h - a.w * a.h);
  const order = next.layers.filter(isEmptySlot);
  const small = [];
  const left = [];
  for (const img of own) {
    if (img.hidden && !img.parked) {
      left.push(img);
      continue;
    }
    const isSmall = isLogo(img, doc);
    // A cutout goes to a person's place first, a photo to a photo's.
    const want = isSmall ? "logo" : img.mask || img.slot === "person" ? "person" : "photo";
    let at = order.findIndex((s) => s.slot === want);
    if (at < 0 && !isSmall) at = order.findIndex((s) => s.slot !== "logo");
    if (at < 0) {
      (isSmall ? small : left).push(img);
      continue;
    }
    const s = order.splice(at, 1)[0];
    const box = { ...s };
    Object.assign(s, { asset: img.asset, ...fitPicture(box, img.natW, img.natH, {}), mask: img.mask, adjust: plain(img.adjust), filters: plain(img.filters), flipX: img.flipX, flipY: img.flipY });
    if (img.mask) Object.assign(s, { crop: plain(img.crop) }, fitCut(box, img));
  }
  // Only what was showing is news; layers the user had hidden stay as they were.
  const gone = left.filter((l) => !l.hidden).length;
  const stock = layoutWords();
  const typed = doc.layers.some((l) => l.type === "text" && !l.hidden && l.text.trim() && !stock.has(l.text));
  ctx.store.update(
    (d) => {
      d.background = next.background;
      d.layers = [...next.layers, ...left.map((l) => ({ ...plain(l), parked: l.parked || !l.hidden, hidden: true, group: "" })), ...small.map((l) => ({ ...plain(l), group: "" }))];
    },
    { label: "Layout", selection: [] },
  );
  ctx.editor?.setTool?.("select");
  const news = [
    typed && "Your words were replaced by the layout's.",
    gone && `${gone === 1 ? "One photo had" : `${gone} photos had`} no place here and ${gone === 1 ? "is" : "are"} hidden in Layers.`,
  ].filter(Boolean);
  if (news.length) ctx.ui.toast?.(news.join(" "), { kind: "info", id: "layout", timeout: 8000, action: { label: "Undo", run: () => ctx.commands.run("edit.undo") } });
  return true;
}

// A cutout keeps its shape: fitted whole, standing on the slot's bottom edge.
function fitCut(s, img) {
  const k = Math.min(s.w / img.w, s.h / img.h);
  const w = img.w * k;
  const hgt = img.h * k;
  return { w, h: hgt, y: s.y + (s.h - hgt) / 2 };
}

export async function startFromLayout(ctx, id, { preset, width, height } = {}) {
  const { layoutDoc, layouts } = await import("../library/layouts.js");
  const p = ctx.presets?.get?.(preset || "yt-thumb");
  const w = width || p?.width || 1280;
  const hgt = height || p?.height || 720;
  const made = await layoutDoc(id, w, hgt, ctx.fonts);
  if (!made) return null;
  const doc = createDoc({ width: w, height: hgt, preset: ctx.presets?.find?.(w, hgt)?.id || null, name: layouts.get(id).label, background: made.background });
  doc.layers = made.layers;
  return loadDesign(ctx, doc);
}
