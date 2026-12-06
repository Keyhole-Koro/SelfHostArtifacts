import { PDF_FILE_CORE } from "../pdf.ts";

/**
 * The paper: a second frame in the viewer, beside the page. It shows one of the page's PDFs (when a
 * link to one is clicked; pdf.ts is the screen inside) or another page (when a link to it, or a page
 * in the side list, is dragged out). It opens floating over the page, or where it was let go: at
 * the left or right edge it docks there and the page makes room; the line between them sets the
 * widths, which the browser remembers. Dragged by its bar, it floats again or docks elsewhere. On a
 * narrow screen it covers the screen and does not move.
 *
 * Links are dragged with the pointer, not the browser's drag and drop: the page's link script
 * (NAV_JS in routes/content.ts) captures the pointer and sends where it is, so the viewer knows it
 * even over the other frame or outside both.
 *
 * Nothing here moves a frame in the document, since a frame that moves reloads: only classes and
 * sizes change (see PAPER_STYLES in ui/paper.tsx).
 */

/** The parts with no DOM, for the tests. */
export const PAPER_CORE = String.raw`${PDF_FILE_CORE}
function dockSide(x, width) {
  const edge = Math.max(48, Math.min(120, width * 0.08));
  return x <= edge ? "left" : x >= width - edge ? "right" : "";
}
function clampShare(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(0.8, Math.max(0.2, n)) : 0.45;
}
function floatBox(areaWidth, areaHeight) {
  const width = Math.min(areaWidth - 32, Math.max(320, Math.round(areaWidth * 0.42)));
  const height = areaHeight - 32;
  return keepInside({ left: areaWidth - width - 16, top: 16, width, height }, areaWidth, areaHeight);
}
function keepInside(box, areaWidth, areaHeight) {
  const width = Math.max(Math.min(160, areaWidth), Math.min(box.width, areaWidth));
  const height = Math.max(Math.min(120, areaHeight), Math.min(box.height, areaHeight));
  const left = Math.min(Math.max(box.left, 0), Math.max(0, areaWidth - width));
  const top = Math.min(Math.max(box.top, 0), Math.max(0, areaHeight - height));
  return { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) };
}
function pageOfPath(path) {
  const m = typeof path === "string" && path.length <= 2000 ? /^\/a\/([0-9a-z]{16})(?:\/v\/([1-9][0-9]{0,8}))?\/?(#[^\s<>"]*)?$/.exec(path) : null;
  return m ? { page: m[1], version: m[2] ? Number(m[2]) : 0, hash: m[3] || "" } : null;
}
function itemFrom(value, base) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.pdf === "string") {
    const pdf = pdfFileOf(value.pdf);
    return pdf && base ? { pdf, base } : null;
  }
  if (typeof value.page !== "string" || !/^[0-9a-z]{16}$/.test(value.page)) return null;
  const version = Number.isInteger(value.version) && value.version > 0 ? value.version : 0;
  const hash = typeof value.hash === "string" && value.hash.length <= 2000 && /^(#[^\s<>"]*)?$/.test(value.hash) ? value.hash : "";
  return { page: value.page, version, hash };
}`;

export const PAPER_JS = String.raw`(() => {
  ${PAPER_CORE}
  const paper = document.getElementById("paper");
  const area = document.getElementById("frame-area");
  const frame = document.getElementById("frame");
  if (!paper || !area || !frame) return;
  let sheet = document.getElementById("paper-frame");
  const $ = (id) => document.getElementById(id);
  const bar = $("paper-bar"), title = $("paper-title"), note = $("paper-note");
  const download = $("paper-download"), openPage = $("paper-open");
  const split = $("paper-split"), drop = $("paper-drop"), grip = $("paper-resize"), ghost = $("paper-ghost");
  const toLeft = $("paper-left"), toRight = $("paper-right");
  const floatZone = drop.querySelector(".zone.float");
  const mainBase = paper.dataset.base; // "/c/<token>/": the page's own files
  const csrf = paper.dataset.csrf || "";
  const KEY = "artifact.paper";
  const narrow = window.matchMedia("(max-width: 720px)");

  let mode = "closed"; // or "float", "left", "right"
  let box = null; // the floating paper, in the area's pixels
  let share = 0.45; // of the area's width, when docked
  let lease = null; // the content URL of a page in the paper: { url, token, exp, base }
  let asked = 0; // the latest page asked for; an older answer is dropped
  try { share = clampShare(JSON.parse(localStorage.getItem(KEY) || "{}").share); } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ share })); } catch {} };
  const areaSize = () => { const r = area.getBoundingClientRect(); return { r, width: r.width, height: r.height }; };
  const place = () => {
    paper.style.left = box.left + "px";
    paper.style.top = box.top + "px";
    paper.style.width = box.width + "px";
    paper.style.height = box.height + "px";
  };

  function layout() {
    area.classList.toggle("paper-float", mode === "float");
    area.classList.toggle("paper-left", mode === "left");
    area.classList.toggle("paper-right", mode === "right");
    paper.hidden = mode === "closed";
    split.hidden = mode !== "left" && mode !== "right";
    toLeft.setAttribute("aria-pressed", String(mode === "left"));
    toRight.setAttribute("aria-pressed", String(mode === "right"));
    area.style.setProperty("--paper-share", (share * 100).toFixed(1) + "%");
    split.setAttribute("aria-valuenow", String(Math.round(share * 100)));
    if (mode === "float") {
      const a = areaSize();
      box = box ? keepInside(box, a.width, a.height) : floatBox(a.width, a.height);
      place();
    } else {
      paper.style.left = paper.style.top = paper.style.width = paper.style.height = "";
    }
  }
  const setMode = (next) => { mode = next; layout(); };
  // Where something just opened goes: the side it was let go on, or as it was (floating if closed).
  const show = (side) => {
    if (side) setMode(side);
    else if (mode === "closed") { box = null; setMode("float"); }
  };

  // A frame sent to a new address adds a step to the browser's history, and Back would then go back
  // inside the paper instead of leaving the page. So each thing shown, and closing, gets a fresh frame.
  function fresh(src, key) {
    const next = sheet.cloneNode(false);
    next.removeAttribute("src");
    delete next.dataset.key;
    if (src) { next.src = src; next.dataset.key = key; }
    sheet.replaceWith(next);
    sheet = next;
  }
  const name = (text, full) => {
    title.textContent = text;
    title.title = full || text;
    paper.setAttribute("aria-label", text);
  };

  function showPdf(base, file, side) {
    // A PDF of the page in the main frame lives on the viewer's own lease; one of the paper's page, on the paper's.
    if (!lease || lease.base !== base) lease = null;
    asked++;
    const fileName = file.slice(file.lastIndexOf("/") + 1);
    name(fileName, file);
    note.hidden = true;
    openPage.hidden = true;
    download.hidden = false;
    download.href = base + file.split("/").map(encodeURIComponent).join("/");
    download.setAttribute("download", fileName);
    const key = "pdf:" + base + file;
    if (sheet.dataset.key !== key) fresh(base + "!artifact/pdf.html#file=" + encodeURIComponent(file), key);
    show(side);
  }

  async function showPage(item, side) {
    const n = ++asked;
    const key = "page:" + item.page + "/" + item.version + item.hash;
    if (sheet.dataset.key === key) return show(side);
    let res = null, body = null;
    try {
      res = await fetch("/a/" + item.page + "/token?lease=1" + (item.version ? "&v=" + item.version : ""), { credentials: "same-origin" });
      body = res.ok ? await res.json() : null;
    } catch {}
    if (n !== asked) return;
    if (!body || typeof body.src !== "string" || !/^\/c\/[^/]+\//.test(body.src)) {
      lease = null;
      fresh("");
      name("Page");
      note.textContent = res && res.status === 404 ? "This page does not exist, or you cannot see it." : "This page could not be opened. Try again.";
      note.hidden = false;
      download.hidden = true;
      openPage.hidden = true;
      return show(side);
    }
    const token = body.src.split("/")[2];
    lease = { url: "/a/" + item.page + "/lease", token, exp: Number(body.exp) || 0, base: "/c/" + token + "/" };
    name(typeof body.title === "string" && body.title ? body.title : "Page");
    note.hidden = true;
    download.hidden = true;
    openPage.hidden = false;
    openPage.href = "/a/" + item.page + (item.version ? "/v/" + item.version : "") + item.hash;
    fresh(body.src + item.hash, key);
    show(side);
  }

  function close() {
    asked++;
    lease = null;
    setMode("closed");
    fresh("");
  }

  // The content URL of a page in the paper runs out ten minutes after it was made unless its lease
  // is renewed, as the frame's is (see refresh() in routes/pages.tsx).
  async function renew() {
    const l = lease;
    if (!l || Date.now() / 1000 < l.exp - 120) return;
    try {
      const res = await fetch(l.url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf": csrf }, body: JSON.stringify({ token: l.token }) });
      if (res.ok) l.exp = Number((await res.json()).exp) || l.exp;
    } catch {}
  }
  setInterval(renew, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) renew(); });
  window.addEventListener("focus", renew);

  // Carrying a link: where it is let go decides where it opens (see NAV_JS and the side list below).
  let carrying = null;
  const sideAt = (at) => {
    const r = area.getBoundingClientRect();
    if (at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) return "";
    return dockSide(at.x - r.left, r.width) || "float";
  };
  function startCarry(item, label, at) {
    carrying = item;
    ghost.textContent = typeof label === "string" && label.trim() ? label.trim().slice(0, 80) : item.pdf ? item.pdf.slice(item.pdf.lastIndexOf("/") + 1) : "Page";
    ghost.hidden = false;
    drop.hidden = false;
    moveCarry(at);
  }
  function moveCarry(at) {
    if (!carrying) return;
    ghost.style.left = at.x + 14 + "px";
    ghost.style.top = at.y + 14 + "px";
    const side = sideAt(at);
    drop.dataset.side = side;
    if (side === "float") {
      const a = areaSize();
      const b = mode === "float" && box ? box : floatBox(a.width, a.height);
      floatZone.style.left = b.left + "px";
      floatZone.style.top = b.top + "px";
      floatZone.style.width = b.width + "px";
      floatZone.style.height = b.height + "px";
    }
  }
  function endCarry() {
    carrying = null;
    ghost.hidden = true;
    drop.hidden = true;
    drop.dataset.side = "";
    area.classList.remove("paper-dragging");
  }
  function dropCarry(at) {
    const item = carrying;
    const side = sideAt(at);
    endCarry();
    if (!item || !side) return;
    if (item.pdf) showPdf(item.base, item.pdf, side);
    else showPage(item, side);
  }

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    const from = e.source === frame.contentWindow ? frame : e.source === sheet.contentWindow ? sheet : null;
    if (!from) return;
    // The files of the page that sent it: the main frame's, or those of the page in the paper.
    const base = from === frame ? mainBase : lease ? lease.base : "";
    const at = (m) => { const r = from.getBoundingClientRect(); return { x: r.left + Number(m.x || 0), y: r.top + Number(m.y || 0) }; };
    if (d.type === "artifact:paper") {
      const file = pdfFileOf(d.file);
      if (file && base) showPdf(base, file);
    } else if (d.type === "artifact:carry") {
      const item = itemFrom(d.item, base);
      if (item && !narrow.matches) startCarry(item, d.item.label, at(d));
    } else if (d.type === "artifact:carry-move") {
      moveCarry(at(d));
    } else if (d.type === "artifact:carry-drop") {
      if (carrying) dropCarry(at(d));
    } else if (d.type === "artifact:carry-cancel") {
      endCarry();
    } else if (from === sheet && d.type === "artifact:navigate") {
      // A link in the page in the paper opens in the paper.
      const item = pageOfPath(d.path);
      if (item) showPage(item);
    } else if (from === sheet && d.type === "artifact:paper-key" && d.key === "Escape") {
      close();
    }
  });
  $("paper-close").addEventListener("click", close);
  toLeft.addEventListener("click", () => setMode(mode === "left" ? "float" : "left"));
  toRight.addEventListener("click", () => setMode(mode === "right" ? "float" : "right"));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (carrying) endCarry();
    else if (mode !== "closed" && paper.contains(document.activeElement)) close();
  });
  window.addEventListener("resize", () => { if (mode === "float") layout(); });

  // While something is dragged, the frames do not take the pointer, so it cannot get lost in them.
  function drag(e, onMove, onEnd) {
    e.preventDefault();
    const target = e.currentTarget;
    try { target.setPointerCapture(e.pointerId); } catch {}
    area.classList.add("paper-dragging");
    const end = (ev) => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
      area.classList.remove("paper-dragging");
      onEnd(ev.type === "pointercancel");
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  }

  // The bar moves the paper. Near the left or right edge the drop shows where it will dock.
  bar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || narrow.matches || mode === "closed" || e.target.closest("button, a")) return;
    const a = areaSize();
    const x0 = e.clientX, y0 = e.clientY;
    let start = null, side = "";
    drag(e, (ev) => {
      if (!start) {
        if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 5) return;
        if (mode !== "float") {
          // Off the edge it floats at its floating size, still under the pointer.
          const p = paper.getBoundingClientRect();
          const along = Math.min(1, Math.max(0, (x0 - p.left) / Math.max(1, p.width)));
          const freshBox = floatBox(a.width, a.height);
          box = keepInside({ left: x0 - a.r.left - freshBox.width * along, top: y0 - a.r.top - 16, width: freshBox.width, height: freshBox.height }, a.width, a.height);
          setMode("float");
        }
        start = { left: box.left, top: box.top };
        drop.hidden = false;
      }
      box = keepInside({ left: start.left + ev.clientX - x0, top: start.top + ev.clientY - y0, width: box.width, height: box.height }, a.width, a.height);
      place();
      side = dockSide(ev.clientX - a.r.left, a.width);
      drop.dataset.side = side;
    }, (cancelled) => {
      drop.hidden = true;
      drop.dataset.side = "";
      if (start && side && !cancelled) setMode(side);
    });
  });

  // The line between the page and the docked paper.
  split.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const a = areaSize();
    drag(e, (ev) => {
      const x = (ev.clientX - a.r.left) / Math.max(1, a.width);
      share = clampShare(mode === "left" ? x : 1 - x);
      layout();
    }, save);
  });
  split.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0;
    if (!step) return;
    e.preventDefault();
    share = clampShare(share + (mode === "left" ? step : -step));
    layout();
    save();
  });

  // The corner of the floating paper sets its size.
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || mode !== "float") return;
    const a = areaSize();
    const x0 = e.clientX, y0 = e.clientY, w0 = box.width, h0 = box.height;
    drag(e, (ev) => {
      box = keepInside({ left: box.left, top: box.top, width: Math.max(260, w0 + ev.clientX - x0), height: Math.max(180, h0 + ev.clientY - y0) }, a.width, a.height);
      place();
    }, () => {});
  });

  // A page in the side list, dragged out with a mouse or a pen, opens in the paper where it is let go.
  const sideList = $("side");
  if (sideList) {
    let held = null, carried = false;
    const pageLink = (e) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const item = a && sideList.contains(a) ? pageOfPath(a.getAttribute("href") || "") : null;
      return item ? { a, item } : null;
    };
    sideList.addEventListener("dragstart", (e) => { if (pageLink(e)) e.preventDefault(); });
    sideList.addEventListener("pointerdown", (e) => {
      held = null;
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
        area.classList.add("paper-dragging");
        startCarry(held.item, held.a.textContent, { x: e.clientX, y: e.clientY });
        return;
      }
      moveCarry({ x: e.clientX, y: e.clientY });
    });
    const letGo = (e, dropped) => {
      if (!held || e.pointerId !== held.id) return;
      const was = held;
      held = null;
      if (!was.on) return;
      // The click that follows the release is not a click.
      carried = true;
      setTimeout(() => { carried = false; }, 0);
      if (dropped) dropCarry({ x: e.clientX, y: e.clientY });
      else endCarry();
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
})();
`;
