/**
 * What the pages in the frames say, and what they are told (render/messages.ts).
 *
 * Any of them may be hostile. So a message counts only when it comes out of the frame of a sheet that is open, and then
 * for that sheet alone; every field of it is looked at; and nothing opens, or comes to the top, unless the reader acts.
 * That is known from the browser: a click or a key in a frame activates the screen around it too.
 */
import { pdfFileOf, pdfPage } from "../../render/links.ts";
import { type Arrived, arrived } from "../../render/messages.ts";
import { giveKeys } from "../../ui/dom.browser.ts";
import { isReaders, readerActs, readerIsIn } from "../script/stage.browser.ts";
import { close, open, touch } from "./actions.browser.ts";
import { endCarry, moveCarry, startCarry } from "./carry.browser.ts";
import type { Desk } from "./desk.browser.ts";
import { letGo } from "./held.browser.ts";
import { fieldsOf, isNumber, isPageItself, itemFrom, pageOfPath } from "./items.ts";
import { hearPdfSpot } from "./pdf-place.browser.ts";
import { isPaper, type Sheet } from "./state.ts";

/** Tells all pages whether links can be carried. One that opens later is told when it is ready. */
export function tellFrames(desk: Desk): void {
  for (const sheet of desk.papers.sheets) tellCarryOff(desk, sheet);
}
const tellCarryOff = (desk: Desk, sheet: Sheet): void =>
  desk.tell(sheet, { type: "artifact:carry-off", off: desk.isNarrow });

export function hearFrames(desk: Desk): void {
  const heard = ({ data, source }: MessageEvent) => {
    const message = arrived(data);
    const from = desk.papers.sheets.find((sheet) => desk.frameOf(sheet).contentWindow === source);
    if (message && from) hear(desk, message, from);
  };
  const { over: signal } = desk.stage;
  addEventListener("message", heard, { signal });
  // The card at a passage hears the same messages, and may have closed for one before it is heard here.
  addEventListener("message", () => (hadCard = !!desk.area.querySelector(":scope > .remark")), {
    capture: true,
    signal,
  });
}
/** Whether a card stood at a passage when the message came that is being heard. */
let hadCard = false;
function hear(desk: Desk, message: Arrived, from: Sheet): void {
  switch (message.type) {
    case "artifact:here":
      if (isPaper(from)) desk.isThere(from);
      break;
    case "artifact:ready":
      tellCarryOff(desk, from);
      break;
    case "artifact:carry-move":
      moveCarry(pointIn(desk, from, message), from);
      break;
    case "artifact:carry-drop":
      moveCarry(pointIn(desk, from, message), from);
      endCarry(from, true);
      break;
    case "artifact:carry-cancel":
      endCarry(from);
      break;
    case "artifact:key":
      hearKey(desk, message.key, from);
      break;
    case "artifact:pdf-spot":
      hearPdfSpot(desk, message, from);
      break;
    default:
      if (readerActs()) hearReader(desk, message, from);
  }
}

/** Keys that are for this screen, though a page has them. */
function hearKey(desk: Desk, key: unknown, from: Sheet): void {
  // For a browser nobody has acted who presses Escape. So a page can say it by itself. A paper only closes itself with
  // it. The page closes what the key closes on this screen (the nearest first, a card at a passage by itself), one
  // thing each time, and only while the reader is at work in it (`isReaders`): never what they have just opened here.
  if (key === "Escape" && !letGo()) {
    if (isPaper(from)) close(desk, from);
    else if (!hadCard && isReaders(desk.frameOf(from)))
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  }
  // It is pressed here, too (ui/frame/keys.browser.ts).
  if (key === "/" && readerActs())
    desk.frameOf(from).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** What a page may say only for a click, a press or a key of the reader. */
function hearReader(desk: Desk, message: Arrived, from: Sheet): void {
  switch (message.type) {
    case "artifact:touch":
      document.dispatchEvent(new Event("touched"));
      hearTouch(desk, from);
      break;
    case "artifact:paper": {
      const pdf = pdfFileOf(message.file);
      const { source } = from;
      if (pdf && source) open(desk, { pdf, source, page: pdfPage(message.page) }, { parent: from });
      break;
    }
    case "artifact:navigate":
      followLink(desk, message.path, from);
      break;
    case "artifact:carry": {
      const item = itemFrom(message.item, from.source);
      const at = pointIn(desk, from, message);
      if (item && !desk.isNarrow && isNear(desk, from, at)) startCarry(desk, item, fieldsOf(message.item).label, from);
    }
  }
}

const touches = new WeakMap<Sheet, number>();
/** A page says of every press and key that it is touched. A few times a second are enough. */
function hearTouch(desk: Desk, from: Sheet): void {
  // The keys are in the frame that is touched. This document may still name another one that it has given them to.
  const [named, frame] = [document.activeElement, desk.frameOf(from)];
  if (named instanceof HTMLIFrameElement && named !== frame) giveKeys(frame);
  readerIsIn(frame);
  const now = Date.now();
  if (now - (touches.get(from) ?? 0) < 300) return;
  touches.set(from, now);
  touch(desk, from);
}
function followLink(desk: Desk, path: unknown, from: Sheet): void {
  const item = pageOfPath(path);
  if (!item) return;
  if (!isPageItself(item, from.source)) open(desk, item, { parent: from });
  // Nothing opens. On the page itself this is a step in the history (../script/place.browser.ts).
  else if (item.hash && isPaper(from)) desk.tell(from, { type: "artifact:hash", hash: item.hash });
}

/** The point of the window that a page means, which knows only its own frame. */
function pointIn(desk: Desk, sheet: Sheet, { x, y }: Arrived): { x: number; y: number } {
  const { left, top } = desk.frameOf(sheet).getBoundingClientRect();
  return { x: left + (isNumber(x) ? x : 0), y: top + (isNumber(y) ? y : 0) };
}
/** A carry begins on a link in the frame, so not more than a few pixels outside of it. */
function isNear(desk: Desk, sheet: Sheet, { x, y }: { x: number; y: number }): boolean {
  const { left, right, top, bottom } = desk.frameOf(sheet).getBoundingClientRect();
  return x >= left - 24 && x <= right + 24 && y >= top - 24 && y <= bottom + 24;
}
