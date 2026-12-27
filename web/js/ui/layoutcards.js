// Layout cards for Home and the library: a button with the layout drawn on it
// by the app's own renderer, at the shape of the canvas it is for. Cards draw
// when they come near the screen, one after another, and keep their picture.

import { h } from "./dom.js";
import { layoutsFor, layoutDoc } from "../library/layouts.js";
import { renderToCanvas } from "../core/render.js";

const drawn = new Map(); // "id|w|h" -> Promise<canvas>
let queue = Promise.resolve();

function picture(ctx, id, W, H, side) {
  const ratio = Math.round((W / H) * 100) / 100;
  const key = `${id}|${ratio}|${side}`;
  if (!drawn.has(key)) {
    const job = queue.then(async () => {
      const doc = await layoutDoc(id, W, H, ctx.fonts);
      return renderToCanvas(doc, { scale: Math.min(1, side / Math.max(W, H)), assets: ctx.assets, fonts: ctx.fonts, slots: true, cap: side * 2 });
    });
    // A pause between cards keeps scrolling and typing smooth.
    queue = job.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 0)));
    job.catch(() => drawn.delete(key));
    drawn.set(key, job);
  }
  return drawn.get(key);
}

// [button, ...] for a W x H canvas. onPick(layout). side: the longest side in
// device pixels.
export function layoutCards(ctx, W, H, { onPick, side = 400, skip = 0, limit = Infinity } = {}) {
  const seen =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (list) => {
            for (const e of list) {
              if (!e.isIntersecting) continue;
              seen.unobserve(e.target);
              paint(e.target);
            }
          },
          { rootMargin: "200px" },
        )
      : null;
  function paint(card) {
    picture(ctx, card.dataset.layout, W, H, side).then(
      (src) => {
        const c = h("canvas", { "aria-hidden": "true" });
        c.width = src.width;
        c.height = src.height;
        c.getContext("2d").drawImage(src, 0, 0);
        card.firstChild.replaceChildren(c);
        card.classList.add("ready");
      },
      (err) => console.warn("A layout could not be drawn.", err),
    );
  }
  return layoutsFor(W, H)
    .slice(skip, skip + limit)
    .map((def) => {
      const card = h("button", { type: "button", class: "lay-card", dataset: { layout: def.id }, "aria-label": `${def.label} layout` }, h("span", { class: "lay-art", style: { aspectRatio: `${W} / ${H}` } }), h("span", { class: "lay-name" }, def.label));
      card.addEventListener("click", () => onPick(def));
      if (seen) seen.observe(card);
      else paint(card);
      return card;
    });
}
