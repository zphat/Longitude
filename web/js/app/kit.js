// My kit: pictures (logos, cutouts), text looks and colors kept for the next
// design. The list is a small JSON preference; pictures stay in the asset
// store like any other, and kitAssets() keeps cleanup from removing them.

import { uid } from "../core/model.js";

const KEY = "kit";
const MAX = { images: 60, styles: 40, colors: 24 };
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

export function normalizeKit(raw) {
  const k = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  return {
    images: list(k.images).filter((x) => typeof x.asset === "string" && x.asset).slice(0, MAX.images),
    styles: list(k.styles).filter((x) => x.look && typeof x.look === "object").slice(0, MAX.styles),
    colors: [...new Set((Array.isArray(k.colors) ? k.colors : []).filter((c) => typeof c === "string" && HEX.test(c)).map((c) => c.toLowerCase()))].slice(0, MAX.colors),
  };
}

export const readKit = (ctx) => normalizeKit(ctx.prefs.get(KEY, null));

export function writeKit(ctx, change) {
  const next = normalizeKit(change(readKit(ctx)));
  ctx.prefs.set(KEY, next);
  ctx.emit("kit", next);
  return next;
}

export function addToKit(ctx, kind, item) {
  if (kind === "colors") return writeKit(ctx, (k) => ({ ...k, colors: [item, ...k.colors.filter((c) => c !== String(item).toLowerCase())] }));
  const same = kind === "images" ? (x) => x.asset === item.asset && (x.mask || "") === (item.mask || "") : (x) => JSON.stringify(x.look) === JSON.stringify(item.look);
  return writeKit(ctx, (k) => ({ ...k, [kind]: [{ id: uid("kit"), ...item }, ...k[kind].filter((x) => !same(x))] }));
}

export const removeFromKit = (ctx, kind, id) => writeKit(ctx, (k) => ({ ...k, [kind]: k[kind].filter((x) => (kind === "colors" ? x !== id : x.id !== id)) }));

// Images the kit needs, for the asset cleanup in Settings.
export const kitAssets = (ctx) => readKit(ctx).images.flatMap((x) => [x.asset, x.mask]).filter(Boolean);
