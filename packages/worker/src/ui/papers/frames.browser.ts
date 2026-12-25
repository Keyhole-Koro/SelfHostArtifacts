/**
 * What the pages in the frames say, and what they are told (render/messages.ts).
 *
 * Any of them may be hostile. So a message counts only when it comes out of the frame of a sheet that is open, and then
 * for that sheet alone; every field of it is looked at; and nothing opens, or comes to the top, unless the reader acts.
 * That is known from the browser: a click or a key in a frame activates the viewer around it too.
 */
import { pdfFileOf, pdfPage } from "../../render/links.ts";
import { type Arrived, arrived, type ToFrame } from "../../render/messages.ts";
import { close, open, touch } from "./actions.browser.ts";
import { endCarry, moveCarry, type Point, startCarry } from "./carry.browser.ts";
import { frameOf } from "./draw.browser.ts";
import { letGo } from "./held.browser.ts";
import { fieldsOf, isNumber, itemFrom, pageOfPath } from "./items.ts";
import { isPaper, type Sheet } from "./state.ts";
import { narrow, papers } from "./viewer.browser.ts";

const readerActs = (): boolean => navigator.userActivation?.isActive ?? true;

const tell = (sheet: Sheet, message: ToFrame): void => frameOf(sheet).contentWindow?.postMessage(message, "*");
const tellCarryOff = (sheet: Sheet): void => tell(sheet, { type: "artifact:carry-off", off: narrow.matches });
/** Tells all pages whether links can be carried. One that opens later asks for it when it is ready. */
export function tellFrames(): void {
  for (const sheet of papers.sheets) tellCarryOff(sheet);
}

window.addEventListener("message", ({ data, source }) => {
  const message = arrived(data);
  const from = papers.sheets.find((sheet) => frameOf(sheet).contentWindow === source);
  if (!message || !from) return;
  switch (message.type) {
    case "artifact:ready":
      tellCarryOff(from);
      break;
    case "artifact:paper-key":
      if (message.key === "Escape" && !letGo() && isPaper(from)) close(from);
      break;
    case "artifact:carry-move":
      moveCarry(pointIn(from, message), from);
      break;
    case "artifact:carry-drop":
      moveCarry(pointIn(from, message), from);
      endCarry(from, true);
      break;
    case "artifact:carry-cancel":
      endCarry(from);
      break;
    default:
      if (readerActs()) hearReader(message, from);
  }
});

/** What a page may say only for a click, a press or a key of the reader. */
function hearReader(message: Arrived, from: Sheet): void {
  switch (message.type) {
    case "artifact:touch":
      hearTouch(from);
      break;
    case "artifact:paper": {
      const pdf = pdfFileOf(message.file);
      if (pdf && from.source) open({ pdf, source: from.source, page: pdfPage(message.page) }, { parent: from });
      break;
    }
    case "artifact:navigate":
      followLink(message.path, from);
      break;
    case "artifact:carry": {
      const item = itemFrom(message.item, from.source);
      if (item && !narrow.matches && isNear(from, pointIn(from, message)))
        startCarry(item, fieldsOf(message.item).label, from);
    }
  }
}

const touches = new WeakMap<Sheet, number>();
/** A page says of every press and key that it is touched. A few times a second are enough. */
function hearTouch(from: Sheet): void {
  const now = Date.now();
  if (now - (touches.get(from) ?? 0) < 300) return;
  touches.set(from, now);
  touch(from);
}
function followLink(path: unknown, from: Sheet): void {
  const item = pageOfPath(path);
  if (!item) return;
  const { source } = from;
  if (item.page !== source?.id || (item.version && item.version !== source.version)) open(item, { parent: from });
  // The link is to the page that it is in: that goes to the place it names, and nothing opens.
  else if (item.hash) tell(from, { type: "artifact:hash", hash: item.hash });
}

/** The point of the window that a page means, which knows only its own frame. */
function pointIn(sheet: Sheet, { x, y }: Arrived): Point {
  const { left, top } = frameOf(sheet).getBoundingClientRect();
  return { x: left + (isNumber(x) ? x : 0), y: top + (isNumber(y) ? y : 0) };
}
/** A carry begins on a link in the frame, so not more than a few pixels outside of it. */
function isNear(sheet: Sheet, { x, y }: Point): boolean {
  const { left, right, top, bottom } = frameOf(sheet).getBoundingClientRect();
  return x >= left - 24 && x <= right + 24 && y >= top - 24 && y <= bottom + 24;
}
