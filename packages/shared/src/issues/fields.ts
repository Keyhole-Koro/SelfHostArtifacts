/** What the parts of an issue have to be when they are sent. */
import { z } from "zod";
import { MAX_ISSUE_BODY, MAX_ISSUE_LABELS } from "./limits.ts";
import { issueRef, MAX_WEB_ADDRESS, WEB_ADDRESS } from "./names.ts";
import { PRIORITY_NAMES, STATE_NAMES, stateFrom } from "./states.ts";

const MAX_TITLE = 300;
const MAX_COMMENT = 50_000;

/** What stands in lists, where each line is another thing: a line break in it would make a line that nobody has written. */
export const oneLine = z.string().transform((text) => text.replace(/\s+/g, " ").trim());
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
export const links = z.array(z.object({ url: webAddress, title: z.string().trim().max(300).optional() })).max(50);

export const pullState = z.enum(["draft", "open", "merged", "closed"]);

/** A milestone that is there already. */
export const milestone = z.string().trim().min(1).max(100);

export const milestoneName = oneLine.pipe(z.string().min(1, "a milestone needs a name").max(100));

export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a day is written 2027-01-31");

export const issueCommentBody = written.pipe(
  z.string().trim().min(1, "the comment is empty").max(MAX_COMMENT, `a comment is at most ${MAX_COMMENT} characters`),
);

const choice = oneLine.pipe(z.string().min(1, "a choice is empty").max(300, "a choice is at most 300 characters"));
/** What the owner can pick from when something is to be decided, and which of it whoever asks would take. */
export const choosing = {
  choices: z.array(choice).max(8, "at most 8 choices").optional(),
  recommended: choice.optional(),
};
/** For choices that came without a question: there is nothing to pick then. */
export const NO_QUESTION = "choices are for a question; there is none";
export const isAChoice = ({ choices = [], recommended }: { choices?: string[]; recommended?: string }): boolean =>
  recommended === undefined || choices.includes(recommended);
export const NO_CHOICE = "recommended has to be one of the choices, word for word";
