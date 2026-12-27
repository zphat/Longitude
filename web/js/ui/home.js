// Home: the full-screen start overlay. Recent designs in one row, then a new
// one (a blank canvas or a ready-made layout, in the common sizes; every other
// size is in one list), a drop zone and the quick tools. Esc closes it when a
// design is open.

import { h, clear, isTyping, debounce } from "./dom.js";
import { icon } from "./icons.js";
import { segmented } from "./controls.js";
import { logoMark, sizeLabel, openSizes } from "./shell.js";
import { loadLayoutCards, loadCompose } from "./ondemand.js";
import { keysLabel } from "../app/context.js";
import { kbdNodes } from "./menus.js";
import { foreignModal } from "./keyboard.js";
import { session, openFiles, newDesign, openStoredDesign, duplicateDesign, deleteDesign, renameDesign, pickFiles, OPEN_ACCEPT, saveCopy } from "./commands-core.js";

// ---- pure helpers -------------------------------------------------------------------

export function relativeTime(ms, now = Date.now()) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const s = Math.round((now - ms) / 1000);
  if (s < 45) return "Just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return hr === 1 ? "1 hour ago" : `${hr} hours ago`;
  const d = Math.round(hr / 24);
  if (d <= 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

// How many cards of at least `min` px fit in one row of `width` px with
// `gap` between them (the same count CSS auto-fill makes).
export function rowCapacity(width, min, gap) {
  if (!(width > 0) || !(min > 0)) return 0;
  return Math.max(1, Math.floor((width + gap) / (min + gap)));
}

// Arrow-key movement between cards laid out in a wrapping grid.
function gridNav(container, selector) {
  container.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) || isTyping(e.target)) return;
    const items = [...container.querySelectorAll(selector)].filter((el) => el.offsetParent !== null);
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    let target = null;
    if (e.key === "ArrowLeft") target = items[i - 1];
    else if (e.key === "ArrowRight") target = items[i + 1];
    else {
      const r = items[i].getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const down = e.key === "ArrowDown";
      const rects = items.map((el) => el.getBoundingClientRect());
      const cands = items.filter((_, j) => (down ? rects[j].top > r.bottom - 4 : rects[j].bottom < r.top + 4));
      if (cands.length) {
        const tops = cands.map((el) => el.getBoundingClientRect().top);
        const rowY = down ? Math.min(...tops) : Math.max(...tops);
        const row = cands.filter((el) => Math.abs(el.getBoundingClientRect().top - rowY) < 6);
        const dx = (el) => {
          const q = el.getBoundingClientRect();
          return Math.abs(q.left + q.width / 2 - cx);
        };
        target = row.sort((a, b) => dx(a) - dx(b))[0];
      }
    }
    if (target) {
      e.preventDefault();
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    }
  });
}

const QUICK_TOOLS = [
  { kind: "remove-bg", icon: "remove-bg", title: "Remove a background" },
  { kind: "compress", icon: "image-down", title: "Compress images" },
  { kind: "convert", icon: "scaling", title: "Resize or convert" },
];

const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");

// ---- home --------------------------------------------------------------------------------

// Recent cards: the narrowest a card gets, the gap between them, and how many
// are drawn before "Show all" (more than ever fit in one row).
const RECENT_MIN = 184;
const RECENT_GAP = 16;
const RECENT_ROW_MAX = 12;
// The sizes people make most, as tabs; the rest are under "All sizes".
const START_SIZES = [
  ["yt-thumb", "Thumbnail"],
  ["yt-shorts", "Shorts"],
  ["sp-podcast", "Podcast cover"],
  ["square", "Square post"],
];
const LEAD_CELLS = 4; // the first layout takes two columns and two rows
// Rows of cards before "All layouts", by columns: always full rows.
export const startCells = (cols, roomy = false) => cols * (cols >= 4 ? (roomy ? 3 : 2) : cols === 3 ? 3 : 4) - LEAD_CELLS;
const START_MAX = 12;

// The "Get background removal ready" card: its prefs key and how long "Not now" hides it.
const BG_CARD_PREF = "bgReadyCard";
export const BG_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

// "Not now" on that card hides it for 7 days; the second "Not now" for good.
// pref: what prefs holds under bgReadyCard ({ until, count, never } or nothing).
export function bgCardSnoozed(pref, now = Date.now()) {
  if (!pref || typeof pref !== "object") return false;
  return !!pref.never || Number(pref.until) > now;
}

export function bgCardSnooze(pref, now = Date.now()) {
  const count = (Number(pref?.count) || 0) + 1;
  return { until: now + BG_SNOOZE_MS, count, never: count >= 2 };
}

// The "Get the desktop app" card on the web version. Windows only (so is the
// installer), never inside the desktop app, and only once the person has a
// design, so a first look is not a sales pitch. "Not now" hides it for 30 days,
// a second "Not now" or a click on Download for good (same pref shape as above).
const DESK_CARD_PREF = "desktopCard";
export const DESK_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
export const DESKTOP_DOWNLOAD = "https://github.com/zphat/Longitude/releases/latest/download/Longitude-Setup.exe";

export function deskCardSnooze(pref, now = Date.now()) {
  const count = (Number(pref?.count) || 0) + 1;
  return { until: now + DESK_SNOOZE_MS, count, never: count >= 2 };
}

export function showDesktopCard({ desktop, platform, designs, pref, now = Date.now() }) {
  if (desktop || !/win/i.test(platform || "") || !(designs > 0)) return false;
  return !bgCardSnoozed(pref, now);
}

export function mountHome(ctx, el = document.getElementById("home")) {
  let isOpen = false;
  let thumbs = new Map(); // "id:updated:size" -> object URL, reused across refreshes
  let showAll = false;
  let recentCache = [];
  let recentCols = 0;
  let pendingFocus = null;

  el.classList.add("home", "grain");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Home");
  el.tabIndex = -1;

  // Actions started from Home report their own failures.
  const go = (p) =>
    Promise.resolve(p).catch((err) => {
      console.error(err);
      ctx.ui.toast?.(err?.message || "That did not work.", { kind: "error" });
    });

  // ---- header

  const closeBtn = h("button", { type: "button", class: "btn ghost home-close", "data-tip": "Back to your design", "data-kbd": "Esc" }, icon("x", { size: "sm" }), h("span", null, "Close"));
  closeBtn.addEventListener("click", () => close());
  const openBtn = h("button", { type: "button", class: "btn ghost" }, icon("folder-open", { size: "sm" }), h("span", null, "Open a file"));
  openBtn.addEventListener("click", () => ctx.commands.run("file.open"));
  const themeBtn = h("button", { type: "button", class: "icon-btn", "data-tip": "Switch theme", "aria-label": "Switch theme", "data-cmd": "view.theme" }, icon("palette"));
  themeBtn.addEventListener("click", () => ctx.commands.run("view.theme"));
  const settingsBtn = h("button", { type: "button", class: "icon-btn", "data-tip": "Settings", "aria-label": "Settings", "data-cmd": "app.settings" }, icon("settings"));
  settingsBtn.addEventListener("click", () => ctx.commands.run("app.settings"));
  const header = h(
    "header",
    { class: "home-top" },
    h("div", { class: "home-brand" }, logoMark({ size: 27 }), h("span", { class: "wordmark" }, "Longitude")),
    h("div", { class: "home-actions" }, openBtn, themeBtn, settingsBtn, closeBtn),
  );

  // ---- hero

  const hero = h("section", { class: "home-hero" }, h("h1", { class: "home-title", id: "home-title" }, "What are we making?"));
  el.setAttribute("aria-labelledby", "home-title");

  // ---- drop zone

  const chooseBtn = h("button", { type: "button", class: "btn" }, icon("image-plus", { size: "sm" }), h("span", null, "Choose an image"));
  const drop = h(
    "div",
    { class: "home-drop" },
    h("span", { class: "drop-icon" }, icon("upload", { size: "lg" })),
    h("span", { class: "drop-title" }, "Drop an image to start"),
    h("span", { class: "drop-sub" }, "It stays on this computer."),
    h("span", { class: "drop-actions" }, chooseBtn, h("span", { class: "drop-paste" }, kbdNodes(keysLabel("Mod+V")), " to paste")),
  );
  chooseBtn.addEventListener("click", async () => {
    const files = await pickFiles({ accept: OPEN_ACCEPT, multiple: true });
    if (files.length) go(openFiles(ctx, files));
  });
  // The whole zone is a big target for the mouse; the button is the keyboard way in.
  drop.addEventListener("click", (e) => {
    if (!e.target.closest("button")) chooseBtn.click();
  });

  // ---- a new design: a size, then blank or a layout

  let size = null; // the preset the cards are for
  let allLayouts = false;
  let startTurn = 0;
  const startGrid = h("div", { class: "start-grid" });
  const blankBtn = () => startGrid.querySelector(".start-blank");
  const startTabs = h("div", { class: "start-tabs" });
  const allSizes = h("button", { type: "button", class: "btn ghost start-all", "aria-haspopup": "dialog" }, h("span", null, "All sizes"), icon("chevron-down", { size: "sm" }));
  allSizes.addEventListener("click", () =>
    openSizes(ctx, allSizes, {
      title: "Start blank in any size",
      submitLabel: "Create",
      placement: "bottom-end",
      custom: ctx.prefs.get("lastCustomSize", null),
      onPick: ({ width, height, preset }) => {
        if (!preset) ctx.prefs.set("lastCustomSize", { width, height });
        go(newDesign(ctx, preset ? { preset } : { width, height }));
      },
    }),
  );
  const moreText = h("span");
  const moreLayouts = h("button", { type: "button", class: "btn start-more", hidden: true }, moreText, icon("chevron-down", { size: "sm" }));
  moreLayouts.addEventListener("click", () => {
    allLayouts = !allLayouts;
    fitStart();
  });
  const startSection = h("section", { class: "home-start", "aria-labelledby": "home-start-h" }, h("div", { class: "home-row-head" }, h("h2", { class: "home-h", id: "home-start-h" }, "Start new"), startTabs, allSizes), startGrid, moreLayouts);

  function renderPresets() {
    const tabs = START_SIZES.map(([id, label]) => ({ preset: ctx.presets?.get?.(id), label })).filter((t) => t.preset);
    const want = ctx.prefs.get("homeSize", "yt-thumb");
    size = (tabs.find((t) => t.preset.id === want) || tabs[0])?.preset || ctx.presets?.list?.()[0] || null;
    clear(startTabs);
    if (tabs.length > 1) {
      startTabs.append(
        segmented({
          value: size.id,
          options: tabs.map((t) => ({ value: t.preset.id, label: t.label, tip: sizeLabel(t.preset.width, t.preset.height) })),
          onChange: (id) => {
            ctx.prefs.set("homeSize", id);
            size = ctx.presets.get(id);
            allLayouts = false;
            renderStart();
          },
        }),
      );
    }
    renderStart();
  }

  function blankCard() {
    const card = h(
      "button",
      { type: "button", class: "start-card start-blank", "aria-label": `Blank ${size.label}, ${sizeLabel(size.width, size.height)}`, "data-tip": size.note || null, "data-tip-place": "bottom" },
      h("span", { class: "start-art", style: { aspectRatio: `${size.width} / ${size.height}` } }, icon("plus")),
      h("span", { class: "start-name" }, "Blank", h("span", { class: "num" }, sizeLabel(size.width, size.height))),
    );
    card.addEventListener("click", () => go(newDesign(ctx, { preset: size.id })));
    return card;
  }

  // Blank is there at once; the layouts draw themselves a moment later, in
  // places that are already held for them.
  function renderStart() {
    if (!size) return;
    const turn = ++startTurn;
    const ratio = size.width / size.height;
    const { width, height, id: preset } = size;
    const focused = startGrid.contains(document.activeElement);
    startGrid.dataset.shape = ratio > 1.2 ? "wide" : ratio < 0.8 ? "tall" : "square";
    const hold = Array.from({ length: START_MAX }, (_, i) => h("span", { class: ["start-card start-hold", !i && "start-lead"], "aria-hidden": "true" }, h("span", { class: "start-art", style: { aspectRatio: `${width} / ${height}` } }), h("span", { class: "start-name" }, "\u00a0")));
    const blank = blankCard();
    startGrid.replaceChildren(hold[0], blank, ...hold.slice(1));
    fitStart();
    if (focused) blank.focus({ preventScroll: true });
    if (!isOpen) return;
    loadLayoutCards().then(
      ({ layoutCards }) => {
        if (turn !== startTurn) return;
        const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
        const side = Math.round(260 * dpr * (ratio < 1 ? 1.2 : 1));
        const onPick = (def) => go(loadCompose().then((m) => m.startFromLayout(ctx, def.id, { preset })));
        const [lead] = layoutCards(ctx, width, height, { side: side * 2, limit: 1, onPick });
        const cards = layoutCards(ctx, width, height, { side, skip: 1, onPick });
        lead.classList.add("start-lead");
        lead.append(h("span", { class: "btn primary start-go", "aria-hidden": "true" }, "Start with this"));
        layoutCount = cards.length + 1;
        for (const c of [lead, ...cards]) c.classList.add("start-card");
        startGrid.replaceChildren(lead, blank, ...cards);
        fitStart();
      },
      (err) => {
        console.error("The layouts could not load.", err);
        if (turn === startTurn) startGrid.replaceChildren(blank);
      },
    );
  }
  gridNav(startGrid, "button.start-card:not([hidden])");

  // Full rows only, until "All layouts" is open.
  let layoutCount = 0;
  function fitStart() {
    const cols = getComputedStyle(startGrid).gridTemplateColumns.split(" ").length;
    // With no designs yet the layouts have the page to themselves.
    const room = 1 + startCells(cols, recentSection.hidden && startGrid.dataset.shape !== "tall");
    const cards = startGrid.children;
    for (let i = 0; i < cards.length; i++) cards[i].hidden = !allLayouts && i >= room;
    moreLayouts.hidden = !layoutCount || cards.length <= room;
    moreText.textContent = allLayouts ? "Fewer layouts" : `All ${layoutCount} layouts`;
    moreLayouts.setAttribute("aria-expanded", String(allLayouts));
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(() => isOpen && fitStart()).observe(startGrid);

  // ---- quick tools

  const toolsEl = h("div", { class: "tool-grid" });
  // The remove-bg card says what the first use costs ("One-time 69 MB download") or how the download is going.
  const bgToolStatus = h("span", { class: "tool-status", hidden: true });
  for (const t of QUICK_TOOLS) {
    const card = h(
      "button",
      { type: "button", class: "tool-card" },
      h("span", { class: "tool-icon" }, icon(t.icon)),
      h("span", { class: "tool-text" }, h("span", { class: "tool-title" }, t.title), t.kind === "remove-bg" ? bgToolStatus : null),
    );
    card.addEventListener("click", () => ctx.ui.openQuickTool?.(t.kind, {}));
    card.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      card.classList.add("drag-over");
      el.classList.remove("dragging");
    });
    card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
    card.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      card.classList.remove("drag-over");
      ctx.ui.openQuickTool?.(t.kind, { files: [...e.dataTransfer.files] });
    });
    toolsEl.append(card);
  }
  gridNav(toolsEl, ".tool-card");

  // ---- background removal: get it ready before the first cutout
  //
  // While the default model is not on this computer a card offers the
  // one-time download; it shows the progress (with Cancel), says "Ready" for
  // a moment and goes. "Not now" hides it for 7 days, a second "Not now" for
  // good. A download started anywhere else shows its progress here too.

  const bgCard = h("section", { class: "home-bg", hidden: true, "aria-labelledby": "home-bg-title" });
  let bgView = null; // { key, bar, track, line } of what the card shows
  let bgReadyTimer = 0;
  let bgLastState = null;

  function snoozeBg() {
    ctx.prefs.set(BG_CARD_PREF, bgCardSnooze(ctx.prefs.get(BG_CARD_PREF, null)));
    hideBgCard();
  }

  const modelName = (label) => String(label || "").replace(/\s*\(.*\)\s*$/, "") || "background removal";

  // True when some other downloadable model already works on this computer.
  function otherModelReady(id) {
    try {
      return ctx.bg.providers.list().some((p) => p.id !== id && p.kind === "ml" && ctx.bg.status(p.id)?.ready);
    } catch {
      return false;
    }
  }

  function hideBgCard() {
    clearTimeout(bgReadyTimer);
    bgReadyTimer = 0;
    const hadFocus = bgCard.contains(document.activeElement);
    bgCard.hidden = true;
    bgView = null;
    if (hadFocus) (blankBtn() || el).focus({ preventScroll: true });
  }

  function bgStatus() {
    try {
      return ctx.bg?.status?.() || null;
    } catch {
      return null;
    }
  }

  function bgButton(label, kind, onClick, iconName) {
    const b = h("button", { type: "button", class: ["btn", kind] }, iconName ? icon(iconName, { size: "sm" }) : null, h("span", null, label));
    b.addEventListener("click", onClick);
    return b;
  }

  function bgFrame(key, { iconName, title, text, tone = "", body = [], actions = [] }) {
    const hadFocus = bgCard.contains(document.activeElement);
    bgCard.dataset.state = key.split(":")[0];
    bgCard.className = ["home-bg", tone].filter(Boolean).join(" ");
    const head = h(
      "div",
      { class: "home-bg-head" },
      h("span", { class: "home-bg-icon", "aria-hidden": "true" }, icon(iconName, { size: "sm" })),
      h("div", { class: "home-bg-copy" }, h("h2", { class: "home-bg-title", id: "home-bg-title" }, title), h("p", { class: "home-bg-text" }, text)),
    );
    // append() prints a null as text, so only real nodes go in.
    clear(bgCard).append(head, ...body, ...(actions.length ? [h("div", { class: "home-bg-actions" }, actions)] : []));
    bgCard.hidden = false;
    // The keyboard stays in the card when it changes under it.
    if (hadFocus) (bgCard.querySelector(".home-bg-actions button") || el).focus({ preventScroll: true });
  }

  function paintBgCard(s = bgStatus()) {
    const bg = ctx.bg;
    const was = bgLastState;
    bgLastState = s?.state || null;
    // Only models built from BG_CONFIG (s.model) have a download prepare() can
    // run; a mod's provider fetches its own files when it runs.
    if (!bg?.describe || !s || s.kind !== "ml" || !s.model) return hideBgCard();
    const words = bg.describe(s);
    if (s.state === "downloading") {
      if (bgView?.key !== "downloading") {
        clearTimeout(bgReadyTimer);
        const bar = h("span", { class: "home-bg-bar" });
        const track = h("div", { class: "home-bg-track", role: "progressbar", "aria-label": "Download progress", "aria-valuemin": "0", "aria-valuemax": "100" }, bar);
        const line = h("p", { class: "home-bg-line num" });
        bgFrame("downloading", {
          iconName: "download",
          tone: "busy",
          title: "Downloading background removal",
          text: "You can start a design meanwhile. It keeps going in the background.",
          body: [track, line],
          actions: [bgButton("Cancel", "ghost", () => bg.cancelDownload?.(s.id))],
        });
        bgView = { key: "downloading", bar, track, line };
      }
      bgView.bar.style.width = `${words.percent}%`;
      bgView.track.setAttribute("aria-valuenow", String(words.percent));
      bgView.line.textContent = words.detail;
      return;
    }
    // Another model already works here (the user made Best the default, say):
    // the card names the model instead of offering background removal itself.
    const name = modelName(s.label);
    const another = otherModelReady(s.id);
    if (s.ready) {
      // Just finished while the card was up: a short "Ready", then it goes.
      if (was === "downloading" && !bgCard.hidden) {
        bgFrame("ready", { iconName: "check-circle", tone: "done", title: another ? `${name} is ready` : "Background removal is ready", text: "It works offline now." });
        bgView = { key: "ready" };
        clearTimeout(bgReadyTimer);
        bgReadyTimer = setTimeout(hideBgCard, 2400);
      } else if (bgView?.key !== "ready") hideBgCard();
      return;
    }
    // A browser that keeps no downloads for this site has nothing to get ready.
    if (bgCardSnoozed(ctx.prefs.get(BG_CARD_PREF, null)) || s.state === "checking" || s.storable === false) return hideBgCard();
    if (s.state === "error") {
      const key = `error:${s.id}:${words.detail}`;
      if (bgView?.key === key) return;
      bgFrame(key, {
        iconName: "alert-triangle",
        tone: "warn",
        title: "The download stopped",
        text: words.detail,
        actions: [bgButton("Try again", "", () => startBgDownload(s.id), "refresh"), bgButton("Not now", "ghost", snoozeBg)],
      });
      bgView = { key };
      return;
    }
    const key = `idle:${s.id}:${words.short}:${another}`;
    if (bgView?.key === key) return;
    bgFrame(key, {
      iconName: "remove-bg",
      title: another ? `Download the ${name} model` : "Get background removal ready",
      text: `${words.short}. It runs on this computer and works offline after.`,
      actions: [bgButton("Download now", "", () => startBgDownload(s.id), "download"), bgButton("Not now", "ghost", snoozeBg)],
    });
    bgView = { key };
  }

  function startBgDownload(id) {
    // A failure lands in the status, which the card shows.
    ctx.bg?.prepare?.(id).catch(() => {});
  }

  // ---- the desktop app: a quiet offer on the web version

  const deskDownload = h(
    "a",
    { class: "btn", href: DESKTOP_DOWNLOAD, target: "_blank", rel: "noopener" },
    icon("download", { size: "sm" }),
    h("span", null, "Download for Windows"),
  );
  const deskNotNow = bgButton("Not now", "ghost", () => {
    ctx.prefs.set(DESK_CARD_PREF, deskCardSnooze(ctx.prefs.get(DESK_CARD_PREF, null)));
    paintDeskCard();
  });
  deskDownload.addEventListener("click", () => {
    ctx.prefs.set(DESK_CARD_PREF, { never: true });
    setTimeout(paintDeskCard, 600);
  });
  const deskCard = h(
    "section",
    { class: "home-bg home-desk", hidden: true, "aria-labelledby": "home-desk-title" },
    h(
      "div",
      { class: "home-bg-head" },
      h("span", { class: "home-bg-icon", "aria-hidden": "true" }, icon("monitor", { size: "sm" })),
      h(
        "div",
        { class: "home-bg-copy" },
        h("h2", { class: "home-bg-title", id: "home-desk-title" }, "Get the desktop app"),
        h("p", { class: "home-bg-text" }, "Background removal is built in, it works offline, and it opens like any other program. Free for Windows."),
      ),
    ),
    h("div", { class: "home-bg-actions" }, deskDownload, deskNotNow),
  );

  function paintDeskCard() {
    paintBgTool();
    // One offer at a time.
    const show = bgCard.hidden && showDesktopCard({
      desktop: !!(ctx.desktop || document.documentElement.dataset.desktop),
      platform: navigator.userAgentData?.platform || navigator.platform || "",
      designs: recentCache.length,
      pref: ctx.prefs.get(DESK_CARD_PREF, null),
    });
    if (!show && deskCard.contains(document.activeElement)) (blankBtn() || el).focus({ preventScroll: true });
    deskCard.hidden = !show;
  }

  function paintBgTool(s = bgStatus()) {
    const words = s && ctx.bg?.describe ? ctx.bg.describe(s) : null;
    const quiet = !words || s.kind !== "ml" || s.ready || s.state === "checking";
    bgToolStatus.textContent = quiet ? "" : words.short;
    // The card below already says it.
    bgToolStatus.hidden = quiet || !bgCard.hidden;
    bgToolStatus.classList.toggle("busy", s?.state === "downloading");
  }

  ctx.on("bg-model", (s) => {
    if (!s || !ctx.bg) return;
    if (s.id !== ctx.bg.defaultProvider) {
      // Another model got ready or went: the offer may name the model now.
      if (!bgCard.hidden && bgView?.key?.startsWith("idle:")) paintBgCard();
      return;
    }
    paintBgCard(s);
    paintBgTool(s);
    paintDeskCard();
  });
  ctx.on("prefs", (d) => {
    if (d?.key === "bgProvider") {
      bgView = null;
      bgLastState = null;
      ctx.bg?.refreshStatus?.(ctx.bg.defaultProvider)?.catch?.(() => {});
    } else if (d?.key !== BG_CARD_PREF) return;
    paintBgCard();
    paintBgTool();
  });

  // ---- recent

  const recentGrid = h("div", { class: "recent-grid", role: "list", "aria-labelledby": "home-recent-h" });
  const recentMore = h("button", { type: "button", class: "btn ghost recent-more", hidden: true, "aria-expanded": "false" });
  recentMore.addEventListener("click", () => {
    showAll = !showAll;
    renderRecent(recentCache);
  });
  const storageNote = h("p", { class: "home-note", hidden: true }, icon("alert-triangle", { size: "sm" }), h("span", null, "This browser is not keeping data for this site, so designs last until you close the tab. Save a copy of each one to keep it."));
  // Where the designs live, next to the designs.
  const keepNote = h("span", { class: "home-keep", hidden: true }, "Kept in this browser only. To be safe, save a copy from a design's menu.");
  const recentSection = h("section", { class: "home-recent", hidden: true }, h("div", { class: "home-row-head" }, h("h2", { class: "home-h", id: "home-recent-h" }, "Recent"), keepNote, recentMore), recentGrid);
  gridNav(recentGrid, ".recent-open");

  // Rename, duplicate and delete live in one menu per card: the "more" button
  // or a right click (the menu key and Shift+F10 too). F2 and Delete work on a
  // focused card.
  function cardMenu(p, at) {
    const isCurrent = session.open && ctx.store?.doc?.id === p.id;
    ctx.ui.menu(
      [
        { label: isCurrent ? "Back to this design" : "Open", icon: "folder-open", run: () => go(openStoredDesign(ctx, p.id)) },
        { label: "Rename", icon: "edit", kbd: "F2", run: () => go(rename(p)) },
        { label: "Duplicate", icon: "copy-plus", run: () => go(duplicate(p)) },
        { label: "Save a copy to this computer", icon: "save", run: () => go(saveCopy(ctx, p.id)) },
        "-",
        { label: "Delete", icon: "trash", kbd: "Del", danger: true, run: () => go(remove(p)) },
      ],
      at instanceof Element ? { anchor: at, placement: "bottom-end", minWidth: 200 } : { x: at.x, y: at.y, minWidth: 200 },
    );
  }

  function thumbUrl(p, next) {
    if (!p.thumb) return null;
    const key = `${p.id}:${p.updated}:${p.thumb.size}`;
    const url = thumbs.get(key) || next.get(key) || URL.createObjectURL(p.thumb);
    next.set(key, url);
    return url;
  }

  function recentCard(p, next) {
    const url = thumbUrl(p, next);
    const isCurrent = session.open && ctx.store?.doc?.id === p.id;
    const thumb = h(
      "span",
      { class: "recent-thumb" },
      url ? h("img", { src: url, alt: "", draggable: "false", decoding: "async", loading: "lazy" }) : h("span", { class: "recent-blank" }, icon("image", { size: "sm" })),
      p.versions ? h("span", { class: "recent-letter", "data-tip": `Version ${p.versions.label}` }, p.versions.label) : null,
    );
    // The time gives way (an ellipsis) before the size does on a narrow card.
    const when = h("span", { class: isCurrent ? "recent-when recent-now" : "recent-when" }, isCurrent ? "Editing now" : relativeTime(p.updated));
    const main = h(
      "button",
      { type: "button", class: "recent-open", "aria-label": `${isCurrent ? "Back to" : "Open"} ${p.name}` },
      thumb,
      h(
        "span",
        { class: "recent-meta" },
        h("span", { class: "recent-name" }, p.name),
        h("span", { class: "recent-sub" }, when, h("span", { class: "dotsep" }, "·"), h("span", { class: "num" }, sizeLabel(p.width, p.height))),
      ),
    );
    main.addEventListener("click", () => go(openStoredDesign(ctx, p.id)));
    const more = h("button", { type: "button", class: "icon-btn sm recent-menu", "data-tip": "Rename, duplicate, save a copy or delete", "aria-label": `More for ${p.name}`, "aria-haspopup": "menu" }, icon("more-horizontal", { size: "sm" }));
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      cardMenu(p, more);
    });
    const card = h("div", { class: ["recent-card", isCurrent && "current"], role: "listitem", "data-id": p.id }, main, more);
    card.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      cardMenu(p, { x: e.clientX, y: e.clientY });
    });
    main.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Delete" || e.key === "Backspace") go(remove(p));
      else if (e.key === "F2") go(rename(p));
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    return card;
  }

  async function rename(p) {
    const name = await ctx.ui.prompt({ title: "Rename design", value: p.name, placeholder: "Design name", ok: "Rename", maxLength: 120 });
    if (!name || name === p.name) return;
    await renameDesign(ctx, p.id, name);
    if (session.open && ctx.store.doc.id === p.id) await session.autosave?.flush?.({ thumb: false });
    refresh();
  }

  async function duplicate(p) {
    try {
      const copy = await duplicateDesign(ctx, p.id, { thumb: p.thumb });
      ctx.ui.toast(`Made a copy: ${copy.name}`, { kind: "ok" });
      refresh();
    } catch (err) {
      ctx.ui.toast(err.message || "That design could not be copied.", { kind: "error" });
    }
  }

  async function remove(p) {
    const ok = await ctx.ui.confirm({
      title: "Delete this design?",
      message: `“${p.name}” will be removed from ${ctx.desktop ? "Longitude" : "this browser"}. This cannot be undone.`,
      ok: "Delete",
      cancel: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDesign(ctx, p.id);
      ctx.ui.toast(`Deleted “${p.name}”`, { kind: "info" });
    } catch (err) {
      ctx.ui.toast(err.message || "That design could not be deleted.", { kind: "error" });
    }
    paintClose();
    refresh();
  }

  function renderRecent(list) {
    // Keep the keyboard where it was when the cards are drawn again.
    const focusedCard = recentGrid.contains(document.activeElement) ? document.activeElement.closest?.(".recent-card") : null;
    const focusedId = focusedCard?.dataset.id;
    const focusedAt = focusedCard ? [...recentGrid.children].indexOf(focusedCard) : -1;
    const focusedMenu = !!document.activeElement?.classList?.contains("recent-menu");
    const next = new Map();
    const shown = showAll ? list : list.slice(0, RECENT_ROW_MAX);
    clear(recentGrid).append(...shown.map((p) => recentCard(p, next)));
    for (const [key, url] of thumbs) if (!next.has(key)) URL.revokeObjectURL(url);
    thumbs = next;
    if (!list.length) showAll = false;
    recentSection.hidden = !list.length;
    storageNote.hidden = ctx.assets?.persistent !== false;
    keepNote.hidden = !!ctx.desktop || !list.length || !storageNote.hidden || ctx.prefs.get("storageKept", true) !== false;
    recentCols = 0;
    fitRecent();
    fitStart();
    if (focusedCard) {
      // The same design, or (it was deleted) the card that took its place.
      const cards = [...recentGrid.children].filter((c) => !c.hidden);
      const card = cards.find((c) => c.dataset.id === focusedId) || cards[Math.min(focusedAt, cards.length - 1)];
      (card?.querySelector(focusedMenu ? ".recent-menu" : ".recent-open") || blankBtn())?.focus({ preventScroll: true });
    }
    applyFocus();
  }

  // One row of cards unless "Show all" is on; the rest wait behind the button.
  function fitRecent() {
    const cols = rowCapacity(recentGrid.clientWidth, RECENT_MIN, RECENT_GAP) || 4;
    if (cols !== recentCols) {
      recentCols = cols;
      const cards = recentGrid.children;
      for (let i = 0; i < cards.length; i++) cards[i].hidden = !showAll && i >= cols;
      recentMore.hidden = recentCache.length <= cols;
      recentMore.textContent = showAll ? "Show fewer" : `Show all ${recentCache.length}`;
      recentMore.setAttribute("aria-expanded", String(showAll));
    }
    // A name cut short shows in full in the card's tooltip.
    for (const name of recentGrid.querySelectorAll(".recent-name")) {
      const btn = name.closest(".recent-open");
      if (!btn) continue;
      if (name.scrollWidth > name.clientWidth + 1) btn.dataset.tip = name.textContent;
      else delete btn.dataset.tip;
    }
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(() => isOpen && fitRecent()).observe(recentGrid);

  let refreshing = 0;
  async function refresh() {
    const ticket = ++refreshing;
    let list = [];
    try {
      list = (await ctx.projects?.list?.()) || [];
    } catch (err) {
      console.error(err);
    }
    if (ticket !== refreshing) return;
    recentCache = list;
    renderRecent(list);
    paintDeskCard();
  }
  const refreshSoon = debounce(() => isOpen && refresh(), 250);

  // ---- layout

  const footer = h(
    "footer",
    { class: "home-foot" },
    h("span", null, icon("shield", { size: "sm" }), "Everything stays on this computer. No account, no uploads."),
    h("span", { class: "muted" }, `Longitude ${ctx.version || ""} · open source`),
  );

  const dragHint = h("div", { class: "home-drag-hint", "aria-hidden": "true" }, icon("upload", { size: "lg" }), h("span", null, "Drop to start a design"));

  const main = h(
    "div",
    { class: "home-scroll" },
    h(
      "div",
      { class: "home-inner" },
      header,
      h(
        "div",
        { class: "home-grid" },
        h("div", { class: "home-main" }, hero, storageNote, recentSection, startSection),
        h("aside", { class: "home-side" }, drop, h("section", { class: "home-tools" }, h("h2", { class: "home-h" }, "Quick tools"), toolsEl), bgCard, deskCard),
      ),
      footer,
    ),
  );
  clear(el).append(main, dragHint);

  // ---- drag and drop, paste

  let dragTimer = 0;
  el.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    el.classList.add("dragging");
    clearTimeout(dragTimer);
    dragTimer = setTimeout(() => el.classList.remove("dragging"), 160);
  });
  el.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove("dragging");
    const files = [...e.dataTransfer.files];
    if (files.length) go(openFiles(ctx, files));
  });

  // Capture phase, so the editor's paste handler never sees a paste meant for
  // Home. A sheet opened over Home (quick tools, Settings) gets its own pastes.
  window.addEventListener(
    "paste",
    (e) => {
      if (!isOpen || isTyping(e.target) || ctx.ui.isBlocking?.() || foreignModal()) return;
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length) {
        for (const item of e.clipboardData?.items || []) {
          if (item.kind === "file") {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const images = files.filter((f) => /^image\//.test(f.type));
      if (images.length) go(openFiles(ctx, images));
      else ctx.ui.toast?.("Copy an image first, then paste it here to start.", { kind: "info", id: "home-paste" });
    },
    true,
  );

  window.addEventListener("keydown", (e) => {
    if (!isOpen || e.key !== "Escape" || e.defaultPrevented || ctx.ui.isBlocking?.() || foreignModal()) return;
    if (session.open) {
      e.preventDefault();
      close();
    }
  });

  ctx.on("saved", refreshSoon);
  ctx.on("saved-elsewhere", refreshSoon);
  ctx.on("presets", () => renderPresets());

  // ---- open and close

  const appEl = document.getElementById("app");

  function paintClose() {
    closeBtn.hidden = !session.open;
  }

  // focus: "presets" (New design) or "recent" (Go to home) puts the keyboard
  // on the first card of that row; for "recent" once the list is drawn.
  function applyFocus() {
    if (!isOpen || !pendingFocus) return;
    const want = pendingFocus;
    pendingFocus = null;
    const firstNew = blankBtn();
    const target = want === "recent" ? recentGrid.querySelector(".recent-card:not([hidden]) .recent-open") || firstNew : firstNew;
    target?.focus({ preventScroll: true });
  }

  function open({ focus } = {}) {
    paintClose();
    if (!isOpen) {
      isOpen = true;
      clearTimeout(closeTimer);
      el.hidden = false;
      el.classList.remove("closing");
      el.classList.add("opening");
      setTimeout(() => el.classList.remove("opening"), 220);
      if (ctx.ui.setInert) ctx.ui.setInert(appEl, "home", true);
      else if (appEl) appEl.inert = true;
      ctx.ui.hideTip?.();
      ctx.ui.clearToasts?.();
      ctx.emit("home", { open: true });
    }
    pendingFocus = focus === "presets" || focus === "recent" ? focus : null;
    // Home always opens at the top, where the recent designs are.
    main.scrollTop = 0;
    renderPresets();
    refresh();
    // Is background removal here yet? A light look (Cache Storage and
    // web/vendor/, no engine); the answer comes back as a bg-model event.
    paintBgCard();
    paintBgTool();
    ctx.bg?.refreshStatus?.(ctx.bg.defaultProvider)?.catch?.(() => {});
    // Fresh thumbnails for the design that was just open.
    Promise.resolve(session.autosave?.flush?.({ thumb: true }))
      .catch(() => {})
      .then(() => isOpen && refresh());
    setTimeout(() => {
      if (!isOpen) return;
      if (pendingFocus === "presets") applyFocus();
      else if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
      main.scrollTop = 0;
    }, 30);
  }

  let closeTimer = 0;
  function close() {
    if (!isOpen || !session.open) return false;
    isOpen = false;
    el.classList.add("closing");
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!isOpen) {
        el.hidden = true;
        el.classList.remove("closing");
      }
    }, 200);
    if (ctx.ui.setInert) ctx.ui.setInert(appEl, "home", false);
    else if (appEl) appEl.inert = false;
    if (el.contains(document.activeElement)) document.activeElement.blur();
    ctx.ui.hideTip?.();
    ctx.emit("home", { open: false });
    return true;
  }

  el.hidden = true;
  renderPresets();

  return {
    open,
    close,
    refresh,
    isOpen: () => isOpen,
  };
}
