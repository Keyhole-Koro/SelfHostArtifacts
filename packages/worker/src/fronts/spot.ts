import { FRONT_FIELDS, type FrontField, type FrontKind } from "@artifact/shared";
import { DID } from "../ui/screen.ts";
import type { Look } from "./kinds.ts";

/**
 * Where somebody is on the screen of a project: what they picked, what they opened, and whether they look at a proposal,
 * at an earlier screen or arrange this one. All of it is in the address, so that a link, a reload and the way back work.
 */
export interface Spot {
  /** `issues.milestone=Launch` narrows every block of issues to those. */
  picked: Look["picked"];
  /** On the full list of a kind: the words that they look for, which part of a long list, and in which order. */
  text?: string;
  part: number;
  order?: "read" | "new";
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
  /** Words for the field in the panel. */
  say?: string;
  /** What was just done, as `undone` or `changed.12`. */
  did?: { what: string; about: string };
  /** The front that every project begins with, whatever was made of it. */
  plain: boolean;
}

export function spotIn({ searchParams: asked }: URL): Spot {
  const number = (name: string) => (/^\d{1,9}$/.test(asked.get(name) ?? "") ? Number(asked.get(name)) : undefined);
  const word = (name: string) => asked.get(name) || undefined;
  const [panel, order] = [asked.get("panel"), asked.get("order")];
  const [what, ...about] = (asked.get(DID) ?? "").split(".");
  return {
    picked: pickedIn(asked),
    text: asked.get("q")?.trim().slice(0, 200) || undefined,
    part: number("page") || 1,
    order: order === "read" || order === "new" ? order : undefined,
    open: word("open"),
    panel: panel === "ask" || panel === "past" ? panel : undefined,
    idea: number("idea"),
    now: asked.get("side") === "now",
    look: number("look"),
    arrange: number("arrange"),
    block: word("block"),
    say: word("say"),
    did: what ? { what, about: about.join(".") } : undefined,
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
      .map((value) => (field === "waiting" ? value === "true" : value));
    if (values.length) picked[kind] = { ...picked[kind], [field]: values.length > 1 ? values : values[0]! };
  }
  return picked;
}
