/**
 * How large the pages of a PDF are drawn. They are as wide as the paper until the reader zooms, also when the paper gets
 * wider or narrower.
 *
 * Ctrl (Cmd) with the wheel, with plus, minus and 0, and two fingers that spread on a trackpad make a whole site larger.
 * While the pointer or the keys are in the screen of a PDF they are for the PDF, as in every viewer of PDFs.
 */
import { find } from "../../ui/dom.browser.ts";
import type { EventBus, Pages } from "./pdfjs.ts";

/** PDF.js draws the pages no smaller and no larger than this. */
const SMALLEST = 0.1;
const LARGEST = 25;
/** A notch of a wheel is some hundred pixels: so many of them count, which makes the pages a fifth larger. */
const MOST_OF_A_TURN = 20;
/** So long the pages are stretched before they are drawn anew, while the wheel turns. */
const DRAWN_AFTER = 400;

/** Larger, smaller, or as wide as there is room. */
type Zoom = 1 | -1 | 0;
const BY_WRITING: Partial<Record<string, Zoom>> = { "+": 1, "=": 1, "-": -1, "0": 0 };

/**
 * What Ctrl (Cmd) with this key asks for. A browser goes by the key and not by what it writes, and on a Japanese
 * keyboard "+" is on another key than on an American one: so the number of the key counts first, where it is one of
 * those for plus, minus and 0, on the number pad too.
 */
function zoomOf({ keyCode, key }: KeyboardEvent): Zoom | undefined {
  if ([187, 107, 61, 171].includes(keyCode)) return 1;
  if ([189, 109, 173].includes(keyCode)) return -1;
  if ([48, 96].includes(keyCode)) return 0;
  return BY_WRITING[key];
}

/** Lets the reader zoom. Gives the function that makes the pages as wide as the paper again. */
export function letZoom(pages: Pages, eventBus: EventBus): () => void {
  const container = find("#container");
  const button = find("#fit");
  let fits = true;
  /** The size that the turns of the wheel have asked for, of which PDF.js keeps two decimals. 0 between them. */
  let aim = 0;
  let turned: ReturnType<typeof setTimeout> | undefined;
  // Whoever gives the pages another size, the buttons here or the place at which the PDF opens: PDF.js says it.
  eventBus.on("scalechanging", ({ presetValue }) => {
    fits = presetValue === "page-width";
    button.setAttribute("aria-pressed", `${fits}`);
  });
  function fitWidth(): void {
    aim = 0;
    if (pages.pagesCount) pages.currentScaleValue = "page-width";
  }
  function step(steps: 1 | -1): void {
    aim = 0;
    pages.updateScale({ steps });
  }
  /** So many times as large as the wheel has asked for until now, around the point of the window that the pointer is on. */
  function zoomAt(factor: number, { clientX, clientY }: { clientX: number; clientY: number }): void {
    if (!pages.pagesCount) return;
    aim = Math.min(Math.max((aim || pages.currentScale) * factor, SMALLEST), LARGEST);
    const scaleFactor = aim / pages.currentScale;
    pages.updateScale({ scaleFactor, origin: [clientX, clientY], drawingDelay: DRAWN_AFTER });
    clearTimeout(turned);
    turned = setTimeout(() => {
      aim = 0;
    }, DRAWN_AFTER);
  }
  new ResizeObserver(() => {
    if (fits) fitWidth();
  }).observe(container);
  button.addEventListener("click", fitWidth);
  find("#zoom-in").addEventListener("click", () => step(1));
  find("#zoom-out").addEventListener("click", () => step(-1));

  document.addEventListener("keydown", (e) => {
    const zoom = (e.ctrlKey || e.metaKey) && !e.altKey ? zoomOf(e) : undefined;
    if (zoom === undefined) return;
    e.preventDefault();
    if (!pages.pagesCount) return;
    if (zoom) step(zoom);
    else fitWidth();
  });
  // Two fingers on a trackpad come as a turn of the wheel with Ctrl, a few pixels at a time.
  const heedWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 30;
    zoomAt(Math.exp(-Math.min(Math.max(pixels, -MOST_OF_A_TURN), MOST_OF_A_TURN) / 100), e);
  };
  document.addEventListener("wheel", heedWheel, { passive: false });
  // Safari says them in its own way: how many times as far apart the fingers are as when they came down. Fingers on
  // the glass of a tablet are left to the browser.
  let onGlass = false;
  let apart = 1;
  const heedFingers = (e: Event) => {
    const { scale, clientX = 0, clientY = 0 } = e as Event & { scale?: number; clientX?: number; clientY?: number };
    if (onGlass || typeof scale !== "number" || !(scale > 0)) return;
    e.preventDefault();
    if (e.type === "gesturestart") apart = 1;
    zoomAt(scale / apart, { clientX, clientY });
    apart = scale;
  };
  for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, heedFingers);
  const heedTouches = (e: TouchEvent) => {
    onGlass = e.touches.length > 0;
  };
  for (const type of ["touchstart", "touchend", "touchcancel"] as const)
    document.addEventListener(type, heedTouches, { passive: true });
  return fitWidth;
}
