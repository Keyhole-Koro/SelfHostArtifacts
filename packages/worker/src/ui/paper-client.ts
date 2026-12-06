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
}`;

export const PAPER_JS = String.raw`(() => {
  ${PAPER_CORE}
  const paper = document.getElementById("paper");
  const area = document.getElementById("frame-area");
  const frame = document.getElementById("frame");
  if (!paper || !area || !frame) return;
  let sheet = document.getElementById("paper-frame");
  const bar = document.getElementById("paper-bar");
  const title = document.getElementById("paper-title");
  const download = document.getElementById("paper-download");
  const split = document.getElementById("paper-split");
  const drop = document.getElementById("paper-drop");
  const grip = document.getElementById("paper-resize");
  const toLeft = document.getElementById("paper-left");
  const toRight = document.getElementById("paper-right");
  const base = paper.dataset.base; // "/c/<token>/": the page's own files
  const KEY = "artifact.paper";
  const narrow = window.matchMedia("(max-width: 720px)");

  let mode = "closed"; // or "float", "left", "right"
  let box = null; // the floating paper, in the area's pixels
  let share = 0.45; // of the area's width, when docked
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

  // A frame sent to a new address adds a step to the browser's history, and Back would then go back
  // inside the paper instead of leaving the page. So each PDF, and closing, gets a fresh frame.
  function fresh(src) {
    const next = sheet.cloneNode(false);
    next.removeAttribute("src");
    delete next.dataset.file;
    if (src) next.src = src;
    sheet.replaceWith(next);
    sheet = next;
  }

  function open(file) {
    const name = file.slice(file.lastIndexOf("/") + 1);
    title.textContent = name;
    title.title = file;
    paper.setAttribute("aria-label", name);
    download.href = base + file.split("/").map(encodeURIComponent).join("/");
    download.setAttribute("download", name);
    // The same PDF again keeps its place; another one loads in a fresh frame.
    if (sheet.dataset.file !== file) {
      fresh(base + "!artifact/pdf.html#file=" + encodeURIComponent(file));
      sheet.dataset.file = file;
    }
    if (mode === "closed") { box = null; setMode("float"); }
  }
  function close() {
    setMode("closed");
    fresh("");
  }

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (e.source === frame.contentWindow && d.type === "artifact:paper") {
      const file = pdfFileOf(d.file);
      if (file) open(file);
    }
    if (e.source === sheet.contentWindow && d.type === "artifact:paper-key" && d.key === "Escape") close();
  });
  document.getElementById("paper-close").addEventListener("click", close);
  toLeft.addEventListener("click", () => setMode(mode === "left" ? "float" : "left"));
  toRight.addEventListener("click", () => setMode(mode === "right" ? "float" : "right"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mode !== "closed" && paper.contains(document.activeElement)) close();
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
          const fresh = floatBox(a.width, a.height);
          box = keepInside({ left: x0 - a.r.left - fresh.width * along, top: y0 - a.r.top - 16, width: fresh.width, height: fresh.height }, a.width, a.height);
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
})();
`;
