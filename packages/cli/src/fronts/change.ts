import type { FrontChangeResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { badArgs } from "../error.ts";
import { operation } from "../operation.ts";
import { fileOf, numberOf, value } from "../options.ts";
import { projectMeant, quoted, under } from "./read.ts";

/** What --steps names. */
function stepsOf(text: string | undefined) {
  if (text === undefined) return undefined;
  const takes = 'It takes a list of steps as JSON: [ { "put": … }, … ]';
  try {
    const steps = JSON.parse(text);
    if (Array.isArray(steps)) return steps;
  } catch (e) {
    throw badArgs(`--steps: this is not JSON (${(e as Error).message}). ${takes}`);
  }
  throw badArgs(`--steps: this is not a list. ${takes}`);
}

const BECAME: Record<FrontChangeResponse["became"], (r: FrontChangeResponse) => string> = {
  counts: ({ change, project, url, marked }) =>
    `Change ${change} of the front of ${project} is in force: ${url}` +
    (marked ? "\nIt was your idea, so it is marked as new there, and the user can take it away. Tell them." : ""),
  waits: ({ change, base, project, because, url }) =>
    `Change ${change} of the front of ${project} waits until the user says yes, as ${because}. Tell them; they look at it and decide at ${url}\n` +
    `Until then the front stays at change ${base}.`,
  withdrawn: ({ change, project, url }) =>
    `Change ${change} of the front of ${project} is taken back and waits no more: ${url}`,
  noted: ({ base, project, url }) =>
    `It is noted that the front of ${project} stays as it is, at change ${base}: ${url}`,
};

/** All that an agent learns of what it did, as it sees no screen. */
function formatChange(r: FrontChangeResponse): string {
  const waits = r.became === "waits";
  return [
    BECAME[r.became](r),
    ...(r.withdrew
      ? [`It takes the place of change ${r.withdrew.change}, which waited until now: ${quoted(r.withdrew.what)}`]
      : []),
    ...under(waits ? "It would change:" : "Changed:", r.changed),
    ...under("Left as it is, since somebody changed it again:", r.stays),
    ...under(waits ? "Then each block shows:" : "Each block shows now:", r.shows),
  ].join("\n");
}

export const change = operation({
  name: "front change",
  command: {
    help: `  artifact front change --base <n> --what <sentence> [--steps <file|-> | --undo <n>] [--asked <words> | --wish <n>]
                      [--why <sentence>] [--project <name>]
                                    Change that screen, as an agent does. --base: the change that you read; --steps: a list of
                                    steps, as JSON; --undo: a change to take back. With neither it is noted that all is well`,
    usage: "front change --base <n> --what <sentence> [--steps <file|-> | --undo <n>]",
    options: {
      project: value,
      base: value,
      steps: value,
      undo: value,
      asked: value,
      wish: value,
      what: value,
      why: value,
    },
    input: ({ options: { project, base, steps, undo, asked, wish, what, why }, usage }) => {
      const read = numberOf(base, "base", 0);
      if (read === undefined || what === undefined) throw usage();
      return {
        project,
        base: read,
        steps: stepsOf(fileOf(steps, "steps")),
        undo: numberOf(undo, "undo"),
        asked,
        wish: numberOf(wish, "wish"),
        what,
        why,
      };
    },
  },
  tool: {
    title: "Change the screen of a project",
    description:
      "Change the front of a project, in the steps that front_read explains: when the user asks for it, for a wish that they left on the site, or when it does not " +
      "fit the project any more. Most projects need nothing. What they asked for counts at once; of your own ideas only a small addition now and then does, and the " +
      "rest waits until they say yes on the site. The answer says what became of it, and what each block shows then.",
    input: (z) => ({
      project: z.string().optional().describe("When it is not the current git repository's"),
      base: z.number().int().min(0).describe("The change that the front was at when you read it"),
      steps: z
        .array(z.looseObject({}))
        .optional()
        .describe(
          'Each is { "put": { "id": … }, "in": <region>, "after": <id> }, { "take_out": <id> }, { "fold": [ … ] } or { "look": { … } }',
        ),
      undo: z.number().int().optional().describe("Instead of steps: the change to take back"),
      asked: z
        .string()
        .optional()
        .describe("The user's own words, when they asked for it. Leave it out for an idea of yours"),
      wish: z.number().int().optional().describe("Instead of asked: the number of the wish that this answers"),
      what: z
        .string()
        .describe(
          "What changes, in one sentence in the user's language; without steps and undo, that nothing needs to",
        ),
      why: z.string().optional().describe("Why, in one sentence. Needed when they did not ask"),
    }),
  },
  run: ({ project, ...change }): Promise<FrontChangeResponse> =>
    signedJson(session(), "POST", "/api/v1/fronts", { ...change, project: projectMeant(project) }),
  text: formatChange,
});
