import { PDF_FILE_CORE } from "../render/pdf.ts";

/**
 * Papers in papers, after paper-in-paper (https://github.com/Keyhole-Koro/paper-in-paper).
 *
 * The page in the viewer is the root paper, and the frame's area is its room. A link clicked or
 * carried out of any paper opens a child paper: inside the paper it came from (a click), or in the
 * room it is let go in (a carry). A paper's bar drags it to another room or another place in its
 * room; its float button lifts it over everything, with what is open inside it, and puts it back.
 * On a narrow screen papers stack, one per screen.
 *
 * Every paper is a child of the frame's area, placed with left, top, width and height: an iframe
 * that moves in the document reloads, so nothing moves in the document once it is there. Where
 * each paper goes is up to a layout engine, one per canvas (the frame's area, and each floating
 * paper). The reader picks the engine in the "…" menu, and this browser remembers it:
 *
 * - simple (here, simpleLayout): a paper's own content and its open children share its room,
 *   side by side or stacked, whichever keeps them closer to square, and the line between two of
 *   them moves. Nothing changes size unless the reader changes it.
 * - pip: paper-in-paper's own layout (scripts/paper-pip/engine.mjs, served at /assets/paper-pip.js
 *   and loaded only when picked). Papers the reader uses get more room; a cramped room folds its
 *   least used paper into a tab on the left edge, and folded papers close later.
 *
 * An engine is told what opens, closes, moves and is touched, and answers where everything goes:
 * boxes (id → {x, y, w, h, bar, content}), the lines between papers that move (dividers), the tabs
 * of folded papers (labels), and the papers it closed (gone).
 */

/** The parts with no DOM, for the tests. */
export const PAPER_CORE = String.raw`${PDF_FILE_CORE}
const BAR = 34, GAP = 6, MIN_W = 160, MIN_H = 110;
function pdfPage(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 0;
}
function pageOfPath(path) {
  const m = typeof path === "string" && path.length <= 2000 ? /^\/a\/([0-9a-z]{16})(?:\/v\/([1-9][0-9]{0,8}))?\/?(#[^\s<>"]*)?$/.exec(path) : null;
  return m ? { page: m[1], version: m[2] ? Number(m[2]) : 0, hash: m[3] || "" } : null;
}
function itemFrom(value, base) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.pdf === "string") {
    const pdf = pdfFileOf(value.pdf);
    return pdf && base ? { pdf, base, page: pdfPage(value.page) } : null;
  }
  if (typeof value.page !== "string" || !/^[0-9a-z]{16}$/.test(value.page)) return null;
  const version = Number.isInteger(value.version) && value.version > 0 ? value.version : 0;
  const hash = typeof value.hash === "string" && value.hash.length <= 2000 && /^(#[^\s<>"]*)?$/.test(value.hash) ? value.hash : "";
  return { page: value.page, version, hash };
}
/**
 * The papers saved for a page, read back: { cw, kids }, each kid { page, version, hash } or
 * { pdf, owner, page } (owner: the id of the page the PDF belongs to), with before, w, cw, float
 * (a box, or null) and its own kids. Anything malformed is left out; null when nothing is usable.
 */
function savedPapers(value) {
  if (!value || typeof value !== "object" || value.v !== 1) return null;
  const num = (x, lo, hi, d) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  let count = 0;
  const node = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 8 || count >= 30) return null;
    let item;
    if (typeof v.pdf === "string") {
      const pdf = pdfFileOf(v.pdf);
      const owner = typeof v.owner === "string" && /^[0-9a-z]{16}$/.test(v.owner) ? v.owner : null;
      if (!pdf || !owner) return null;
      item = { pdf, owner, page: pdfPage(v.page) };
    } else {
      item = itemFrom(v, "");
      if (!item) return null;
    }
    count++;
    const f = v.float;
    const float = f && typeof f === "object" && [f.x, f.y, f.w, f.h].every((n) => typeof n === "number" && Number.isFinite(n))
      ? { x: Math.round(f.x), y: Math.round(f.y), w: Math.round(f.w), h: Math.round(f.h) } : null;
    return { ...item, before: v.before === true, w: num(v.w, 0.05, 50, 1), cw: num(v.cw, 0.05, 50, 1.2), float, kids: kids(v.kids, depth + 1) };
  };
  const kids = (list, depth) => (Array.isArray(list) ? list.map((k) => node(k, depth)).filter(Boolean) : []);
  const out = { cw: num(value.cw, 0.05, 50, 1.2), kids: kids(value.kids, 1) };
  return out.kids.length ? out : null;
}
function layoutChoice(value) {
  return value === "pip" ? "pip" : "simple";
}
function roomDirection(width, height) {
  return width >= height * 0.9 ? "row" : "column";
}
function insertIndex(centers, at) {
  let i = 0;
  while (i < centers.length && at > centers[i]) i++;
  return i;
}
/** Lengths along one side: by weight, each at least "min" while there is room for that. */
function shares(total, weights, min) {
  const n = weights.length;
  const weightOf = (i) => (weights[i] > 0 ? weights[i] : 1);
  const fixed = new Set();
  let sizes = [];
  for (let round = 0; round <= n; round++) {
    const rest = total - fixed.size * min;
    let free = 0;
    for (let i = 0; i < n; i++) if (!fixed.has(i)) free += weightOf(i);
    sizes = weights.map((_, i) => (fixed.has(i) ? min : (rest * weightOf(i)) / (free || 1)));
    if (min * n > total) break;
    const under = sizes.map((s, i) => (!fixed.has(i) && s < min ? i : -1)).filter((i) => i >= 0);
    if (!under.length) break;
    for (const i of under) fixed.add(i);
  }
  if (min * n > total) sizes = weights.map((_, i) => (total * weightOf(i)) / weights.reduce((a, __, j) => a + weightOf(j), 0));
  return sizes;
}
/**
 * The simple layout of a canvas. tree: id → { children, weight, contentWeight, before }. A child
 * with "before" goes before its paper's own content (left of it, or above it), the others after it,
 * each in the order of "children". The root has a bar only when rootBar (a floating paper does; the
 * page's own frame does not).
 */
function simpleLayout(tree, rootId, width, height, rootBar) {
  const boxes = new Map(), dividers = [];
  const place = (id, x, y, w, h, bar) => {
    const node = tree[id];
    if (!node || boxes.has(id)) return;
    const top = bar ? Math.min(BAR, h) : 0;
    const room = { x: 0, y: top, w, h: Math.max(0, h - top) };
    const box = { x, y, w, h, bar, content: room };
    boxes.set(id, box);
    const all = node.children.filter((k) => tree[k]);
    if (!all.length) return;
    const ahead = all.filter((k) => tree[k].before), behind = all.filter((k) => !tree[k].before);
    // The parts in the room, in order: the children before the content, the content (null), the rest.
    const parts = [...ahead, null, ...behind];
    const row = roomDirection(room.w, room.h) === "row";
    const n = parts.length;
    const sizes = shares(Math.max(0, (row ? room.w : room.h) - GAP * (n - 1)), parts.map((k) => (k === null ? node.contentWeight || 1.2 : tree[k].weight || 1)), row ? MIN_W : MIN_H);
    let at = 0;
    const rects = sizes.map((s) => {
      const start = Math.round(at), end = Math.round(at + s);
      at += s + GAP;
      return row ? { x: room.x + start, y: room.y, w: end - start, h: room.h } : { x: room.x, y: room.y + start, w: room.w, h: end - start };
    });
    box.content = rects[ahead.length];
    for (let i = 0; i + 1 < n; i++) {
      const a = rects[i], b = rects[i + 1];
      dividers.push(row
        ? { parent: id, index: i, axis: "x", x: x + a.x + a.w, y: y + a.y, w: b.x - a.x - a.w, h: a.h }
        : { parent: id, index: i, axis: "y", x: x + a.x, y: y + a.y + a.h, w: a.w, h: b.y - a.y - a.h });
    }
    parts.forEach((k, i) => { if (k !== null) place(k, x + rects[i].x, y + rects[i].y, rects[i].w, rects[i].h, true); });
  };
  place(rootId, 0, 0, Math.max(0, Math.round(width)), Math.max(0, Math.round(height)), rootBar);
  return { boxes, dividers, labels: [], gone: [] };
}
/** Whether a room's children follow its content across (x) or down (y). */
function axisOf(room, content, kids) {
  if (kids.length) return Math.abs(kids[0].x - content.x) >= Math.abs(kids[0].y - content.y) ? "x" : "y";
  return roomDirection(room.w, room.h) === "row" ? "x" : "y";
}
/** A floating paper's box, kept inside the frame's area. */
function clampBox(box, width, height) {
  const w = Math.round(Math.min(Math.max(240, box.w), width)), h = Math.round(Math.min(Math.max(180, box.h), height));
  return { x: Math.round(Math.min(Math.max(box.x, 0), width - w)), y: Math.round(Math.min(Math.max(box.y, 0), height - h)), w, h };
}
/** Where a paper floats when it starts to: a little below and right of where it was. */
function floatBoxNear(rect, width, height) {
  return clampBox({ x: Math.min(rect.x + 24, width - 420), y: Math.max(16, rect.y + 24), w: Math.max(360, Math.min(rect.w, width * 0.45)), h: Math.max(260, Math.min(rect.h, height * 0.7)) }, width, height);
}`;

export const PAPER_JS = String.raw`(() => {
  ${PAPER_CORE}
  const area = document.getElementById("frame-area");
  const frame = document.getElementById("frame");
  const template = document.getElementById("paper-template");
  const ghost = document.getElementById("paper-ghost");
  const zone = document.getElementById("paper-zone");
  const marker = document.getElementById("paper-marker");
  const tip = document.getElementById("paper-tip");
  if (!area || !frame || !template) return;
  const narrow = window.matchMedia("(max-width: 720px)");
  const csrf = area.dataset.csrf || "";
  const HUES = [210, 150, 30, 280, 0, 95, 330, 180];
  // What is open is saved under this key (see "kept for this page" below); declared here, as drawing saves.
  const STORE = "artifact.papers:" + (area.dataset.id || "");
  let restoring = false, persistTimer = 0;
  const saved = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch {} },
  };

  // ---- The papers, by id. "root" is the page in the main frame; it has no section of its own.
  const papers = new Map();
  const root = { id: "root", parent: null, children: [], kind: "page", key: "root", title: area.dataset.title || "", el: null, frame, note: null, hue: 30, weight: 1, contentWeight: 1.2, floating: false, box: null, z: 0,
    owner: { base: area.dataset.base, id: area.dataset.id, version: Number(area.dataset.version) || 0 }, lease: null };
  papers.set("root", root);
  let seq = 0, hueAt = 0, zTop = 0, focused = null;

  const ancestors = function* (p) { for (let q = p; q; q = q.parent ? papers.get(q.parent) : null) yield q; };
  const isInside = (p, ancestor) => { for (const q of ancestors(p)) if (q === ancestor) return true; return false; };
  const fromWindow = (win) => { for (const p of papers.values()) if (p.frame.contentWindow === win) return p; return null; };

  // ---- Canvases: the frame's area ("root") and one per floating paper, each with its engine.
  let kind = layoutChoice(saved.get("artifact.paperLayout"));
  const canvases = new Map();
  const floatOrder = [];
  const canvasRootOf = (p) => { for (const q of ancestors(p)) if (q.floating || q === root) return q; return root; };
  const canvasOf = (p) => canvases.get(canvasRootOf(p).id);
  /** The next sibling in the same canvas, for an engine that keeps its own order. */
  function beforeOf(p) {
    const parent = papers.get(p.parent);
    const list = parent ? parent.children : [];
    for (let j = list.indexOf(p.id) + 1; j < list.length; j++) if (!papers.get(list[j]).floating) return list[j];
    return null;
  }
  function addTo(canvas, p) {
    const isRoot = p.id === canvas.root;
    canvas.engine.add(p.id, isRoot ? null : p.parent, isRoot ? null : beforeOf(p), p.title);
    for (const id of p.children) if (!papers.get(id).floating) addTo(canvas, papers.get(id));
  }
  function simpleEngine() {
    return {
      kind: "simple",
      add() {}, remove() {}, move() {}, focus() {}, reveal() {}, title() {},
      layout(width, height, rootBar, rootId) {
        const tree = {};
        const walk = (p) => {
          const kids = p.children.map((id) => papers.get(id)).filter((c) => !c.floating);
          tree[p.id] = { children: kids.map((c) => c.id), weight: p.weight, contentWeight: p.contentWeight, before: p.before };
          kids.forEach(walk);
        };
        walk(papers.get(rootId));
        return simpleLayout(tree, rootId, width, height, rootBar);
      },
    };
  }
  const makeEngine = () => (kind === "pip" && window.PaperPip ? window.PaperPip.createEngine({ bar: BAR }) : simpleEngine());
  function makeCanvas(p) {
    const canvas = { root: p.id, engine: makeEngine() };
    canvases.set(p.id, canvas);
    addTo(canvas, p);
    return canvas;
  }
  function dropCanvas(p) {
    canvases.delete(p.id);
    const i = floatOrder.indexOf(p.id);
    if (i >= 0) floatOrder.splice(i, 1);
  }
  makeCanvas(root);

  // ---- Which engine: the "…" menu's choice, remembered in this browser. paper-in-paper loads when picked.
  let loading = null;
  function loadPip() {
    if (window.PaperPip) return Promise.resolve(true);
    if (!loading) {
      loading = new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = "/assets/paper-pip.js";
        s.onload = () => resolve(!!window.PaperPip);
        s.onerror = () => { loading = null; resolve(false); };
        document.head.append(s);
      });
    }
    return loading;
  }
  const choices = [...document.querySelectorAll('input[name="paper-layout"]')];
  let asked = 0;
  async function useLayout(next) {
    next = layoutChoice(next);
    const mine = ++asked;
    if (next === "pip" && !(await loadPip())) next = "simple";
    // Picked again while paper-in-paper was loading: the last choice wins.
    if (mine !== asked) return;
    kind = next;
    for (const c of choices) c.checked = c.value === kind;
    for (const id of [...canvases.keys()]) makeCanvas(papers.get(id));
    area.dataset.layout = kind;
    render();
  }
  for (const c of choices) {
    c.checked = c.value === kind;
    c.addEventListener("change", () => {
      if (!c.checked) return;
      saved.set("artifact.paperLayout", c.value);
      void useLayout(c.value);
    });
  }
  area.dataset.layout = "simple";
  if (kind === "pip") void useLayout("pip");

  // ---- Drawing: every canvas's layout, onto the papers' sections, the lines and the tabs.
  const placed = [];
  const dividerEls = new Map(), labelEls = new Map(), cornerEls = new Map();
  let pending = 0;
  const requestRender = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; render(); }); };
  const setBox = (el, r) => { el.style.left = r.x + "px"; el.style.top = r.y + "px"; el.style.width = r.w + "px"; el.style.height = r.h + "px"; };
  const depthIn = (p, rootId) => { let d = 0; for (const q of ancestors(p)) { if (q.id === rootId) break; d++; } return d; };
  // The lines, tabs and corners are kept by what they stand for, so one being dragged stays the same element.
  let shown = new Set();
  function keyed(map, make) {
    return (key) => {
      let el = map.get(key);
      if (!el) { el = make(); map.set(key, el); area.append(el); }
      el.hidden = false;
      shown.add(el);
      return el;
    };
  }
  const dividerFor = keyed(dividerEls, () => { const d = document.createElement("div"); d.className = "pp-divider"; d.setAttribute("role", "separator"); return d; });
  const labelFor = keyed(labelEls, () => { const b = document.createElement("button"); b.type = "button"; b.className = "pp-label"; return b; });
  const cornerFor = keyed(cornerEls, () => { const c = document.createElement("div"); c.className = "pp-corner"; c.setAttribute("aria-hidden", "true"); return c; });
  const hideUnshown = () => { for (const map of [dividerEls, labelEls, cornerEls]) for (const el of map.values()) if (!shown.has(el)) el.hidden = true; };

  function render() {
    for (let round = 0; round < 4 && renderOnce(); round++);
    persistSoon();
    requestAnimationFrame(() => { for (const p of papers.values()) if (p.el) p.el.classList.remove("pp-new"); });
  }
  /** Lays everything out once; true when an engine closed papers, so it must run again. */
  function renderOnce() {
    placed.length = 0;
    shown = new Set();
    const aw = area.clientWidth, ah = area.clientHeight;
    if (narrow.matches) { renderNarrow(); return false; }
    const canvasList = [{ canvas: canvases.get("root"), x: 0, y: 0, w: aw, h: ah, bar: false, base: 10 }];
    floatOrder.forEach((id, k) => {
      const p = papers.get(id);
      p.box = clampBox(p.box, aw, ah);
      canvasList.push({ canvas: canvases.get(id), x: p.box.x, y: p.box.y, w: p.box.w, h: p.box.h, bar: true, base: 1000 + k * 100 });
    });
    const seen = new Set(), gone = [];
    let pageRight = aw;
    for (const L of canvasList) {
      if (!L.canvas) continue;
      const result = L.canvas.engine.layout(L.w, L.h, L.bar, L.canvas.root);
      gone.push(...result.gone);
      for (const [id, b] of result.boxes) {
        const p = papers.get(id);
        if (!p) continue;
        const depth = depthIn(p, L.canvas.root);
        const rect = { x: L.x + b.x, y: L.y + b.y, w: b.w, h: b.h };
        const content = b.content ? { x: rect.x + b.content.x, y: rect.y + b.content.y, w: b.content.w, h: b.content.h } : null;
        const top = b.bar ? BAR : 0;
        const room = { x: rect.x, y: Math.max(L.y, rect.y + top), w: rect.w, h: Math.max(0, Math.min(rect.y + rect.h, L.y + L.h) - Math.max(L.y, rect.y + top)) };
        placed.push({ p, canvas: L.canvas, z: L.base + depth * 2, rect, room, content });
        seen.add(id);
        if (p === root) {
          if (content) setBox(frame, content);
          frame.style.visibility = content ? "" : "hidden";
          if (content) pageRight = content.x + content.w;
          continue;
        }
        const el = p.el;
        el.classList.remove("pp-away");
        el.classList.toggle("pp-nobar", !b.bar);
        el.classList.toggle("floating", p.floating);
        setBox(el, rect);
        el.style.zIndex = String(L.base + depth * 2);
        if (b.content) {
          setBox(p.frame, b.content);
          setBox(p.note, b.content);
          p.frame.style.visibility = "";
        } else {
          p.frame.style.visibility = "hidden";
        }
        p.parentLabel.textContent = papers.get(p.parent).title;
      }
      for (const d of result.dividers) {
        const el = dividerFor(d.parent + ":" + d.index);
        setBox(el, { x: L.x + d.x, y: L.y + d.y, w: d.w, h: d.h });
        el.style.zIndex = String(L.base + depthIn(papers.get(d.parent), L.canvas.root) * 2 + 1);
        el.dataset.parent = d.parent;
        el.dataset.index = String(d.index);
        el.dataset.axis = d.axis;
        el.setAttribute("aria-orientation", d.axis === "x" ? "vertical" : "horizontal");
      }
      for (const l of result.labels) {
        const p = papers.get(l.id);
        if (!p) continue;
        const el = labelFor(p.id);
        setBox(el, { x: L.x, y: L.y + l.y, w: 22, h: l.h });
        el.style.zIndex = String(L.base + 90);
        el.style.setProperty("--hue", String(p.hue));
        el.textContent = p.title;
        el.title = p.title;
        el.dataset.paper = p.id;
      }
    }
    // A floating paper's corner, which sizes it, is above everything open inside it.
    for (const L of canvasList.slice(1)) {
      const el = cornerFor(L.canvas.root);
      setBox(el, { x: L.x + L.w - 16, y: L.y + L.h - 16, w: 16, h: 16 });
      el.style.zIndex = String(L.base + 95);
      el.style.setProperty("--hue", String(papers.get(L.canvas.root).hue));
      el.dataset.paper = L.canvas.root;
    }
    hideUnshown();
    for (const p of papers.values()) if (p.el && !seen.has(p.id)) p.el.classList.add("pp-away");
    if (!seen.has("root")) { setBox(frame, { x: 0, y: 0, w: aw, h: ah }); frame.style.visibility = ""; }
    // "Comment on the selection" stays over the page: left of the papers beside it, and of a floating
    // paper at the top that it would cover.
    for (const id of floatOrder) {
      const b = papers.get(id).box;
      if (b.y < 64 && b.x < pageRight && b.x + b.w > pageRight - 280) pageRight = Math.max(0, b.x);
    }
    document.body.style.setProperty("--paper-cover", Math.max(0, aw - pageRight) + "px");
    // An engine that closed papers (paper-in-paper closes folded papers in time) closes them here too,
    // but a floating paper inside one stays: it moves up to that paper's parent.
    const closing = gone.map((id) => papers.get(id)).filter((p) => p && p !== root && !p.floating);
    for (const p of closing) {
      if (!papers.has(p.id)) continue;
      liftFloating(p);
      close(p, true);
    }
    return closing.length > 0;
  }
  function liftFloating(p) {
    const parent = papers.get(p.parent);
    const walk = (q) => {
      for (const id of [...q.children]) {
        const c = papers.get(id);
        if (!c.floating) { walk(c); continue; }
        q.children = q.children.filter((x) => x !== id);
        parent.children.splice(parent.children.indexOf(p.id) + 1, 0, id);
        c.parent = parent.id;
      }
    };
    walk(p);
  }
  /** On a narrow screen every paper covers the screen, the last one touched on top. */
  function renderNarrow() {
    setBox(frame, { x: 0, y: 0, w: area.clientWidth, h: area.clientHeight });
    document.body.style.setProperty("--paper-cover", "0px");
    frame.style.visibility = "";
    [...papers.values()].filter((p) => p !== root).sort((a, b) => a.z - b.z).forEach((p, i) => {
      p.el.classList.remove("pp-away", "floating");
      p.el.style.zIndex = String(100 + i);
      p.parentLabel.textContent = papers.get(p.parent).title;
    });
    hideUnshown();
  }
  new ResizeObserver(() => requestRender()).observe(area);
  narrow.addEventListener("change", () => { render(); tellFrames(); });

  let touchWait = null;
  /** The reader touched p. pressed: by pressing the pointer in the viewer (the layout follows on release). */
  function focus(p, pressed) {
    if (!papers.has(p.id)) return;
    if (focused !== p) {
      if (focused && focused.el) focused.el.classList.remove("focused");
      focused = p;
      if (p.el) p.el.classList.add("focused");
    }
    p.z = ++zTop;
    // A floating paper comes to the top when it, or a paper inside it, is touched.
    for (const q of ancestors(p)) {
      if (!q.floating) continue;
      const i = floatOrder.indexOf(q.id);
      if (i >= 0 && i < floatOrder.length - 1) { floatOrder.splice(i, 1); floatOrder.push(q.id); }
      break;
    }
    const canvas = canvasOf(p);
    if (!canvas) return;
    if (touchWait) touchWait();
    if (pressed && canvas.engine.kind === "pip") {
      // paper-in-paper gives the touched paper more room, which moves papers: not under a pressed pointer.
      const apply = () => {
        clearTimeout(timer);
        document.removeEventListener("pointerup", apply, true);
        document.removeEventListener("pointercancel", apply, true);
        touchWait = null;
        const c = papers.has(p.id) ? canvasOf(p) : null;
        if (c) c.engine.focus(p.id);
        requestRender();
      };
      const timer = setTimeout(apply, 1500);
      document.addEventListener("pointerup", apply, true);
      document.addEventListener("pointercancel", apply, true);
      touchWait = apply;
      requestRender();
      return;
    }
    canvas.engine.focus(p.id);
    requestRender();
  }
  function flash(p) {
    if (p.el) p.el.animate([{ boxShadow: "0 0 0 4px hsl(" + p.hue + " 70% 55%)" }, { boxShadow: "0 0 0 0 transparent" }], { duration: 700 });
  }

  // ---- Opening and closing.
  const keyOf = (item) => (item.pdf ? "pdf:" + item.base + item.pdf + "#" + (item.page || 0) : "page:" + item.page + "/" + item.version + item.hash);
  function setTitle(p, title) {
    p.title = title;
    p.titleLabel.textContent = title;
    p.el.setAttribute("aria-label", title);
    const canvas = canvasOf(p);
    if (canvas) canvas.engine.title(p.id, title);
  }
  function create(parent, item, index, before) {
    const el = template.content.firstElementChild.cloneNode(true);
    const p = {
      id: "p" + ++seq, parent: parent.id, children: [], kind: item.pdf ? "pdf" : "page", key: keyOf(item), item, title: "",
      el, frame: el.querySelector(".pp-frame"), note: el.querySelector(".pp-note"), float: el.querySelector(".pp-float"),
      parentLabel: el.querySelector(".pp-parent"), titleLabel: el.querySelector(".pp-title"),
      hue: HUES[hueAt++ % HUES.length], weight: 1, contentWeight: 1.2, before: !!before, floating: false, box: null, lease: null, owner: null, z: ++zTop,
    };
    el.style.setProperty("--hue", String(p.hue));
    el.dataset.paper = p.id;
    const badge = el.querySelector(".pp-kind");
    badge.textContent = p.kind === "pdf" ? badge.dataset.pdf : badge.dataset.page;
    papers.set(p.id, p);
    area.append(el);
    parent.children.splice(Math.max(0, Math.min(index ?? parent.children.length, parent.children.length)), 0, p.id);
    setTitle(p, item.pdf ? item.pdf.slice(item.pdf.lastIndexOf("/") + 1) : "…");
    canvasOf(p).engine.add(p.id, parent.id, beforeOf(p), p.title);
    wire(p);
    showTip();
    return p;
  }

  async function load(p) {
    const item = p.item;
    const open = p.el.querySelector(".pp-open"), download = p.el.querySelector(".pp-download");
    if (item.pdf) {
      const owner = [...papers.values()].map((q) => q.owner).find((o) => o && o.base === item.base);
      p.owner = owner || null;
      if (owner) {
        download.hidden = false;
        download.href = "/a/" + owner.id + "/file?v=" + owner.version + "&path=" + encodeURIComponent(item.pdf);
        download.setAttribute("download", p.title);
      }
      p.frame.src = item.base + "!artifact/pdf.html#file=" + encodeURIComponent(item.pdf) + (item.page ? "&page=" + item.page : "");
      return;
    }
    p.note.textContent = "Opening…";
    p.note.hidden = false;
    let res = null, body = null;
    try {
      res = await fetch("/a/" + item.page + "/token?lease=1" + (item.version ? "&v=" + item.version : ""), { credentials: "same-origin" });
      body = res.ok ? await res.json() : null;
    } catch {}
    if (!papers.has(p.id)) return;
    if (!body || typeof body.src !== "string" || !/^\/c\/[^/]+\//.test(body.src)) {
      p.note.textContent = res && res.status === 404 ? "This page does not exist, or you cannot see it." : "This page could not be opened. Try again.";
      setTitle(p, "Page");
      requestRender();
      return;
    }
    const token = body.src.split("/")[2];
    p.owner = { base: "/c/" + token + "/", id: item.page, version: Number(body.version) || item.version };
    restoreWaiting();
    p.lease = { url: "/a/" + item.page + "/lease", token, exp: Number(body.exp) || 0 };
    setTitle(p, typeof body.title === "string" && body.title ? body.title : "Page");
    open.hidden = false;
    open.href = "/a/" + item.page + (item.version ? "/v/" + item.version : "") + item.hash;
    p.note.hidden = true;
    p.frame.src = body.src + item.hash;
    requestRender();
  }

  // A page may open papers only when the reader acts in it (see the messages below), and only so many.
  const MAX_PAPERS = 30, MAX_DEPTH = 8;
  const depthOf = (p) => { let d = 0; for (let q = p; q.parent; q = papers.get(q.parent)) d++; return d; };

  /** Opens "item" as a child of "parent" (at "index", before its content when "before"), or shows the one already open there. */
  function openIn(parent, item, index, before) {
    const key = keyOf(item);
    const existing = parent.children.map((id) => papers.get(id)).find((c) => c.key === key);
    if (existing) {
      const canvas = canvasOf(existing);
      if (canvas && !existing.floating) canvas.engine.reveal(existing.id);
      focus(existing);
      render();
      flash(existing);
      return existing;
    }
    if (papers.size - 1 >= MAX_PAPERS || depthOf(parent) >= MAX_DEPTH) {
      flash(parent);
      return null;
    }
    const p = create(parent, item, index, before);
    void load(p);
    focus(p);
    render();
    return p;
  }

  /** Closes a paper and everything inside it. quiet: the caller draws again. */
  function close(p, quiet) {
    if (p === root || !papers.has(p.id)) return;
    if (dragging && dragging.owner && isInside(dragging.owner, p)) dragging.cancel();
    if (p.floating) dropCanvas(p);
    else { const canvas = canvasOf(p); if (canvas) canvas.engine.remove(p.id); }
    const parent = papers.get(p.parent);
    parent.children = parent.children.filter((id) => id !== p.id);
    const discard = (q) => {
      for (const id of q.children) { const c = papers.get(id); if (c.floating) dropCanvas(c); discard(c); }
      if (carry && carry.from === q) endCarry();
      q.el.remove();
      papers.delete(q.id);
      if (focused === q) focused = null;
    };
    discard(p);
    if (!quiet) render();
  }

  // ---- Moving a paper: to another place in its room (before or after the content), or into another room. Nothing reloads.
  function move(p, parent, index, before) {
    if (p === root || isInside(parent, p)) return;
    p.before = !!before;
    const from = papers.get(p.parent);
    const fromCanvas = canvasOf(p);
    const at = from.children.indexOf(p.id);
    from.children.splice(at, 1);
    if (from === parent && index > at) index--;
    parent.children.splice(Math.max(0, Math.min(index, parent.children.length)), 0, p.id);
    p.parent = parent.id;
    if (p.floating) {
      dropCanvas(p);
      p.floating = false;
      setFloat(p, false);
      addTo(canvasOf(p), p);
    } else {
      const toCanvas = canvasOf(p);
      if (toCanvas === fromCanvas) toCanvas.engine.move(p.id, parent.id, beforeOf(p));
      else { fromCanvas.engine.remove(p.id); addTo(toCanvas, p); }
    }
    focus(p);
    render();
  }

  // ---- Floating: the paper, and what is open inside it, become a canvas of their own over the others.
  function setFloat(p, on) {
    p.float.setAttribute("aria-pressed", on ? "true" : "false");
    p.float.title = on ? p.float.dataset.onTitle : p.float.dataset.offTitle;
    p.float.querySelector(".pp-tool-text").textContent = on ? p.float.dataset.on : p.float.dataset.off;
  }
  function float(p) {
    if (p === root || p.floating || narrow.matches) return;
    const aw = area.clientWidth, ah = area.clientHeight;
    const was = placed.find((e) => e.p === p);
    canvasOf(p).engine.remove(p.id);
    p.floating = true;
    p.box = clampBox(p.box || floatBoxNear(was ? was.rect : { x: 40, y: 40, w: 480, h: 360 }, aw, ah), aw, ah);
    floatOrder.push(p.id);
    makeCanvas(p);
    setFloat(p, true);
    focus(p);
    render();
  }
  function unfloat(p) {
    if (!p.floating) return;
    dropCanvas(p);
    p.floating = false;
    setFloat(p, false);
    addTo(canvasOf(p), p);
    focus(p);
    render();
  }

  // ---- Where a drop goes: the topmost room under the pointer (not inside the dragged paper), and the place in it.
  // In the simple layout a paper may go before the room's own content as well as after it.
  function targetAt(clientX, clientY, dragged) {
    const a = area.getBoundingClientRect();
    const x = clientX - a.left, y = clientY - a.top;
    let best = null;
    for (const e of placed) {
      if (dragged && isInside(e.p, dragged)) continue;
      const r = e.room;
      if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue;
      if (!best || e.z > best.z) best = e;
    }
    if (!best) return null;
    const P = best.p;
    const kids = placed.filter((e) => e.p.parent === P.id && e.canvas === best.canvas && e.p !== dragged).sort((m, n) => P.children.indexOf(m.p.id) - P.children.indexOf(n.p.id));
    const sides = best.canvas.engine.kind === "simple" && best.content;
    const ahead = sides ? kids.filter((k) => k.p.before) : [];
    const behind = sides ? kids.filter((k) => !k.p.before) : kids;
    // The parts in the room in the order they are shown; the content is one of them only when a paper may go before it.
    const parts = sides ? [...ahead, { content: true, rect: best.content }, ...behind] : behind;
    const axis = axisOf(best.room, best.content || best.room, kids.map((k) => k.rect));
    const i = insertIndex(parts.map((k) => (axis === "x" ? k.rect.x + k.rect.w / 2 : k.rect.y + k.rect.h / 2)), axis === "x" ? x : y);
    const before = !!sides && i <= ahead.length;
    // The children in the order of P.children (the ones before the content come first), and where the drop goes among them.
    const order = [...ahead, ...behind];
    const at = sides && i > ahead.length ? i - 1 : i;
    const index = at < order.length ? P.children.indexOf(order[at].p.id) : P.children.length;
    const r = best.room;
    let line;
    if (i < parts.length) {
      const k = parts[i].rect;
      line = axis === "y" ? { x: k.x + 8, y: Math.max(r.y + 2, k.y - 3), w: k.w - 16, h: 4 } : { x: Math.max(r.x + 2, k.x - 3), y: k.y + 8, w: 4, h: k.h - 16 };
    } else {
      line = axis === "y" ? { x: r.x + 8, y: r.y + r.h - 6, w: r.w - 16, h: 4 } : { x: r.x + r.w - 6, y: r.y + 8, w: 4, h: r.h - 16 };
    }
    return { paper: P, index, before, line, room: r };
  }
  function showTarget(t, words) {
    zone.hidden = marker.hidden = !t;
    if (!t) return;
    const a = area.getBoundingClientRect();
    setBox(zone, { x: a.left + t.room.x, y: a.top + t.room.y, w: t.room.w, h: t.room.h });
    setBox(marker, { x: a.left + t.line.x, y: a.top + t.line.y, w: Math.max(4, t.line.w), h: Math.max(4, t.line.h) });
    // The words sit on the line, but inside the room (a line at its edge would cut them off).
    const text = marker.firstElementChild;
    text.textContent = words;
    const tw = text.offsetWidth, th = text.offsetHeight, r = t.room;
    const inside = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
    const cx = inside(t.line.x + t.line.w / 2, r.x + tw / 2 + 4, r.x + r.w - tw / 2 - 4);
    const cy = inside(t.line.y + t.line.h / 2, r.y + th / 2 + 4, r.y + r.h - th / 2 - 4);
    text.style.left = cx - t.line.x + "px";
    text.style.top = cy - t.line.y + "px";
  }
  function showGhost(text, x, y) {
    ghost.textContent = text;
    ghost.hidden = false;
    ghost.style.left = x + 14 + "px";
    ghost.style.top = y + 14 + "px";
  }

  // ---- Dragging with the pointer in the viewer's own document (bars, lines, corners).
  let dragging = null;
  /** A drag from el; owner: the paper it belongs to (closing that paper cancels it). */
  function drag(e, el, owner, onMove, onEnd) {
    e.preventDefault();
    if (dragging) dragging.cancel();
    try { el.setPointerCapture(e.pointerId); } catch {}
    area.classList.add("pp-still");
    let done = false;
    const end = (ev) => {
      if (done) return;
      done = true;
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("lostpointercapture", end);
      area.classList.remove("pp-still");
      if (dragging && dragging.end === end) dragging = null;
      onEnd(ev, ev.type !== "pointerup");
    };
    dragging = { owner, end, cancel: () => end({ type: "pointercancel" }) };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
  }

  function wire(p) {
    const bar = p.el.querySelector(".pp-bar");
    p.el.querySelector(".pp-close").addEventListener("click", () => close(p));
    p.float.addEventListener("click", () => (p.floating ? unfloat(p) : float(p)));
    p.el.addEventListener("pointerdown", () => focus(p, true), true);
    bar.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a")) return;
      // The keys come here, not to a page that had them (Escape closes this paper).
      p.el.focus({ preventScroll: true });
      if (e.button !== 0 || narrow.matches) return;
      const x0 = e.clientX, y0 = e.clientY;
      let moving = false, target = null;
      const box0 = p.floating ? { ...p.box } : null;
      drag(e, bar, p, (ev) => {
        if (!moving && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
        moving = true;
        if (p.floating) {
          // A floating paper moves with the pointer; with Shift, letting go over a room puts it there.
          p.box = clampBox({ x: box0.x + ev.clientX - x0, y: box0.y + ev.clientY - y0, w: box0.w, h: box0.h }, area.clientWidth, area.clientHeight);
          target = ev.shiftKey ? targetAt(ev.clientX, ev.clientY, p) : null;
          showTarget(target, marker.dataset.move);
          render();
          return;
        }
        showGhost(p.title, ev.clientX, ev.clientY);
        target = targetAt(ev.clientX, ev.clientY, p);
        showTarget(target, marker.dataset.move);
      }, (ev, cancelled) => {
        ghost.hidden = true;
        showTarget(null);
        if (!moving || cancelled || !papers.has(p.id) || !target || !papers.has(target.paper.id)) return;
        move(p, target.paper, target.index, target.before);
      });
    });

  }

  // The lines between papers (simple layout), the corners of floating papers, and the tabs of folded
  // papers (paper-in-paper).
  area.addEventListener("pointerdown", (e) => {
    const corner = e.target instanceof Element ? e.target.closest(".pp-corner") : null;
    const fp = corner && papers.get(corner.dataset.paper);
    if (fp && fp.floating && e.button === 0) {
      const x0 = e.clientX, y0 = e.clientY, box0 = { ...fp.box };
      focus(fp, true);
      drag(e, corner, fp, (ev) => {
        fp.box = clampBox({ x: box0.x, y: box0.y, w: box0.w + ev.clientX - x0, h: box0.h + ev.clientY - y0 }, area.clientWidth, area.clientHeight);
        render();
      }, () => {});
      return;
    }
    const d = e.target instanceof Element ? e.target.closest(".pp-divider") : null;
    if (!d || e.button !== 0) return;
    const parent = papers.get(d.dataset.parent);
    const index = Number(d.dataset.index), across = d.dataset.axis === "x";
    const at = parent && placed.find((x) => x.p === parent);
    if (!at) return;
    const kids = parent.children.map((id) => papers.get(id)).filter((c) => !c.floating);
    // The parts in the order the simple layout shows them: the children before the content, the content, the rest.
    const part = (c) => ({ get: () => c.weight, set: (w) => { c.weight = w; }, rect: (placed.find((x) => x.p === c) || {}).rect });
    const items = [
      ...kids.filter((c) => c.before).map(part),
      { get: () => parent.contentWeight, set: (w) => { parent.contentWeight = w; }, rect: at.content },
      ...kids.filter((c) => !c.before).map(part),
    ];
    const one = items[index], two = items[index + 1];
    if (!one || !two || !one.rect || !two.rect) return;
    const start = across ? one.rect.x : one.rect.y;
    const total = across ? one.rect.w + two.rect.w : one.rect.h + two.rect.h;
    const sum = one.get() + two.get();
    const a = area.getBoundingClientRect();
    d.classList.add("on");
    drag(e, d, parent, (ev) => {
      const share = Math.min(0.85, Math.max(0.15, ((across ? ev.clientX - a.left : ev.clientY - a.top) - start) / Math.max(1, total)));
      one.set(sum * share);
      two.set(sum - sum * share);
      render();
    }, () => d.classList.remove("on"));
  });
  area.addEventListener("click", (e) => {
    const l = e.target instanceof Element ? e.target.closest(".pp-label") : null;
    const p = l && papers.get(l.dataset.paper);
    if (!p) return;
    const canvas = canvasOf(p);
    if (canvas) canvas.engine.reveal(p.id);
    focus(p);
    render();
  });

  // ---- Links from the pages: clicked (open inside that paper) or carried (open where let go).
  // from: the paper whose frame sends it, or null for the side list.
  let carry = null;
  function carryAt(from, m) {
    const r = from.frame.getBoundingClientRect();
    const x = Number(m.x), y = Number(m.y);
    return { x: r.left + (Number.isFinite(x) ? x : 0), y: r.top + (Number.isFinite(y) ? y : 0) };
  }
  function endCarry() {
    if (carry) {
      clearTimeout(carry.quiet);
      if (carry.from) carry.from.frame.removeEventListener("load", carry.reloaded);
    }
    carry = null;
    ghost.hidden = true;
    area.classList.remove("pp-still");
    showTarget(null);
  }
  function startCarry(item, label, from) {
    endCarry();
    carry = { item, from, quiet: setTimeout(endCarry, 15000), reloaded: () => endCarry() };
    // A frame that reloads mid-carry will never say it is over.
    if (from) from.frame.addEventListener("load", carry.reloaded);
    ghost.textContent = typeof label === "string" && label.trim() ? label.trim().slice(0, 80) : item.pdf ? item.pdf.slice(item.pdf.lastIndexOf("/") + 1) : "Page";
  }
  /** The carry moved to "at" (viewport px); with drop, it was let go there. */
  function moveCarry(at, from, drop) {
    if (!carry || carry.from !== from) return;
    clearTimeout(carry.quiet);
    carry.quiet = setTimeout(endCarry, 15000);
    const a = area.getBoundingClientRect();
    // The label follows the pointer over the papers' area only, never over the viewer's own bar.
    const over = at.x >= a.left && at.x <= a.right && at.y >= a.top && at.y <= a.bottom;
    ghost.hidden = !over;
    if (over) {
      ghost.style.left = Math.max(a.left, Math.min(at.x + 14, a.right - ghost.offsetWidth - 4)) + "px";
      ghost.style.top = Math.max(a.top, Math.min(at.y + 14, a.bottom - ghost.offsetHeight - 4)) + "px";
    }
    const t = over ? targetAt(at.x, at.y, null) : null;
    showTarget(t, marker.dataset.open);
    if (!drop) return;
    const item = carry.item;
    endCarry();
    if (t) openIn(t.paper, item, t.index, t.before);
  }
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    const from = fromWindow(e.source);
    if (!from) return;
    const base = from.owner ? from.owner.base : "";
    // A page opens papers, and is touched, only when the reader acts in it: the browser's user
    // activation, which a click or a key in the frame gives the viewer too.
    const acting = !navigator.userActivation || navigator.userActivation.isActive;
    if (d.type === "artifact:touch") {
      const now = Date.now();
      if (!acting || now - (from.touched || 0) < 300) return;
      from.touched = now;
      focus(from);
    } else if (d.type === "artifact:paper") {
      const file = pdfFileOf(d.file);
      if (acting && file && base) openIn(from, { pdf: file, base, page: pdfPage(d.page) });
    } else if (d.type === "artifact:navigate") {
      const item = pageOfPath(d.path);
      if (!acting || !item) return;
      const own = from.owner;
      if (own && item.page === own.id && (!item.version || item.version === own.version)) {
        // A link to the page itself only takes it to the heading it names.
        if (item.hash) try { e.source.postMessage({ type: "artifact:hash", hash: item.hash }, "*"); } catch {}
        return;
      }
      openIn(from, item);
    } else if (d.type === "artifact:paper-key" && d.key === "Escape") {
      if (dragging) dragging.cancel();
      else if (carry) endCarry();
      else close(from);
    } else if (d.type === "artifact:carry") {
      if (!acting) return;
      const item = itemFrom(d.item, base);
      const at = carryAt(from, d);
      const r = from.frame.getBoundingClientRect();
      // A carry begins on a link pressed in the frame that sends it, a few pixels away at most.
      if (!item || narrow.matches || at.x < r.left - 24 || at.x > r.right + 24 || at.y < r.top - 24 || at.y > r.bottom + 24) return;
      startCarry(item, d.item.label, from);
    } else if (d.type === "artifact:carry-move" || d.type === "artifact:carry-drop") {
      moveCarry(carryAt(from, d), from, d.type === "artifact:carry-drop");
    } else if (d.type === "artifact:carry-cancel") {
      if (carry && carry.from === from) endCarry();
    } else if (d.type === "artifact:ready") {
      try { e.source.postMessage({ type: "artifact:carry-off", off: narrow.matches }, "*"); } catch {}
    }
  });

  // A page in the side list, dragged out with a mouse or a pen, opens where it is let go.
  const sideList = document.getElementById("side");
  if (sideList) {
    let held = null, carried = false, lastPointer = "";
    const pageLink = (e) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const item = a && sideList.contains(a) ? pageOfPath(a.getAttribute("href") || "") : null;
      return item ? { a, item } : null;
    };
    sideList.addEventListener("dragstart", (e) => { if (lastPointer !== "touch" && !narrow.matches && pageLink(e)) e.preventDefault(); });
    sideList.addEventListener("pointerdown", (e) => {
      held = null;
      carried = false;
      lastPointer = e.pointerType;
      if (e.button !== 0 || e.pointerType === "touch" || narrow.matches || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const hit = pageLink(e);
      if (hit) held = { a: hit.a, item: hit.item, id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    });
    sideList.addEventListener("pointermove", (e) => {
      if (!held || e.pointerId !== held.id) return;
      if (!held.on) {
        if (Math.abs(e.clientX - held.x) + Math.abs(e.clientY - held.y) < 8) return;
        held.on = true;
        try { held.a.setPointerCapture(e.pointerId); } catch {}
        startCarry(held.item, held.a.textContent, null);
        area.classList.add("pp-still");
      }
      moveCarry({ x: e.clientX, y: e.clientY }, null, false);
    });
    const letGo = (e, dropped) => {
      if (!held || e.pointerId !== held.id) return;
      const was = held;
      held = null;
      if (!was.on) return;
      // The click that follows the release is not a click.
      carried = true;
      setTimeout(() => { carried = false; }, 0);
      if (dropped) moveCarry({ x: e.clientX, y: e.clientY }, null, true);
      else if (carry && !carry.from) endCarry();
    };
    sideList.addEventListener("pointerup", (e) => letGo(e, true));
    sideList.addEventListener("pointercancel", (e) => letGo(e, false));
    sideList.addEventListener("click", (e) => {
      if (!carried) return;
      carried = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }
  // A carry from a frame holds the pointer there: a press in the viewer means it is over.
  document.addEventListener("pointerdown", () => { if (carry && carry.from) endCarry(); }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (dragging) { dragging.cancel(); return; }
    if (carry) { endCarry(); return; }
    const t = e.target;
    if (t instanceof Element && t.closest("input, textarea, select, [contenteditable], details[open]")) return;
    if (focused && focused !== root) close(focused);
  });
  const tellFrames = () => { for (const p of papers.values()) { try { p.frame.contentWindow.postMessage({ type: "artifact:carry-off", off: narrow.matches }, "*"); } catch {} } };
  tellFrames();

  // ---- The first time a paper opens: what papers are, once per browser.
  function showTip() {
    if (!tip || saved.get("artifact.paperTip")) return;
    tip.hidden = false;
  }
  if (tip) tip.querySelector(".paper-tip-ok").addEventListener("click", () => { tip.hidden = true; saved.set("artifact.paperTip", "1"); });

  // The content URL of a page in a paper runs out unless its lease is renewed, like the frame's.
  async function renewLeases() {
    for (const p of papers.values()) {
      const l = p.lease;
      if (!l || l.busy || Date.now() / 1000 < l.exp - 120) continue;
      l.busy = true;
      try {
        const res = await fetch(l.url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf": csrf }, body: JSON.stringify({ token: l.token }) });
        if (res.ok) l.exp = Number((await res.json()).exp) || l.exp;
      } catch {}
      l.busy = false;
    }
  }
  setInterval(renewLeases, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void renewLeases(); });
  window.addEventListener("focus", () => void renewLeases());

  // ---- What is open is kept for this page in this browser, so a reload opens the same papers again.
  // A PDF is kept by the page it belongs to, since a page's content URL changes on every visit.
  function snapshot() {
    const kidsOf = (p) => [...p.children.map((id) => nodeOf(papers.get(id))).filter(Boolean), ...(p.waiting || [])];
    const nodeOf = (p) => {
      const it = p.item;
      let item;
      if (it.pdf) {
        const owner = [...papers.values()].find((q) => q.owner && q.owner.base === it.base);
        if (!owner) return null;
        item = { pdf: it.pdf, owner: owner.owner.id, page: it.page || 0 };
      } else {
        item = { page: it.page, version: it.version, hash: it.hash };
      }
      const r = (n) => Math.round(n * 1000) / 1000;
      return { ...item, before: !!p.before, w: r(p.weight), cw: r(p.contentWeight), float: p.floating && p.box ? { ...p.box } : null, kids: kidsOf(p) };
    };
    return { v: 1, cw: Math.round(root.contentWeight * 1000) / 1000, kids: kidsOf(root) };
  }
  function persistSoon() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      if (restoring) return;
      const s = snapshot();
      try {
        if (s.kids.length) localStorage.setItem(STORE, JSON.stringify(s));
        else localStorage.removeItem(STORE);
      } catch {}
    }, 400);
  }
  /** Opens a saved paper, and what was open inside it, as a child of parent. */
  function reopen(parent, node) {
    let item;
    if (node.pdf) {
      const owner = [...papers.values()].find((q) => q.owner && q.owner.id === node.owner && q.owner.base);
      if (!owner) { (parent.waiting = parent.waiting || []).push(node); return; }
      item = { pdf: node.pdf, base: owner.owner.base, page: node.page };
    } else {
      item = { page: node.page, version: node.version, hash: node.hash };
    }
    const p = openIn(parent, item, parent.children.length, node.before);
    if (!p) return;
    p.weight = node.w;
    p.contentWeight = node.cw;
    for (const k of node.kids) reopen(p, k);
    if (node.float && !narrow.matches) { p.box = node.float; float(p); }
  }
  /** PDFs saved under a page that had not loaded yet: open the ones whose page has now. */
  function restoreWaiting() {
    const waiting = [...papers.values()].filter((q) => q.waiting && q.waiting.length);
    if (!waiting.length) return;
    restoring = true;
    for (const q of waiting) { const list = q.waiting; q.waiting = []; for (const n of list) reopen(q, n); }
    restoring = false;
    render();
  }
  function restore() {
    let data = null;
    try { data = savedPapers(JSON.parse(localStorage.getItem(STORE) || "null")); } catch {}
    if (!data) return;
    restoring = true;
    root.contentWeight = data.cw;
    for (const k of data.kids) reopen(root, k);
    restoring = false;
  }
  restore();
  render();
})();
`;
