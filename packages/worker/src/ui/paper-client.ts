import { PDF_FILE_CORE } from "../pdf.ts";

/**
 * The paper: a second frame in the viewer, beside the page, for a PDF the page links to (NAV_JS in
 * routes/content.ts sends the link here; pdf.ts is the screen inside). It opens floating over the
 * page. Dragged by its bar to the left or right edge, it docks there and the page makes room; the
 * line between them sets the widths, which the browser remembers. Dragged off again, it floats.
 * On a narrow screen it covers the screen and does not move.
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
  if (value === null || value === undefined || value === "") return 0.45;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(0.8, Math.max(0.2, n)) : 0.45;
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
function pdfPage(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 0;
}`;

export const PAPER_JS = String.raw`(() => {
  ${PAPER_CORE}
  const paper = document.getElementById("paper");
  const area = document.getElementById("frame-area");
  const frame = document.getElementById("frame");
  if (!paper || !area || !frame) return;
  let sheet = document.getElementById("paper-frame");
  const $ = (id) => document.getElementById(id);
  const bar = $("paper-bar"), title = $("paper-title"), download = $("paper-download");
  const split = $("paper-split"), drop = $("paper-drop"), grip = $("paper-resize");
  const toLeft = $("paper-left"), toRight = $("paper-right");
  const main = area.closest(".main");
  // The page in the main frame: its files are under the frame's token.
  const mainPage = { base: paper.dataset.base, id: paper.dataset.id, version: Number(paper.dataset.version) || 0 };
  const KEY = "artifact.paper";
  const narrow = window.matchMedia("(max-width: 720px)");

  let mode = "closed"; // or "float", "left", "right"
  let box = null; // the floating paper, in the area's pixels
  let share = 0.45; // of the area's width, when docked
  try { share = clampShare(JSON.parse(localStorage.getItem(KEY) || "{}").share); } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ share })); } catch {} };
  const areaSize = () => { const r = area.getBoundingClientRect(); return { r, width: r.width, height: r.height }; };

  // The "Comment on the selection" button sits at the top right of the viewer's main part: it moves
  // left of the paper when the paper is there (--paper-cover, see PAPER_STYLES).
  function clearSelection() {
    if (!main) return;
    let cover = 0;
    if (mode !== "closed" && !narrow.matches) {
      const m = main.getBoundingClientRect(), p = paper.getBoundingClientRect();
      if (p.width && p.top < m.top + 64 && p.right > m.right - 360) cover = Math.max(0, Math.round(m.right - p.left));
    }
    main.style.setProperty("--paper-cover", cover + "px");
  }
  const place = () => {
    if (!box) return;
    paper.style.left = box.left + "px";
    paper.style.top = box.top + "px";
    paper.style.width = box.width + "px";
    paper.style.height = box.height + "px";
    clearSelection();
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
    if (mode !== "float") paper.style.left = paper.style.top = paper.style.width = paper.style.height = "";
    // On a narrow screen the paper covers the screen whatever its box: the box waits for a wide one.
    else if (!narrow.matches) {
      const a = areaSize();
      box = box ? keepInside(box, a.width, a.height) : floatBox(a.width, a.height);
      place();
    }
    clearSelection();
  }
  const setMode = (next) => { mode = next; layout(); };

  // A frame sent to a new address adds a step to the browser's history, and Back would then go back
  // inside the paper instead of leaving the page. So each PDF, and closing, gets a fresh frame.
  function fresh(src, key) {
    const next = sheet.cloneNode(false);
    next.removeAttribute("src");
    delete next.dataset.key;
    if (src) { next.src = src; next.dataset.key = key; }
    sheet.replaceWith(next);
    sheet = next;
  }

  function open(file, page) {
    const name = file.slice(file.lastIndexOf("/") + 1);
    title.textContent = name;
    title.title = file;
    paper.setAttribute("aria-label", name);
    // Made when it is followed (GET /a/:id/file), so the button is not a URL that works for anyone.
    download.href = "/a/" + mainPage.id + "/file?v=" + mainPage.version + "&path=" + encodeURIComponent(file);
    download.setAttribute("download", name);
    // The same PDF again keeps its place; another one loads in a fresh frame.
    const key = "pdf:" + file + "#" + page;
    if (sheet.dataset.key !== key) fresh(mainPage.base + "!artifact/pdf.html#file=" + encodeURIComponent(file) + (page ? "&page=" + page : ""), key);
    if (mode === "closed") setMode("float");
  }
  function close() {
    box = null; // it opens at its usual place next time
    setMode("closed");
    fresh("");
  }

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (e.source === frame.contentWindow && d.type === "artifact:paper") {
      const file = pdfFileOf(d.file);
      if (file) open(file, pdfPage(d.page));
    }
    if (e.source === sheet.contentWindow && d.type === "artifact:paper-key" && d.key === "Escape") close();
  });
  $("paper-close").addEventListener("click", close);
  toLeft.addEventListener("click", () => setMode(mode === "left" ? "float" : "left"));
  toRight.addEventListener("click", () => setMode(mode === "right" ? "float" : "right"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mode !== "closed" && paper.contains(document.activeElement)) close();
  });
  narrow.addEventListener("change", () => { if (mode !== "closed") layout(); });
  // The area changes size with the window, and when the side list or the comments open or close.
  new ResizeObserver(() => { if (mode !== "closed") layout(); }).observe(area);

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
      if (mode === "closed") return;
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
      }
      box = keepInside({ left: start.left + ev.clientX - x0, top: start.top + ev.clientY - y0, width: box.width, height: box.height }, a.width, a.height);
      place();
      side = dockSide(ev.clientX - a.r.left, a.width);
      drop.hidden = !side;
      drop.dataset.side = side;
    }, (cancelled) => {
      drop.hidden = true;
      // Closed meanwhile (Escape): letting go does not bring it back.
      if (start && side && !cancelled && mode !== "closed") setMode(side);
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
    if (e.button !== 0 || mode !== "float" || !box) return;
    const a = areaSize();
    const x0 = e.clientX, y0 = e.clientY, w0 = box.width, h0 = box.height;
    drag(e, (ev) => {
      box = keepInside({ left: box.left, top: box.top, width: Math.max(260, w0 + ev.clientX - x0), height: Math.max(180, h0 + ev.clientY - y0) }, a.width, a.height);
      place();
    }, () => {});
  });
})();
`;
