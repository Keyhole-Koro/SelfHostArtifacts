/** What a browser keeps of the papers that are open in a page, so that they are there again when the page is. */
import { pdfFileOf, pdfPage } from "../../render/links.ts";
import type { Rect } from "./engine.ts";
import { fieldsOf, type Item, isNumber, isPageId, pageFrom } from "./items.ts";
import { clamp } from "./layout.ts";
import { DEEPEST, MOST_PAPERS, type Paper, type Papers, type Sheet } from "./state.ts";

export interface SavedPapers {
  v: 1;
  cw: number;
  kids: SavedPaper[];
}
export type SavedPaper = SavedItem & {
  before: boolean;
  /** What the paper weighs, and what its own content does. */
  w: number;
  cw: number;
  float: Rect | null;
  kids: SavedPaper[];
};
/**
 * The version 0 is the latest one, and the page 0 of a PDF none. A PDF is kept with the id of the page it belongs to
 * (`owner`), whose files have another address on every visit.
 */
type SavedItem = { page: string; version: number; hash: string } | { pdf: string; owner: string; page: number };

export function toSave(papers: Papers): SavedPapers {
  const kidsOf = (sheet: Sheet): SavedPaper[] => [...sheet.children.map(save), ...sheet.waiting];
  const save = (paper: Paper): SavedPaper => ({
    ...itemToSave(paper.item),
    before: paper.before,
    w: rounded(paper.weight),
    cw: rounded(paper.content.weight),
    float: papers.isFloating(paper) ? papers.canvasOf(paper).box : null,
    kids: kidsOf(paper),
  });
  return { v: 1, cw: rounded(papers.page.content.weight), kids: kidsOf(papers.page) };
}
const itemToSave = (item: Item): SavedItem =>
  "pdf" in item
    ? { pdf: item.pdf, owner: item.source.id, page: item.page ?? 0 }
    : { page: item.page, version: item.version ?? 0, hash: item.hash };
/** What a saved paper shows. For a PDF this is not known until its page is open too. */
export function itemOf(saved: SavedPaper, papers: Papers): Item | undefined {
  if (!("pdf" in saved)) return { page: saved.page, version: saved.version || undefined, hash: saved.hash };
  const source = papers.sheets.find((sheet) => sheet.source?.id === saved.owner)?.source;
  return source && { pdf: saved.pdf, source, page: saved.page || undefined };
}
const rounded = (weight: number): number => Math.round(weight * 1000) / 1000;

/** What was saved, without what makes no sense and what is too much. None when nothing is left. */
export function readSaved(value: unknown): SavedPapers | undefined {
  let left = MOST_PAPERS;
  const readAll = (list: unknown, depth: number): SavedPaper[] =>
    Array.isArray(list) && depth <= DEEPEST ? list.flatMap((one) => read(one, depth)) : [];
  const read = (value: unknown, depth: number): SavedPaper[] => {
    const item = left > 0 && readItem(value);
    if (!item) return [];
    left--;
    const { before, w, cw, float, kids } = fieldsOf(value);
    const kept = { before: before === true, w: readWeight(w, 1), cw: readWeight(cw, 1.2), float: readBox(float) };
    return [{ ...item, ...kept, kids: readAll(kids, depth + 1) }];
  };
  const { v, cw, kids } = fieldsOf(value);
  const papers = v === 1 ? readAll(kids, 1) : [];
  return papers.length > 0 ? { v: 1, cw: readWeight(cw, 1.2), kids: papers } : undefined;
}
function readItem(value: unknown): SavedItem | undefined {
  const { pdf, owner, page } = fieldsOf(value);
  if (typeof pdf === "string") {
    const file = pdfFileOf(pdf);
    return file && isPageId(owner) ? { pdf: file, owner, page: pdfPage(page) ?? 0 } : undefined;
  }
  const item = pageFrom(value);
  return item && itemToSave(item);
}
function readBox(value: unknown): Rect | null {
  const { x, y, w, h } = fieldsOf(value);
  return isNumber(x) && isNumber(y) && isNumber(w) && isNumber(h)
    ? { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
    : null;
}
const readWeight = (value: unknown, otherwise: number): number =>
  isNumber(value) ? clamp(value, 0.05, 50) : otherwise;
