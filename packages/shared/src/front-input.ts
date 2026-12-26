/** What the site takes about fronts: blocks, and the steps in which a front is changed. */
import { z } from "zod";
import { type FRONT_BLOCKS, FRONT_KINDS, FRONT_TAKES, PROJECT_COLOURS, PROJECT_SIGNS, REGIONS } from "./front.ts";
import { projectSchema } from "./manifest.ts";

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
  take: z.enum(FRONT_TAKES).optional().describe("How many rows; how many of them are done; when one changed last"),
  where: where.optional(),
});

/** What a block may say about itself. */
export const frontBlockSchemas = {
  ask: z.strictObject({
    id,
    show: z.literal("ask"),
    title: name.optional(),
    limit: z.int().min(1).max(20).optional(),
  }),
  list: z.strictObject({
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
  pick: z.strictObject({ id, show: z.literal("pick"), title: name.optional(), of: kind, field: z.string() }),
  facts: z.strictObject({ id, show: z.literal("facts"), title: name.optional(), items: z.array(fact).min(1).max(6) }),
  page: z.strictObject({
    id,
    show: z.literal("page"),
    title: name.optional(),
    page: z
      .string()
      .describe(
        'The id of a page; "home" for the home page of the project; or "stopped" to go on where the reader stopped, with the next page that they have not read',
      ),
  }),
  steps: z.strictObject({ id, show: z.literal("steps") }),
} as const satisfies Record<keyof typeof FRONT_BLOCKS, z.ZodObject>;

export type FrontBlock = z.infer<(typeof frontBlockSchemas)[keyof typeof frontBlockSchemas]>;
export type Fact = z.infer<typeof fact>;
export type Where = z.infer<typeof where>;

const look = z.strictObject({ sign: z.enum(PROJECT_SIGNS).optional(), colour: z.enum(PROJECT_COLOURS).optional() });
export type ProjectLook = z.infer<typeof look>;

const region = z.enum(REGIONS);
const PANES = 'names the panes that are folded at first: [ "left", "right" ], one of them, or [] for none';
const NO_STEP =
  'is no step. A step is { "put": { "id": … }, "in": …, "after": … }, { "take_out": <id> }, { "fold": [ … ] } or { "look": { … } }';
const steps = {
  put: z
    .strictObject({ put: z.looseObject({ id }), in: region.optional(), after: id.nullable().optional() })
    .describe(
      "A new block with all that it says, or a block that is there with only what changes: null takes something away. " +
        "in: the region, for a new block or to move it. after: the block before it, null for the first place; else it stays or comes last.",
    ),
  take_out: z.strictObject({ take_out: id }).describe("Removes a block. Its rows stay where they are."),
  fold: z
    .strictObject({
      fold: z.array(z.enum(["left", "right"]), PANES).refine((panes) => new Set(panes).size === panes.length, PANES),
    })
    .describe("Which panes are folded at first"),
  look: z.strictObject({ look }).describe("The sign and the colour that the project is known by"),
};
const isOneOfThem = (step: unknown) => Object.keys(steps).some((verb) => verb in Object(step));
/** What has none of the four verbs is answered with what a step is, and not with what it lacks to be the one most like it. */
export const frontStepSchema = z
  .any()
  .refine(isOneOfThem, NO_STEP)
  .pipe(z.union(Object.values(steps), NO_STEP));
export type FrontStep = z.infer<typeof frontStepSchema>;

/** What an agent sends: steps, or the number of a change to take back, or neither, when nothing needs to change. */
export const frontChangeSchema = z
  .strictObject({
    project: projectSchema,
    base: z.int().min(0).describe("The number of the change that you have read (front_read), 0 when there was none"),
    steps: z
      .array(frontStepSchema)
      .min(1, "is an empty list. Leave it out to say that nothing needs to change.")
      .max(20, "has more than 20 steps. Send the others as another change.")
      .optional(),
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
