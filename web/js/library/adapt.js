// Fits a design to another canvas. A similar shape scales; a different one is
// arranged again: scenery keeps covering the canvas, the words and the
// pictures become two blocks, stacked on a narrower canvas and side by side on
// a wider one. Used for layouts and for "Make another size".

import { cloneLayer, regroup, uid } from "../core/model.js";
import { aabb, unionBox } from "../core/geometry.js";
import { slotCrop } from "../editor/slots.js";
import { scaleLayer } from "../ui/inspector.js";

const ARRANGE = 0.35; // how far the shapes must differ (natural log) to arrange again
const r2 = (v) => Math.round(v * 100) / 100;

const area = (b) => Math.max(0, b.r - b.l) * Math.max(0, b.b - b.t);
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

// "cover": fills the canvas. "scene": a big shape that runs off two or more
// edges. "bar": reaches from one edge to the opposite one (a rule, a half). "words", "picture", or "extra" (a mark
// that belongs to whichever block it sits on).
export function roleOf(l, doc) {
  const b = aabb(l);
  const W = doc.width;
  const H = doc.height;
  const fullW = b.l <= W * 0.02 && b.r >= W * 0.98;
  const fullH = b.t <= H * 0.02 && b.b >= H * 0.98;
  if (l.type !== "text" && fullW && fullH) return "cover";
  const flat = !l.rotation && !l.group;
  if (l.type === "shape" && flat && (fullW || fullH)) return "bar";
  if (l.type === "image" && flat && l.frame === "rect" && !l.mask && (fullW || fullH) && l.slot !== "person") return "bar";
  const off = [b.l <= 0, b.t <= 0, b.r >= W, b.b >= H].filter(Boolean).length;
  if (l.type === "shape" && !l.group && off > 1 && overlap(b, { l: 0, t: 0, r: W, b: H }) > W * H * 0.2) return "scene";
  if (l.type === "text") return "words";
  if (l.type === "image") return "picture";
  return "extra";
}

function place(list, box, target, { alignY = 0.5 } = {}) {
  const bw = Math.max(1, box.r - box.l);
  const bh = Math.max(1, box.b - box.t);
  const k = Math.min(target.w / bw, target.h / bh);
  const x0 = target.x + (target.w - bw * k) / 2;
  const y0 = target.y + (target.h - bh * k) * alignY;
  for (const l of list) {
    l.x = r2(x0 + (l.x - box.l) * k);
    l.y = r2(y0 + (l.y - box.t) * k);
    scaleLayer(l, k);
  }
}

export function adaptDoc(src, W, H, { name } = {}) {
  const doc = { ...src, id: uid("doc"), name: name || src.name, width: Math.round(W), height: Math.round(H), preset: null, versions: null, meta: { created: Date.now(), updated: Date.now() } };
  const layers = src.layers.map(cloneLayer);
  regroup(layers);
  doc.layers = layers;
  const kx = W / src.width;
  const ky = H / src.height;
  const fit = Math.min(kx, ky);
  const roles = layers.map((l) => roleOf(l, src));
  const turn = Math.log(W / H / (src.width / src.height));

  const loose = [];
  layers.forEach((l, i) => {
    const role = roles[i];
    if (role === "cover" || role === "bar" || role === "scene") {
      if (l.type === "image") {
        // A full picture still covers the canvas; its crop follows the shape.
        const w = role === "cover" ? Math.max(l.w * kx, W) : l.w * kx;
        const hgt = role === "cover" ? Math.max(l.h * ky, H) : l.h * ky;
        if (l.asset && (l.rotation || l.frame !== "rect")) {
          scaleLayer(l, Math.max(kx, ky));
        } else {
          if (l.asset) {
            const c = slotCrop(l.crop.w * l.natW, l.crop.h * l.natH, w, hgt);
            l.crop = { x: l.crop.x + c.x * l.crop.w, y: l.crop.y + c.y * l.crop.h, w: l.crop.w * c.w, h: l.crop.h * c.h };
          }
          l.w = r2(w);
          l.h = r2(hgt);
        }
      } else if (role === "scene" && l.shape === "rect") {
        const w = l.w * kx;
        const hgt = l.h * ky;
        scaleLayer(l, fit);
        l.w = r2(w);
        l.h = r2(hgt);
      } else if (l.rotation || role === "scene") {
        scaleLayer(l, Math.max(kx, ky));
      } else {
        // A band follows the canvas along its length; a thin rule keeps its weight.
        const w = l.w * (l.w > src.width * 0.06 ? kx : fit);
        const hgt = l.h * (l.h > src.height * 0.06 ? ky : fit);
        scaleLayer(l, fit);
        l.w = r2(w);
        l.h = r2(hgt);
      }
      l.x = r2(l.x * kx);
      l.y = r2(l.y * ky);
      return;
    }
    loose.push({ l, role, box: aabb(l) });
  });

  if (!loose.length) return doc;
  const union = (list) => unionBox(list.map((o) => o.box));
  if (Math.abs(turn) < ARRANGE) {
    // Nearly the same shape: scale, and keep each layer's place on the canvas.
    const k = Math.min(Math.sqrt(kx * ky), fit * 1.15);
    for (const { l } of loose) {
      l.x = r2(l.x * kx);
      l.y = r2(l.y * ky);
      scaleLayer(l, k);
    }
    return doc;
  }

  // Marks join the block they sit on (or the closer one).
  const wordsList = loose.filter((o) => o.role === "words");
  const picks = loose.filter((o) => o.role === "picture");
  for (const o of loose.filter((x) => x.role === "extra")) {
    const near = (list) => {
      let best = -Infinity;
      for (const p of list) {
        const hit = overlap(o.box, p.box);
        const d = Math.hypot((p.box.l + p.box.r - o.box.l - o.box.r) / 2, (p.box.t + p.box.b - o.box.t - o.box.b) / 2);
        best = Math.max(best, hit > 0 ? hit / Math.max(1, area(o.box)) : -d);
      }
      return best;
    };
    (near(wordsList) >= near(picks) && wordsList.length ? wordsList : picks.length ? picks : wordsList).push(o);
  }

  const mx = W * 0.06;
  const my = H * 0.06;
  const only = !wordsList.length || !picks.length;
  if (only) {
    const list = wordsList.length ? wordsList : picks;
    const box = union(list);
    const cy = (box.t + box.b) / 2 / src.height;
    place(list.map((o) => o.l), box, { x: mx, y: my, w: W - mx * 2, h: H - my * 2 }, { alignY: Math.max(0, Math.min(1, (cy - 0.25) * 2)) });
    return doc;
  }
  const wb = union(wordsList);
  const pb = union(picks);
  const stands = pb.b >= src.height * 0.96;
  // Words behind a person stay behind them: the two blocks keep overlapping.
  const z = (o) => layers.indexOf(o.l);
  const behind = overlap(wb, pb) > area(wb) * 0.3 && Math.max(...wordsList.map(z)) < Math.max(...picks.map(z));
  if (turn < 0) {
    // Narrower: words on top, pictures under them.
    const wh = Math.min((H - my) * 0.44, ((W - mx * 2) * (wb.b - wb.t)) / Math.max(1, wb.r - wb.l));
    place(wordsList.map((o) => o.l), wb, { x: mx, y: my, w: W - mx * 2, h: wh }, { alignY: 0 });
    const top = behind ? my + wh * 0.42 : my + wh + H * 0.03;
    place(picks.map((o) => o.l), pb, { x: stands ? 0 : mx, y: top, w: stands ? W : W - mx * 2, h: H - top - (stands ? 0 : my) }, { alignY: stands ? 1 : 0.5 });
  } else {
    // Wider: side by side, in the order they were in.
    const wordsLeft = wb.l + wb.r <= pb.l + pb.r;
    const half = W / 2;
    place(wordsList.map((o) => o.l), wb, { x: wordsLeft ? mx : half, y: my, w: half - mx, h: H - my * 2 }, {});
    place(picks.map((o) => o.l), pb, { x: wordsLeft ? half : mx, y: my, w: half - mx, h: H - (stands ? my : my * 2) }, { alignY: stands ? 1 : 0.5 });
  }
  return doc;
}
