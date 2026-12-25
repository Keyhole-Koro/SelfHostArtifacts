/**
 * The front of a project: what stands in the frame that the site draws around everything (a header, a pane at the left,
 * the centre, a pane at the right, a footer). Its *shape* says so in a small document, which agents and people change in
 * steps. A shape names blocks of ours, kinds of rows and their fields. It holds no markup, colour, size, query or code, so
 * whoever writes one can neither break a page nor reach anything through it.
 */
import { z } from "zod";
import { ISSUE_STATES, PRIORITY_NAMES } from "./issues.ts";
import { projectSchema } from "./manifest.ts";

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
    blocked: {},
    boxes: {},
    pulls: {},
    opened: { sorts: true },
    updated: { sorts: true },
  },
  pages: {
    title: { sorts: true },
    label: { narrows: "many" },
    version: {},
    by: {},
    comments: {},
    created: { sorts: true },
    updated: { sorts: true },
  },
} as const satisfies Record<FrontKind, Record<string, FrontField>>;

const id = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,31}$/, "an id begins with a small letter and has only small letters, digits, - and _");
const name = z.string().trim().min(1, "is empty").max(60, "is longer than 60 characters");
const kind = z.enum(FRONT_KINDS);
const value = z.union([z.string().max(100), z.boolean()], "a value is a text, true or false");
const where = z
  .record(
    z.string(),
    z.union([value, z.array(value).min(1).max(20)], "a value is a text, true or false, or a list of them"),
  )
  .describe(
    'Only the rows that have this in these fields: { "state": ["in_review", "in_progress"], "milestone": "Launch" }',
  );

/** Whoever reads an address sees where it leads: "https://github.com@evil.example" is not GitHub's. */
const link = z
  .url({ protocol: /^https$/, error: "a link is an https address", abort: true })
  .max(500)
  .refine((address) => {
    const { username, password } = new URL(address);
    return !username && !password;
  }, "a link has no name or password before its host");

const fact = z.strictObject({
  label: name.optional().describe("A number without one is named after what it counts"),
  text: z.string().trim().min(1).max(60).optional().describe("Something that always holds"),
  link: link.optional(),
  of: kind.optional(),
  take: z
    .enum(["count", "done", "last"])
    .optional()
    .describe("How many rows; how many of them are done; when one changed last"),
  where: where.optional(),
});

/** Every block: what it may say about itself, and in which regions it can stand. */
export const FRONT_BLOCKS = {
  ask: {
    in: ["left", "centre", "right"],
    says: z.strictObject({
      id,
      show: z.literal("ask"),
      title: name.optional(),
      limit: z.int().min(1).max(20).optional(),
    }),
  },
  list: {
    in: ["left", "centre", "right"],
    says: z.strictObject({
      id,
      show: z.literal("list"),
      title: name.optional(),
      of: kind,
      as: z.enum(["rows", "table", "tree"]).optional().describe("rows unless said otherwise; only pages make a tree"),
      fields: z.array(z.string()).min(1).max(8).optional(),
      where: where.optional(),
      group: z.string().optional(),
      sort: z.string().optional().describe('A field, with a "-" before it for the largest or latest first: "-updated"'),
      limit: z.int().min(1).max(100).optional(),
    }),
  },
  pick: {
    in: ["header", "left", "right"],
    says: z.strictObject({
      id,
      show: z.literal("pick"),
      title: name.optional(),
      of: kind,
      field: z.string(),
    }),
  },
  facts: {
    in: REGIONS,
    says: z.strictObject({ id, show: z.literal("facts"), title: name.optional(), items: z.array(fact).min(1).max(6) }),
  },
  page: {
    in: ["centre"],
    says: z.strictObject({
      id,
      show: z.literal("page"),
      title: name.optional(),
      page: z
        .string()
        .describe(
          'The id of a page; "home" for the home page of the project; or "stopped" for the page that the reader read last, the home page until there is one',
        ),
    }),
  },
  steps: { in: ["header", "footer"], says: z.strictObject({ id, show: z.literal("steps") }) },
} as const satisfies Record<string, { in: readonly Region[]; says: z.ZodObject }>;

export type FrontBlock = {
  [Show in keyof typeof FRONT_BLOCKS]: z.infer<(typeof FRONT_BLOCKS)[Show]["says"]>;
}[keyof typeof FRONT_BLOCKS];
export type Fact = z.infer<typeof fact>;
export type Where = z.infer<typeof where>;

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
const look = z.strictObject({ sign: z.enum(PROJECT_SIGNS).optional(), colour: z.enum(PROJECT_COLOURS).optional() });
export type ProjectLook = z.infer<typeof look>;

export interface Shape {
  v: 1;
  look?: ProjectLook;
  frame: Partial<Record<Region, FrontBlock[]>>;
  /** The panes that are folded until the reader unfolds them. */
  folded?: ("left" | "right")[];
}

// --- Changing a shape ---

const region = z.enum(REGIONS);
export const frontStepSchema = z.union(
  [
    z
      .strictObject({ put: z.looseObject({ id }), in: region.optional(), after: id.nullable().optional() })
      .describe(
        "A new block with all that it says, or a block that is there with only what changes: null takes something away. " +
          "in: the region, for a new block or to move it. after: the block before it, null for the first place; else it stays or comes last.",
      ),
    z.strictObject({ take_out: id }).describe("Removes a block. Its rows stay where they are."),
    z.strictObject({ fold: z.array(z.enum(["left", "right"])).max(2) }).describe("Which panes are folded at first"),
    z.strictObject({ look }).describe("The sign and the colour that the project is known by"),
  ],
  'is no step. A step is { "put": { "id": … }, "in": …, "after": … }, { "take_out": <id> }, { "fold": [ … ] } or { "look": { … } }',
);
export type FrontStep = z.infer<typeof frontStepSchema>;

/** What an agent sends: steps, or the number of a change to take back, or neither, when nothing needs to change. */
export const frontChangeSchema = z
  .strictObject({
    project: projectSchema,
    base: z.int().min(0).describe("The number of the change that you have read (front_read), 0 when there was none"),
    steps: z.array(frontStepSchema).min(1).max(20).optional(),
    undo: z.int().min(1).optional().describe("Takes this change back, instead of steps"),
    wish: z
      .int()
      .min(1)
      .optional()
      .describe("The number of the sentence that the user left on the site, if this answers it (front_read)"),
    asked: z
      .string()
      .trim()
      .max(500)
      .optional()
      .describe("The user's own words, if they asked for this. Leave it out for an idea of yours."),
    what: z.string().trim().min(1).max(200).describe("What changes, in one sentence in the user's language"),
    why: z.string().trim().max(500).optional().describe("Why, in one sentence. Needed for an idea of yours."),
  })
  .refine(({ steps, undo }) => !steps || !undo, {
    path: ["steps"],
    error: "Send undo first, then the steps on what it left.",
  })
  .refine(({ why, asked, wish, undo }) => why || asked || wish || undo, {
    path: ["why"],
    error: "is missing. The user did not ask for this, so say in one sentence why.",
  });
export type FrontChange = z.infer<typeof frontChangeSchema>;
