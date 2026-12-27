// Photo slots: image layers without a picture yet. Layouts use them to show
// where a photo goes. On the canvas each empty slot carries an "Add photo"
// button; dropping, pasting or picking a picture fills it. Slots are never
// drawn on an export (core/render.js).

import { h } from "../ui/dom.js";
import { icon } from "../ui/icons.js";
import { aabb } from "../core/geometry.js";

const SLOT_WORDS = { photo: "Add photo", person: "Add a person", logo: "Add logo" };

export const isEmptySlot = (l) => !!l && l.type === "image" && !!l.slot && !l.asset;
export const emptySlots = (doc) => (doc?.layers || []).filter((l) => isEmptySlot(l) && !l.hidden && !l.locked);

// The crop that covers a w x h box. High pictures keep more of the top,
// where faces are.
export function slotCrop(natW, natH, w, h) {
  const image = Math.max(1, natW) / Math.max(1, natH);
  const box = Math.max(1, w) / Math.max(1, h);
  if (image > box) {
    const cw = box / image;
    return { x: (1 - cw) / 2, y: 0, w: cw, h: 1 };
  }
  const ch = image / box;
  return { x: 0, y: (1 - ch) * 0.3, w: 1, h: ch };
}

// What a picture changes on a layer it is put in. cutout: the picture has
// see-through parts, so it is fitted whole (a person stands on the bottom
// edge) instead of cropped to the box.
export function fitPicture(layer, natW, natH, { cutout = false } = {}) {
  const base = { natW, natH, mask: null };
  const whole = layer.slot === "logo" || (cutout && (layer.slot === "person" || !!layer.mask));
  if (!whole) return { ...base, crop: slotCrop(natW, natH, layer.w, layer.h) };
  // An empty place is a frame to fit in. In place of a picture, the new one
  // covers the same area, so swapping back and forth never shrinks it.
  const k = layer.asset
    ? Math.sqrt((layer.w * layer.h) / (Math.max(1, natW) * Math.max(1, natH)))
    : Math.min(layer.w / Math.max(1, natW), layer.h / Math.max(1, natH));
  const w = Math.max(1, Math.round(natW * k * 100) / 100);
  const hgt = Math.max(1, Math.round(natH * k * 100) / 100);
  const down = layer.slot === "logo" ? 0 : (layer.h - hgt) / 2;
  const r = ((layer.rotation || 0) * Math.PI) / 180;
  return { ...base, crop: { x: 0, y: 0, w: 1, h: 1 }, w, h: hgt, x: layer.x - down * Math.sin(r), y: layer.y + down * Math.cos(r) };
}

// True when a good part of the picture is see-through (a cutout, a logo).
export function hasHoles(image, sample = 48) {
  if (!image) return false;
  try {
    const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(sample, sample) : Object.assign(document.createElement("canvas"), { width: sample, height: sample });
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(image, 0, 0, sample, sample);
    const d = g.getImageData(0, 0, sample, sample).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 16) clear++;
    return clear > (sample * sample) * 0.04;
  } catch {
    return false;
  }
}

// The buttons over the canvas. place() runs with every drawn frame.
export function createSlotButtons(core, { onPick }) {
  const { store } = core;
  const root = h("div", { class: "ed-slots" });
  core.host.append(root);
  const buttons = new Map(); // layer id -> { el, kind, tight }

  function make(id, kind, behind) {
    const el = h("button", { type: "button", class: "ed-slot-btn" }, icon("image-plus", { size: "sm" }), h("span", null, behind ? "Add background" : SLOT_WORDS[kind] || SLOT_WORDS.photo));
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("dblclick", (e) => e.stopPropagation());
    el.addEventListener("click", () => {
      store.select([id], { deep: true });
      onPick(id);
    });
    root.append(el);
    return { el, kind, tight: null };
  }

  // The middle of the slot, or along its top left when that is taken.
  function freeSpot(l, taken) {
    const at = (x, y) => core.viewport.docToLocal({ x, y });
    const mid = at(l.x, l.y);
    // A picture or words in front keep their middle free of it too.
    const all = store.doc.layers;
    const front = all.slice(all.indexOf(l) + 1).filter((x) => !x.hidden && (x.type === "text" || (x.type === "image" && x.asset))).map((x) => aabb(x));
    const over = (p) => {
      const d = core.viewport.localToDoc(p);
      return front.some((f) => d.x > f.l && d.x < f.r && d.y > f.t && d.y < f.b);
    };
    const clear = (p) => (p === mid ? !over(p) : true) && taken.every((t) => Math.abs(t.x - p.x) > 148 || Math.abs(t.y - p.y) > 44);
    if (clear(mid)) return mid;
    const a = at(l.x - l.w / 2, l.y - l.h / 2);
    const b = at(l.x + l.w / 2, l.y + l.h / 2);
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y) + 32;
    return [{ x: left + 80, y: top }, { x: right - 80, y: top }, { x: mid.x, y: mid.y - 48 }, { x: mid.x, y: mid.y + 48 }].find(clear) || mid;
  }

  function place({ hidden = false } = {}) {
    const slots = hidden ? [] : emptySlots(store.doc);
    if (!slots.length && !buttons.size) return;
    const seen = new Set();
    const taken = []; // where buttons are already, so none covers another
    // Front to back: a person's button keeps the middle, the photo behind moves.
    for (const l of [...slots].reverse()) {
      seen.add(l.id);
      let b = buttons.get(l.id);
      if (b && b.kind !== l.slot) {
        b.el.remove();
        b = null;
      }
      if (!b) buttons.set(l.id, (b = make(l.id, l.slot, slots.length > 1 && l.slot === "photo" && l.w >= store.doc.width * 0.98 && l.h >= store.doc.height * 0.98)));
      const p = freeSpot(l, taken);
      taken.push(p);
      const tight = l.w * core.viewport.zoom < 132;
      if (tight !== b.tight) b.el.classList.toggle("tight", (b.tight = tight));
      b.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
      b.el.setAttribute("aria-label", `${SLOT_WORDS[l.slot] || SLOT_WORDS.photo}: ${l.name || "photo"}`);
    }
    for (const [id, b] of buttons) {
      if (seen.has(id)) continue;
      b.el.remove();
      buttons.delete(id);
    }
  }

  return {
    place,
    dispose() {
      root.remove();
      buttons.clear();
    },
  };
}
