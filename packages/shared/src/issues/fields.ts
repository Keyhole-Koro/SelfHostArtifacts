/** What the parts of an issue have to be when they are sent. */
import { z } from "zod";
import { oneLine } from "../manifest.ts";
import { MAX_ISSUE_BODY, MAX_ISSUE_COMMENT, MAX_ISSUE_LABELS, MAX_ISSUE_TRIES } from "./limits.ts";
import { issueRef, MAX_WEB_ADDRESS, WEB_ADDRESS } from "./names.ts";
import { PRIORITY_NAMES, STATE_NAMES, stateFrom } from "./states.ts";
import { deckOrigin, MAX_WORK_NAME, notADeck, WORK_AGENT, WORK_SESSION } from "./work.ts";

const MAX_TITLE = 300;

/** Line ends as this site keeps them, whatever computer the text was written on. */
export const written = z.string().transform((text) => text.replace(/\r\n?/g, "\n"));

export const trackerKeySchema = z
  .string()
  .transform((key) => key.trim().toUpperCase())
  .pipe(
    z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, "a key is 2 to 10 letters and digits, starting with a letter, e.g. HAR"),
  );

export const issueKey = z.string().transform((text, ctx) => {
  const ref = issueRef(text);
  if (ref) return ref;
  ctx.addIssue({ code: "custom", message: `"${text.slice(0, 40)}" is not an issue; write one as HAR-12` });
  return z.NEVER;
});

export const issueKeys = z.array(issueKey).max(50);

export const state = z.string().transform((text, ctx) => {
  const found = stateFrom(text);
  if (found) return found;
  ctx.addIssue({
    code: "custom",
    message: `there is no state "${text.slice(0, 40)}"; use ${Object.values(STATE_NAMES).join(", ")}`,
  });
  return z.NEVER;
});

const PRIORITY_IS = `a priority is ${PRIORITY_NAMES.join(", ")}`;

/** By number or by name. */
export const priority = z.union([z.number(), z.string()], PRIORITY_IS).transform((given, ctx) => {
  const names: readonly string[] = PRIORITY_NAMES;
  const found =
    typeof given === "number"
      ? given
      : /^\d$/.test(given.trim())
        ? Number(given)
        : names.indexOf(given.trim().toLowerCase());
  if (Number.isInteger(found) && found >= 0 && found < names.length) return found;
  ctx.addIssue({ code: "custom", message: PRIORITY_IS });
  return z.NEVER;
});

export const title = oneLine.pipe(
  z.string().min(1, "an issue needs a title").max(MAX_TITLE, `a title is at most ${MAX_TITLE} characters`),
);

export const body = written.pipe(
  z.string().max(MAX_ISSUE_BODY, `a description is at most ${MAX_ISSUE_BODY} characters`),
);

/** A word or a few, as written ("Bug", "監視・運用"). */
const label = oneLine.pipe(
  z
    .string()
    .min(1, "a label is empty")
    .max(40, "a label is at most 40 characters")
    .regex(/^[^,\u0000-\u001f\u007f]+$/, "a label has no commas"),
);

export const labels = z.array(label).max(MAX_ISSUE_LABELS, `at most ${MAX_ISSUE_LABELS} labels`);

export const branch = z
  .string()
  .trim()
  .max(250)
  .regex(/^[^\s~^:?*[\\]*$/, "that is not a branch's name");

export const webAddress = z
  .string()
  .trim()
  .max(MAX_WEB_ADDRESS)
  .regex(WEB_ADDRESS, "a link is an http or https address");

/** Pages, documents and other addresses that belong to an issue. */
export const links = z
  .array(z.object({ url: webAddress, title: oneLine.pipe(z.string().max(300)).optional() }))
  .max(50);

export const pullState = z.enum(["draft", "open", "merged", "closed"]);

/** A milestone that is there already. */
export const milestone = z.string().trim().min(1).max(100);

export const milestoneName = oneLine.pipe(z.string().min(1, "a milestone needs a name").max(100));

export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a day is written 2027-01-31");

export const issueCommentBody = written.pipe(
  z
    .string()
    .trim()
    .min(1, "the comment is empty")
    .max(MAX_ISSUE_COMMENT, `a comment is at most ${MAX_ISSUE_COMMENT} characters`),
);

export const choice = oneLine.pipe(
  z.string().min(1, "a choice is empty").max(300, "a choice is at most 300 characters"),
);
/** What the owner can pick from when something is to be decided, and which of it whoever asks would take. */
export const choosing = {
  choices: z
    .array(choice)
    .max(8, "at most 8 choices")
    .refine((all) => new Set(all).size === all.length, "a choice is there twice")
    .optional(),
  recommended: choice.optional(),
  /** Only the owner can decide it, whoever receives the issue: about production, costs, secrets, or what is wanted at all. */
  for_owner: z.boolean().optional(),
};
type Choosing = { choices?: string[] | undefined; for_owner?: boolean | undefined };
/** Whether what is said about a question is there without one: there is nothing to pick then, and nobody to ask. */
export const isAboutNothing = ({ choices, for_owner }: Choosing, isAsked: boolean): boolean =>
  !isAsked && (!!choices?.length || !!for_owner);
export const NO_QUESTION = "choices are for a question; there is none";
export const isAChoice = ({ choices = [], recommended }: { choices?: string[]; recommended?: string }): boolean =>
  recommended === undefined || choices.includes(recommended);
export const NO_CHOICE = "recommended has to be one of the choices, word for word";

/** Something that only a person can tell of what was made: what to do, and what it is like when all is well. */
const toTry = z.strictObject({
  title: oneLine.pipe(
    z.string().min(1, "what is there to try?").max(200, "what there is to try is at most 200 characters"),
  ),
  expect: oneLine.pipe(
    z
      .string()
      .min(1, "say what it is like when all is well, so that they can tell")
      .max(300, "what it is like when all is well is at most 300 characters"),
  ),
  /** On what: "iPhone", "PC". Without it, on any. */
  device: oneLine.pipe(z.string().min(1).max(30, "a device is at most 30 characters")).nullish(),
  /** Where it begins. */
  url: webAddress.nullish(),
});
export type ToTryInput = z.infer<typeof toTry>;
export const tries = z
  .array(toTry)
  .max(
    MAX_ISSUE_TRIES,
    `at most ${MAX_ISSUE_TRIES} things to try: leave out what a program or another agent can tell as well`,
  )
  .refine(
    (all) => new Set(all.map(({ title, device }) => JSON.stringify([title, device ?? null]))).size === all.length,
    "something to try is there twice, on the same device",
  );

/** Who else has looked at what was made, and what came of it. */
export const checkedBy = oneLine.pipe(
  z.string().min(1, "say who checked it, and what came of it").max(500, "what was checked is at most 500 characters"),
);

/** How a program names one of its conversations. */
export const workSession = z
  .string()
  .regex(WORK_SESSION, "a session is 1 to 200 of the letters A-Z a-z 0-9 : . _ -, as in claude:1a2b");

/** Which agent it is. A program writes that as it likes ("Claude", "gpt-5.1"): it is kept in small letters. */
export const workAgent = z
  .string()
  .transform((text) => text.trim().toLowerCase())
  .pipe(
    z
      .string()
      .regex(WORK_AGENT, "an agent is 1 to 40 letters, digits, dots, underscores and hyphens, as in claude or gpt-5.1"),
  );

/** One line, cut to what a list has room for: a program sends what it has. */
export const workName = z
  .string()
  .max(10_000)
  .transform((text) => [...text.replace(/\s+/g, " ").trim()].slice(0, MAX_WORK_NAME).join(""));

/** The origin of a Deck, as deckOrigin() reads it from its address. */
export const deck = z.string().transform((text, ctx) => {
  const origin = deckOrigin(text);
  if (origin) return origin;
  ctx.addIssue({ code: "custom", message: notADeck(text) });
  return z.NEVER;
});
