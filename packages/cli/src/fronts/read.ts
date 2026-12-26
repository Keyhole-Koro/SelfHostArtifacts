import {
  type FrontChangeSummary,
  type FrontCounts,
  type FrontResponse,
  REGIONS,
  STANDARD_IS_FOR,
} from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { localMinute, plural } from "../format.ts";
import { command, tool } from "../operation.ts";
import { flag, value } from "../options.ts";
import { detectProject } from "../project.ts";
import { writtenBy } from "../words.ts";

/** The project whose front is meant: that of the git repository in which this runs, unless another one is named. */
export function projectMeant(named = detectProject()): string {
  if (named) return named;
  throw new ArtifactError("Name the project: this is not a git repository with one.", "no_project");
}

const readFront = (project?: string): Promise<FrontResponse> =>
  signedJson(session(), "GET", `/api/v1/fronts?project=${encodeURIComponent(projectMeant(project))}`);

/** What somebody wrote, in one line, so that nothing in it looks like ours. */
export const quoted = (text: string): string => JSON.stringify(text);

/** Lines under a heading, moved in; nothing when there are none. */
export const under = (heading: string, lines: readonly string[] = []): string[] =>
  lines.length ? ["", heading, ...lines.map((line) => `  ${line}`)] : [];

const amount = ({ pages, issues, waiting }: FrontCounts): string =>
  `${plural(pages, "page")}, ${plural(issues, "open issue")} (${waiting || "none"} waiting for the user)`;

/** The front of a project in words, as an agent sees no screen. The headings are the words that the guide goes by. */
function formatFront(r: FrontResponse): string {
  const blocks = REGIONS.flatMap((region) => r.shape.frame[region] ?? []);
  const { look, folded } = r.shape;
  return [
    `The front of ${r.project}: ${r.url}`,
    r.change
      ? `It is at change ${r.change}, the "base" of yours.`
      : `It is the standard front for ${STANDARD_IS_FOR[r.standard]}, which nobody has changed: the "base" of yours is 0.`,
    `In the project now: ${amount(r.now)}.${r.at_last_change ? ` At the last change: ${amount(r.at_last_change)}.` : ""}`,
    ...(r.about ? [`What the project is about, in the user's words: ${quoted(r.about)}`] : []),
    ...under(
      "Wishes, which the user left on the site for you:",
      r.wishes.map(({ wish, text, since }) => `wish ${wish}, ${localMinute(since)}: ${quoted(text)}`),
    ),
    ...under("Blocks, and what each shows now:", [
      ...r.shows.flatMap((says, i) => [says, `  ${JSON.stringify(blocks[i])}`]),
      ...(folded ? [`folded at first: ${folded.join(" and ")}`] : []),
      ...(look ? [`the project is known by ${JSON.stringify(look)}`] : []),
    ]),
    ...under("Wrong:", r.wrong),
    ...under("Hint:", r.hint && [r.hint.say, `steps: ${JSON.stringify(r.hint.steps)}`]),
    ...under("History, the newest first:", r.history.map(tellChange)),
  ].join("\n");
}

const BECAME: Record<FrontChangeSummary["state"], string> = {
  counts: "",
  waits: "waits for the user's yes",
  turned_down: "the user turned it down",
  lapsed: "nobody answered while it waited",
  withdrawn: "taken back while it waited",
  looked: "nothing was changed",
};

function tellChange({ change, state, what, why, asked, answer, undoes, by, by_agent, at }: FrontChangeSummary): string {
  const more = [
    BECAME[state],
    undoes && `takes back change ${undoes}`,
    asked && `the user had asked: ${quoted(asked)}`,
    why && `why: ${quoted(why)}`,
    answer && `the user's answer: ${quoted(answer)}`,
  ].filter(Boolean);
  const who = by_agent ? writtenBy({ author: by, by_agent }) : "the user, by hand";
  return `${change}, ${localMinute(at)}, by ${who}: ${quoted(what)}${more.length ? ` (${more.join("; ")})` : ""}`;
}

export const read = {
  command: command({
    name: "front read",
    help: `  artifact front read [--project <name>] [--guide]
                                    The front of this git repository's project, which is its first screen: what stands there,
                                    what you wished for, and what was changed; --guide: how an agent judges and changes it`,
    options: { project: value, guide: flag },
    run: ({ options: { project } }) => readFront(project),
    text: (r, { options: { guide } }) =>
      `${formatFront(r)}\n\n${guide ? r.guide : "How to judge and change it: artifact front read --guide"}`,
  }),

  tool: tool({
    name: "front_read",
    title: "Read the front of a project",
    description:
      "The front of a project: what the user sees first when they open it on the site. It says which blocks stand there and what each shows now, what the user " +
      "wrote there for you, and what was changed before and why; with the first call also how to judge and change it. Read it before front_change.",
    annotations: { readOnlyHint: true },
    input: (z) => ({
      project: z.string().optional().describe("When it is not the current git repository's"),
      guide: z.boolean().optional().describe("The guide comes with the first call; true gives it again"),
    }),
    run: async ({ project, guide }, agent) => {
      const r = await readFront(project);
      const isKnown = agent.knowsFronts && !guide;
      agent.knowsFronts = true;
      return `${formatFront(r)}\n\n${
        isKnown ? "Your first front_read told you how to judge and change it; guide: true tells it again." : r.guide
      }`;
    },
  }),
};
