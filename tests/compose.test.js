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
import { enhanceFrom, useLayout } from "../web/js/features/compose.js";
import { Store } from "../web/js/core/store.js";
import { applyFix, bringInto, checkContrast, checkLayout, contrast, fixAll, moveInto, moveOff, rgbOf, settle } from "../web/js/features/check.js";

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

const wordBoxes = (d) => d.layers.filter((l) => l.type === "text").map((l) => ({ l: l.x - l.w * 0.45, r: l.x + l.w * 0.45, t: l.y - l.h * 0.34, b: l.y + l.h * 0.34 }));
const meet = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;

Deno.test("check: lines that are cut off come back in one above the other", () => {
  const d = settle(doc([
    text({ id: "a", text: "First", y: 690 }),
    text({ id: "b", text: "Second", y: 830 }),
    text({ id: "c", text: "Third", y: 970 }),
  ]), null);
  assert.deepEqual(ids(checkLayout(d)).filter((i) => i === "cut"), []);
  const [a, b, c] = d.layers;
  assert.ok(a.y < b.y && b.y < c.y);
  const boxes = wordBoxes(d);
  assert.ok(!meet(boxes[0], boxes[1]) && !meet(boxes[1], boxes[2]) && !meet(boxes[0], boxes[2]));
});

Deno.test("check: words far apart are moved on their own", () => {
  const d = settle(doc([text({ id: "a", x: 100, y: 90 }), text({ id: "b", x: 1180, y: 400 })]), null);
  assert.equal(d.layers[0].size, 120);
  assert.equal(d.layers[1].size, 120);
  assert.equal(d.layers[1].y, 400);
});

Deno.test("check: a fix never touches a locked layer, and moves a group as a whole", () => {
  assert.equal(checkLayout(doc([text({ x: 20, locked: true })]))[0].fix, null);
  const badge = createLayer("shape", { id: "s", group: "grp_1", x: 60, y: 300, w: 300, h: 200 });
  const d = doc([badge, text({ id: "t", group: "grp_1", x: 60, y: 300, w: 260, h: 120, size: 100 })]);
  const { fix } = checkLayout(d).find((i) => i.id === "cut");
  assert.deepEqual([...fix.layers].sort(), ["s", "t"]);
  const [s, t] = d.layers.map((l) => fix.patch(l));
  assert.equal(s.x - d.layers[0].x, t.x - d.layers[1].x);
  assert.equal(t.size, undefined);
  // Making only the words of a group bigger would break it.
  assert.equal(checkLayout(doc([text({ size: 30, w: 100, h: 36, group: "grp_1" })]))[0].fix, null);
});

// Small lines in a column, their boxes really measured.
async function smallLines(n, gap, o = {}) {
  const { installTextNormalizer } = await import("../web/js/core/textlayout.js");
  const store = new Store(doc(Array.from({ length: n }, (_, i) => text({ id: `t${i}`, text: `Small line ${i + 1}`, x: 640, y: 300 + i * gap, size: 28, stroke: { on: false }, ...o }))));
  installTextNormalizer(store);
  const top = (l) => l.y - (l.size * 0.7) / 2;
  const clear = () => store.doc.layers.every((l, i, all) => !i || top(l) - (top(all[i - 1]) + all[i - 1].size * 0.7) >= 0);
  return { store, clear, ctx: { store, presets: null, assets: null, fonts: null } };
}

Deno.test("check: small lines close together grow as one block, at once or one by one", async (t) => {
  const warn = console.warn;
  console.warn = () => {}; // no canvas here, so the contrast check says it is skipped
  await t.step("grow", growSteps);
  console.warn = warn;
});

async function growSteps() {
  for (const [n, gap] of [[2, 36], [3, 36], [3, 32], [5, 40]]) {
    const a = await smallLines(n, gap);
    assert.ok(a.clear(), "clear to begin with");
    await fixAll(a.ctx);
    assert.ok(a.store.doc.layers.every((l) => l.size >= 68), `${n} lines are readable`);
    assert.ok(a.clear(), `${n} lines stay apart`);
    assert.equal(a.store.doc.layers.map((l) => Math.round(l.x)).join(), Array(n).fill(640).join());
    const b = await smallLines(n, gap);
    applyFix(b.ctx, checkLayout(b.store.doc).find((i) => i.id === "small"));
    assert.ok(b.clear(), `${n} lines, the first button only`);
  }
  // Lines of two sizes: each grows as much as it needs, no more.
  const two = await smallLines(2, 44);
  two.store.patch("t1", { size: 47 });
  await fixAll(two.ctx);
  assert.deepEqual(two.store.doc.layers.map((l) => l.size), [69, 69]);
  assert.ok(two.clear());
  // More than fits: as big as the picture allows, still apart, and it ends.
  const many = await smallLines(9, 34, { y: undefined });
  many.store.patch(many.store.doc.layers.map((l) => l.id), (l) => ({ y: 60 + Number(l.id.slice(1)) * 36 }));
  await fixAll(many.ctx);
  assert.ok(many.clear());
  assert.ok(many.store.doc.layers.every((l) => l.size > 28));
}

Deno.test("check: the video length only counts where YouTube shows one", () => {
  const d = doc([text({ x: 1060, y: 640 })]);
  assert.deepEqual(ids(checkLayout(d, { group: "Spotify" })), []);
  assert.deepEqual(ids(checkLayout(d, { group: "YouTube" })), ["badge"]);
});

Deno.test("slots: replacing a cutout again and again never shrinks it", () => {
  let l = { ...createLayer("image", { slot: "person", x: 600, y: 400, w: 500, h: 600 }), asset: "a", mask: "m" };
  const area = l.w * l.h;
  const foot = l.y + l.h / 2;
  for (const [w, h] of [[800, 400], [300, 900], [500, 500], [800, 400]]) l = { ...l, ...fitPicture(l, w, h, { cutout: true }), mask: "m" };
  assert.ok(Math.abs(l.w * l.h - area) < area * 0.01);
  assert.ok(Math.abs(l.y + l.h / 2 - foot) < 0.5);
});

const photo = (o) => createLayer("image", { asset: `ast_${o.id}`, natW: 1600, natH: 900, x: 640, y: 360, w: 800, h: 450, ...o });
function layoutCtx(layers) {
  const store = new Store(doc(layers));
  const said = [];
  return { store, said, fonts: null, ui: { toast: (t) => said.push(t) }, commands: { run: () => store.undo() } };
}

Deno.test("layouts: every photo is kept, mirrored ones stay mirrored", async () => {
  const c = layoutCtx([photo({ id: "big", w: 1280, h: 720, flipX: true }), photo({ id: "mid" }), photo({ id: "tiny", w: 120, h: 120 }), photo({ id: "off", hidden: true, w: 1279, h: 719 })]);
  await useLayout(c, "type-poster");
  const by = (a) => c.store.doc.layers.find((l) => l.asset === `ast_${a}`);
  assert.equal(by("big").hidden, true);
  assert.equal(by("mid").hidden, true);
  assert.equal(by("tiny").hidden, false);
  assert.equal(by("off").hidden, true);
  assert.match(c.said[0], /^2 photos had no place here/);
  // The next layout has places: the photos come back, the one the user hid does not.
  await useLayout(c, "versus");
  assert.equal(by("big").hidden, false);
  assert.equal(by("big").flipX, true);
  assert.equal(by("mid").hidden, false);
  assert.equal(by("off").hidden, true);
  assert.equal(c.store.doc.layers.filter((l) => l.asset === "ast_big").length, 1);
  assert.equal(c.said.length, 1);
});

Deno.test("layouts: a cutout goes to the person's place even when it is small, a logo stays on top", async () => {
  const c = layoutCtx([photo({ id: "me", mask: "ast_mask", w: 180, h: 324 }), photo({ id: "logo", w: 180, h: 180 })]);
  await useLayout(c, "big-reaction");
  const by = (a) => c.store.doc.layers.find((l) => l.asset === `ast_${a}`);
  assert.equal(by("me").slot, "person");
  assert.ok(by("me").h > 400);
  assert.equal(by("logo").w, 180);
});

Deno.test("layouts: a photo without a place comes back after a reload, one the user hid does not", async () => {
  const c = layoutCtx([photo({ id: "one" }), photo({ id: "two" })]);
  await useLayout(c, "type-poster");
  const again = layoutCtx(JSON.parse(JSON.stringify(c.store.doc.layers)));
  await useLayout(again, "versus");
  assert.deepEqual(again.store.doc.layers.filter((l) => l.asset).map((l) => l.hidden), [false, false]);
  // Shown and hidden by hand: from then on it is the user's choice.
  const d = layoutCtx(JSON.parse(JSON.stringify(c.store.doc.layers)));
  const id = d.store.doc.layers.find((l) => l.asset === "ast_one").id;
  d.store.patch(id, { hidden: false });
  d.store.patch(id, { hidden: true });
  await useLayout(d, "versus");
  assert.equal(d.store.doc.layers.find((l) => l.asset === "ast_one").hidden, true);
  assert.equal(d.store.doc.layers.find((l) => l.asset === "ast_two").hidden, false);
});

Deno.test("layouts: replaced words are said, a layout's own are not", async () => {
  const c = layoutCtx([text({ text: "My own title" })]);
  await useLayout(c, "type-poster");
  assert.match(c.said[0], /words were replaced/);
  await useLayout(c, "versus");
  assert.equal(c.said.length, 1);
});

Deno.test("text styles: a curve is part of the look", () => {
  assert.equal(styleProps({ ...TEXT_STYLES[0].look, curve: 40 }, 100).curve, 40);
  assert.ok(!("curve" in styleProps(TEXT_STYLES[0].look, 100)));
});

Deno.test("emoji: flags, keycaps and families are taken whole", () => {
  for (const e of ["🇯🇵", "5️⃣", "👨‍👩‍👧‍👦", "🏴󠁧󠁢󠁳󠁣󠁴󠁿"]) assert.deepEqual(findEmoji(e).map((x) => x.char), [e]);
  assert.equal(findEmoji("5").filter((x) => x.words === "typed").length, 0);
});
