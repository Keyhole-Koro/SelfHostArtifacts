import { FRONT_FIELDS, type FrontField, type FrontKind, isYesOrNo } from "@codesk/shared";
import type { Look } from "./kinds.ts";

/** The orders of all pages: as they are read, or the latest first. */
export type Order = "read" | "new";

/**
 * Where somebody is on the screen of a project: what they picked, what they opened, and whether they look at a proposal,
 * at an earlier screen or arrange this one. All of it is in the address, so that a link, a reload and the way back work.
 * Only whether the issues are a list or a board is what they chose last, where the address does not say (`onBoard`).
 */
export interface Spot {
  /** `issues.milestone=Launch` narrows every block of issues to those. */
  picked: Look["picked"];
  /** On the full list of a kind: the words that they look for, which part of a long list, and in which order. */
  text?: string;
  part: number;
  order?: Order;
  /** Issues on a board, with a column for each state, instead of under each other: as the address says, or as they chose last. */
  as?: "board";
  /** The key of the issue beside the blocks. */
  open?: string;
  panel?: "ask" | "past";
  /** The change that is compared with the screen in force, which `side=now` shows. */
  idea?: number;
  now: boolean;
  /** The change after which the screen is shown as it was then. */
  look?: number;
  /** They arrange the blocks: the change in force when they began, and the block that they chose. */
  arrange?: number;
  block?: string;
  /** Which of the example sentences stands in the field of the panel: 1 for the first. */
  say?: number;
  /** The front that the project began with, whatever was made of it. */
  plain: boolean;
}

export function spotIn({ searchParams: asked }: URL, onBoard = false): Spot {
  const number = (name: string) => (/^\d{1,9}$/.test(asked.get(name) ?? "") ? Number(asked.get(name)) : undefined);
  const word = (name: string) => asked.get(name) || undefined;
  const [panel, order, as] = [asked.get("panel"), asked.get("order"), asked.get("as")];
  const picked = pickedIn(asked);
  // A board has all states, no questions and no parts: an address that names one of these means the list.
  const isForList =
    as === "list" || asked.has("page") || "state" in (picked.issues ?? {}) || "waiting" in (picked.issues ?? {});
  return {
    picked,
    text: asked.get("q")?.trim().slice(0, 200) || undefined,
    part: number("page") || 1,
    order: order === "read" || order === "new" ? order : undefined,
    as: as === "board" || (onBoard && !as && !isForList) ? "board" : undefined,
    open: word("open"),
    panel: panel === "ask" || panel === "past" ? panel : undefined,
    idea: number("idea"),
    now: asked.get("side") === "now",
    look: number("look"),
    arrange: number("arrange"),
    block: word("block"),
    say: number("say"),
    plain: asked.has("plain"),
  };
}

/** Only what a front can narrow by, and only values that there are. Anything else in the address means nothing. */
function pickedIn(asked: URLSearchParams): Look["picked"] {
  const picked: Look["picked"] = {};
  for (const name of new Set(asked.keys())) {
    const [kind, field = ""] = name.split(".") as [FrontKind, string?];
    const fields: Record<string, FrontField> = Object.hasOwn(FRONT_FIELDS, kind) ? FRONT_FIELDS[kind] : {};
    if (!Object.hasOwn(fields, field) || !fields[field]!.narrows) continue;
    const known = fields[field]!.values?.map(String);
    const values = asked
      .getAll(name)
      .filter((value) => (known ? known.includes(value) : value))
      .slice(0, 20)
      .map((value) => (isYesOrNo(field) ? value === "true" : value));
    if (values.length) picked[kind] = { ...picked[kind], [field]: values.length > 1 ? values : values[0]! };
  }
  return picked;
}
