/**
 * The front of a project: what stands in the frame that the site draws around everything (a header, a pane at the left,
 * the centre, a pane at the right, a footer). Its *shape* says so in a small document, which agents and people change in
 * steps. A shape names blocks of ours, kinds of rows and their fields. It holds no markup, colour, size, query or code, so
 * whoever writes one can neither break a page nor reach anything through it.
 */
import type { FrontBlock, ProjectLook } from "./front-input.ts";
import { ISSUE_STATES, PRIORITY_NAMES } from "./issues/states.ts";

export const REGIONS = ["header", "left", "centre", "right", "footer"] as const;
export type Region = (typeof REGIONS)[number];

/** What blocks show rows of. Of the issues only the open ones, unless a block names a closed state. */
export const FRONT_KINDS = ["issues", "pages"] as const;
export type FrontKind = (typeof FRONT_KINDS)[number];

/** What a block can do with a field of a kind, besides showing it. */
export interface FrontField {
  /** Keep only the rows that have a certain value in it (`where`, `pick`), and make groups by it unless a row has many. */
  narrows?: "one" | "many";
  /** All values that it can have, where they are the same in every project. */
  values?: readonly (string | boolean)[];
  sorts?: true;
  /** A time. Its groups are the months, the latest first. */
  time?: true;
}
export const FRONT_FIELDS = {
  issues: {
    title: {},
    key: {},
    state: { narrows: "one", values: ISSUE_STATES },
    priority: { narrows: "one", values: PRIORITY_NAMES, sorts: true },
    milestone: { narrows: "one" },
    label: { narrows: "many" },
    waiting: { narrows: "one", values: [true, false] },
    reviewed: { narrows: "one", values: [true, false] },
    blocked: {},
    boxes: {},
    pulls: {},
    opened: { sorts: true, time: true },
    updated: { sorts: true, time: true },
  },
  pages: {
    title: { sorts: true },
    label: { narrows: "many" },
    version: {},
    by: {},
    comments: {},
    created: { sorts: true, time: true },
    updated: { sorts: true, time: true },
  },
} as const satisfies Record<FrontKind, Record<string, FrontField>>;

/** The fields that are yes or no. */
export const isYesOrNo = (field: string): boolean => field === "waiting" || field === "reviewed";

/** What a fact can take of a kind: how many rows there are, how many of them are done, or when one changed last. */
export const FRONT_TAKES = ["count", "done", "last"] as const;

/** Every block, and the regions that it can stand in. */
export const FRONT_BLOCKS = {
  ask: ["left", "centre", "right"],
  list: ["left", "centre", "right"],
  pick: ["header", "left", "right"],
  facts: REGIONS,
  page: ["centre"],
  steps: ["header", "footer"],
} as const satisfies Record<string, readonly Region[]>;

/** How many blocks a region holds, and how many facts there stand in the header at most. */
export const REGION_BLOCKS: Record<Region, number> = { header: 2, left: 4, centre: 5, right: 3, footer: 2 };
export const HEADER_FACTS = 3;
export const MAX_SHAPE_BYTES = 16 * 1024;

/** What a project is known by wherever it is named: one of our signs in one of our colours. Without, its first letters. */
export const PROJECT_SIGNS = [
  "bars",
  "book",
  "box",
  "branch",
  "camera",
  "card",
  "cart",
  "chat",
  "chip",
  "cloud",
  "code",
  "flask",
  "globe",
  "heart",
  "idea",
  "leaf",
  "map",
  "mic",
  "music",
  "page",
  "person",
  "plane",
  "pulse",
  "robot",
  "school",
  "shield",
  "watch",
] as const;
export const PROJECT_COLOURS = ["gold", "moss", "green", "teal", "sky", "blue", "violet", "plum"] as const;

export interface Shape {
  v: 1;
  look?: ProjectLook;
  frame: Partial<Record<Region, FrontBlock[]>>;
  /** The panes that are folded until the reader unfolds them. */
  folded?: ("left" | "right")[];
}
