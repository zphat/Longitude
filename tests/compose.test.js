// Layouts, resized copies, photo places, versions, the kit and the thumbnail check.
import assert from "node:assert/strict";
import { createDoc, createLayer, normalizeDoc, normalizeVersions, regroup } from "../web/js/core/model.js";
import { aabb } from "../web/js/core/geometry.js";
import { layouts, layoutsFor, layoutDoc, shapeOf } from "../web/js/library/layouts.js";
import { adaptDoc, roleOf } from "../web/js/library/adapt.js";
import { TEXT_STYLES, styleProps } from "../web/js/library/textstyles.js";
import { findEmoji } from "../web/js/library/emoji.js";
import { emptySlots, fitPicture, isEmptySlot, slotCrop } from "../web/js/editor/slots.js";
import { normalizeKit } from "../web/js/app/kit.js";
import { enhanceFrom } from "../web/js/features/compose.js";
import { bringInto, checkContrast, checkLayout, contrast, moveInto, moveOff, rgbOf, settle } from "../web/js/features/check.js";

const doc = (layers, o = {}) => normalizeDoc({ ...createDoc({ width: 1280, height: 720, ...o }), layers });
const text = (o) => createLayer("text", { text: "Hello", x: 400, y: 300, w: 400, h: 140, size: 120, ...o });
const ids = (list) => list.map((i) => i.id);
const SIZES = [[1280, 720], [1080, 1920], [3000, 3000], [2660, 1140]];

Deno.test("layouts: every one builds in every shape, on the canvas, with nothing left behind", async () => {
  for (const [w, h] of SIZES) {
    for (const def of layoutsFor(w, h)) {
      const d = await layoutDoc(def.id, w, h, null);
      assert.equal(d.width, w);
      assert.equal(d.height, h);
      assert.ok(d.layers.length > 1, def.id);
      for (const l of d.layers) {
        const b = aabb(l);
        const seen = Math.max(0, Math.min(b.r, w) - Math.max(b.l, 0)) * Math.max(0, Math.min(b.b, h) - Math.max(b.t, 0));
        assert.ok(seen > 0, `${def.id} at ${w}x${h}: "${l.name}" is off the canvas`);
      }
    }
  }
});

Deno.test("layouts: the ones made for a shape come first", () => {
  assert.equal(shapeOf(1280, 720), "wide");
  assert.equal(shapeOf(1000, 1000), "square");
  assert.equal(shapeOf(1080, 1920), "tall");
  for (const [w, h] of SIZES.slice(0, 1).concat([[3000, 3000]])) {
    const first = layoutsFor(w, h)[0];
    assert.equal(shapeOf(first.width, first.height), shapeOf(w, h));
  }
});

Deno.test("layouts: a mod's layout needs the parts that draw it", () => {
  assert.throws(() => layouts.register({ id: "x.broken", label: "Broken" }));
  const off = layouts.register({ id: "x.fine", label: "Fine", width: 100, height: 100, layers: () => [] });
  assert.ok(layouts.get("x.fine"));
  off();
  assert.equal(layouts.get("x.fine"), null);
});

Deno.test("adaptDoc: the first design is untouched and ids are new", () => {
  const src = doc([text({ id: "t1" })]);
  const before = JSON.stringify(src);
  const out = adaptDoc(src, 1080, 1920);
  assert.equal(JSON.stringify(src), before);
  assert.notEqual(out.id, src.id);
  assert.notEqual(out.layers[0].id, "t1");
  assert.equal(out.versions, null);
});

Deno.test("adaptDoc: a full-size photo still covers the new canvas, words stay on it", () => {
  const src = doc([createLayer("image", { asset: "a", natW: 1920, natH: 1080, x: 640, y: 360, w: 1280, h: 720 }), text({})]);
  assert.equal(roleOf(src.layers[0], src), "cover");
  for (const [w, h] of SIZES) {
    const out = adaptDoc(src, w, h);
    const p = aabb(out.layers[0]);
    assert.ok(p.l <= 1 && p.t <= 1 && p.r >= w - 1 && p.b >= h - 1, `${w}x${h}`);
    const t = aabb(out.layers[1]);
    assert.ok(t.l >= -1 && t.r <= w + 1 && t.t >= -1 && t.b <= h + 1, `${w}x${h}`);
  }
});

Deno.test("slots: a photo fills its place, a person keeps their shape", () => {
  const c = slotCrop(1000, 1000, 1600, 900);
  assert.ok(Math.abs((c.w * 1000) / (c.h * 1000) - 16 / 9) < 0.01);
  const photo = createLayer("image", { slot: "photo", x: 0, y: 0, w: 400, h: 200 });
  assert.ok(isEmptySlot(photo));
  assert.equal(emptySlots({ layers: [photo, { ...photo, hidden: true }] }).length, 1);
  const person = createLayer("image", { slot: "person", x: 500, y: 400, w: 400, h: 600 });
  const f = { ...person, ...fitPicture(person, 500, 1000, { cutout: true }) };
  assert.ok(Math.abs(f.w / f.h - 0.5) < 0.02);
});

Deno.test("groups: copies get a group of their own", () => {
  const a = [text({ group: "g1" }), text({ group: "g1" }), text({})];
  regroup(a);
  assert.equal(a[0].group, a[1].group);
  assert.notEqual(a[0].group, "g1");
  assert.ok(!a[2].group);
});

Deno.test("versions: junk is dropped", () => {
  assert.equal(normalizeVersions(null), null);
  assert.equal(normalizeVersions({ set: 4 }), null);
  assert.deepEqual(normalizeVersions({ set: "s1", label: "B" }), { set: "s1", label: "B" });
});

Deno.test("text styles: sized to the words, never carrying the words themselves", () => {
  assert.equal(new Set(TEXT_STYLES.map((s) => s.id)).size, TEXT_STYLES.length);
  for (const s of TEXT_STYLES) {
    const big = styleProps(s.look, 200);
    const small = styleProps(s.look, 100);
    assert.ok(!("text" in big), s.id);
    if (big.stroke?.on) assert.ok(big.stroke.width > small.stroke.width, s.id);
  }
});

Deno.test("emoji: found by what they show", () => {
  assert.ok(findEmoji("shock").length);
  assert.equal(findEmoji("zzzzqq").length, 0);
});

Deno.test("kit: broken data becomes an empty kit", () => {
  for (const raw of [null, 5, [], { images: "x", colors: [{}, "red"], styles: [null] }]) {
    const k = normalizeKit(raw);
    assert.ok(Array.isArray(k.images) && Array.isArray(k.colors) && Array.isArray(k.styles));
    assert.equal(k.images.length + k.styles.length, 0);
  }
});

Deno.test("enhance: a flat gray picture gets more contrast, a good one is left nearly alone", () => {
  const px = (f) => {
    const d = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
      const v = f(i);
      d.set([v, v, v, 255], i * 4);
    }
    return d;
  };
  const flat = enhanceFrom(px((i) => 110 + (i % 30)));
  const good = enhanceFrom(px((i) => (i * 7) % 256));
  assert.ok(flat.contrast > good.contrast);
  assert.ok(Math.abs(good.brightness ?? 0) <= 15);
});

// ---- the check -----------------------------------------------------------------------

Deno.test("check: contrast follows WCAG", () => {
  assert.equal(Math.round(contrast(rgbOf("#000"), rgbOf("#ffffff"))), 21);
  assert.equal(contrast(rgbOf("#123456"), rgbOf("#123456")), 1);
});

Deno.test("check: finds small, cut and covered words, and nothing in a good design", () => {
  assert.deepEqual(ids(checkLayout(doc([text({})]))), []);
  assert.deepEqual(ids(checkLayout(doc([text({ size: 30, w: 100, h: 36 })]))), ["small"]);
  assert.deepEqual(ids(checkLayout(doc([text({ x: 20 })]))), ["cut"]);
  assert.deepEqual(ids(checkLayout(doc([text({ x: 1060, y: 640 })]))), ["badge"]);
  assert.deepEqual(ids(checkLayout(doc([text({ x: 20, hidden: true })]))), []);
  // Symbols are pictures, not words to read.
  assert.deepEqual(ids(checkLayout(doc([text({ text: "😱", size: 30, w: 40, h: 40 })]))), []);
});

Deno.test("check: every fix settles what it is for", () => {
  for (const l of [text({ x: 20 }), text({ x: 1060, y: 640 }), text({ x: 640, w: 1600, h: 200, size: 200 })]) {
    const d = settle(doc([l]), null);
    assert.deepEqual(ids(checkLayout(d)).filter((i) => i === "cut" || i === "badge"), []);
  }
});

Deno.test("check: moving never leaves the target box", () => {
  const page = { l: 0, t: 0, r: 100, b: 100 };
  assert.deepEqual(moveInto({ l: -10, r: 20, t: 90, b: 110 }, page), { x: 10, y: -10 });
  assert.equal(moveInto({ l: 0, r: 200, t: 0, b: 10 }, page), null);
  const m = moveOff({ l: 60, r: 95, t: 80, b: 95 }, { l: 80, r: 98, t: 85, b: 97 }, { width: 100, height: 100 });
  assert.ok(m && (m.x < 0 || m.y < 0));
  const grown = bringInto({ l: -50, r: 150, t: 40, b: 60 }, page)(text({ x: 50, y: 50, size: 100 }));
  assert.ok(grown.size < 100);
});

Deno.test("check: gray words on gray need an outline, outlined ones do not", () => {
  const w = 128;
  const h = 72;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([128, 128, 128, 255], i * 4);
  const plain = text({ color: "#8a8a8a", stroke: { on: false } });
  assert.deepEqual(ids(checkContrast(doc([plain]), data, w, h)), ["contrast"]);
  const outlined = text({ color: "#8a8a8a", stroke: { on: true, color: "#000000", width: 10 } });
  assert.deepEqual(ids(checkContrast(doc([outlined]), data, w, h)), []);
});

Deno.test("home: the cards fill whole rows around the big one", async () => {
  const { startCells } = await import("../web/js/ui/home.js");
  for (const cols of [2, 3, 4, 5, 6, 7, 8]) {
    for (const roomy of [false, true]) {
      const n = startCells(cols, roomy);
      assert.ok(n >= 4, `${cols} columns`);
      assert.equal((n + 4) % cols, 0, `${cols} columns`);
    }
  }
});

Deno.test("panelShown: narrow windows start closed, wide ones open", async () => {
  const { panelShown } = await import("../web/js/ui/dom.js");
  const body = (...c) => ({ classList: { contains: (x) => c.includes(x) } });
  assert.equal(panelShown(body()), true);
  assert.equal(panelShown(body("panel-hidden")), false);
  assert.equal(panelShown(body("narrow")), false);
  assert.equal(panelShown(body("narrow", "panel-open")), true);
  assert.equal(panelShown(body("ui-hidden")), false);
});
