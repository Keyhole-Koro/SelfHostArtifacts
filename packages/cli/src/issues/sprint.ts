import { issueRef, type SprintPlanResponse, type SprintsResponse, type SprintView } from "@codesk/shared";
import { session, signedJson } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { localMinute } from "../format.ts";
import { type Command, command, type Tool, tool } from "../operation.ts";
import { value } from "../options.ts";
import { detectProject } from "../project.ts";
import { issueLine, USER } from "./format.ts";
import { key } from "./input.ts";
import { keyOf } from "./issue.ts";
import { trackers } from "./projects.ts";

/**
 * Sprints: what a project does now, and what is planned next. An agent proposes the goal of the next one and what goes in.
 * There is no command and no tool that starts one, since only the owner does, on the site.
 */

interface Plan {
  project?: string | undefined;
  goal?: string | undefined;
  add?: { issue: string; why?: string | undefined }[] | undefined;
}

/** The project that is meant: by name, that of the first issue, or that of the git repository this runs in. */
async function projectOf({ project, add = [] }: Plan): Promise<string> {
  const named = add[0] && issueRef(add[0].issue)?.key;
  const found =
    project ?? (named ? (await trackers()).find((tracker) => tracker.key === named)?.project : detectProject());
  if (found) return found;
  if (named) throw new CommandError(`No project has issues that begin with ${named}.`, "bad_issue");
  throw new CommandError("This is no git repository, so say of which project: --project <name>.", "no_project");
}

const read = async (project?: string): Promise<SprintsResponse> => {
  const p = new URLSearchParams({ project: await projectOf({ project }) });
  return signedJson(session(), "GET", `/api/v1/sprints?${p}`);
};

const propose = async (plan: Plan): Promise<SprintPlanResponse> => {
  const add = await Promise.all((plan.add ?? []).map(async ({ issue, why }) => ({ key: await keyOf(issue), why })));
  const project = await projectOf(plan);
  return signedJson(session(), "POST", "/api/v1/sprints/plan", {
    project,
    goal: plan.goal,
    add: add.length ? add : undefined,
  });
};

/** The issues of a sprint, in their order. That each is in it needs no words here. */
const lines = ({ issues }: SprintView, who: string): string[] =>
  issues.length
    ? issues.map((issue, i) => {
        const why = issue.sprint?.why;
        return `${i + 1}. ${issueLine({ ...issue, sprint: null }, who)}${why ? ` — ${why}` : ""}`;
      })
    : ["No issue is in it yet."];

const goalOf = ({ goal, ideas }: SprintView): string => {
  if (goal) return `Goal: ${goal}`;
  return ideas.length
    ? `No goal yet. Proposed: ${ideas.map((idea) => JSON.stringify(idea)).join(", ")}`
    : "No goal yet.";
};

/** What is planned. Whoever reads it learns that it waits for the owner. */
function plannedNext({ planned }: Pick<SprintsResponse, "planned">, who: string): string[] {
  if (!planned) return ["Nothing is planned for the next one."];
  const starts = who === "you" ? "You start it there." : `Only ${who} starts it, there.`;
  return [`Planned next: sprint ${planned.n}. ${goalOf(planned)}`, ...lines(planned, who), `${planned.url}  ${starts}`];
}

function told({ project, running, planned, candidates }: SprintsResponse, who = "you"): string {
  const now = running
    ? [
        `${project} is in sprint ${running.n}, since ${localMinute(running.started_at!)}. ${goalOf(running)}`,
        ...lines(running, who),
        running.url,
      ]
    : [`No sprint of ${project} runs.`];
  const others = candidates.length
    ? ["What could go in, first what was put by for it:", ...candidates.map((issue) => issueLine(issue, who))]
    : [];
  return [now, plannedNext({ planned }, who), others]
    .filter((part) => part.length)
    .map((part) => part.join("\n"))
    .join("\n\n");
}

/** What came of a proposal: what the site says of it, and the plan as it is now. */
const proposed = ({ notes, planned }: SprintPlanResponse, who = "you"): string =>
  [...notes, ...plannedNext({ planned }, who)].join("\n");

const sprint = command({
  name: "sprint",
  help: `  codesk sprint [--project <name>]  What this git repository's project does now, what is planned next, and what could go in`,
  words: [0, Infinity],
  options: { project: value },
  run: async ({ words, options }) => {
    if (words.length)
      throw badArgs(
        `There is no "codesk sprint ${words[0]!.slice(0, 40)}": it is codesk sprint, sprint add or sprint goal. The owner starts one on the site.`,
      );
    return read(options.project);
  },
  text: (r) => told(r),
});

const add = command({
  name: "sprint add",
  help: `  codesk sprint add <key> [<why…>]  Puts an issue at the end of the plan for the next sprint, with why now in a few words`,
  usage: "sprint add <key> [<why…>]",
  words: [1, Infinity],
  run: ({ words: [issue, ...why] }) => propose({ add: [{ issue, why: why.join(" ").trim() || undefined }] }),
  text: (r) => proposed(r),
});

const goal = command({
  name: "sprint goal",
  help: `  codesk sprint goal <text…> [--project <name>]
                                    Proposes what is different once the next sprint is over, in one sentence`,
  usage: "sprint goal <text…>",
  words: [1, Infinity],
  options: { project: value },
  run: ({ words, options }) => propose({ project: options.project, goal: words.join(" ") }),
  text: (r) => proposed(r),
});

const readTool = tool({
  name: "sprint_read",
  title: "Read the sprints of a project",
  description:
    "What a project does now (its sprint: a goal, and issues in the order in which they are taken up), what is planned for the next one, and which issues could go in. " +
    "Read it before you propose anything for the next sprint, or when you are asked how far things are.",
  annotations: { readOnlyHint: true },
  input: (z) => ({
    project: z.string().optional().describe("When it is not the current git repository's"),
  }),
  run: async ({ project }) => told(await read(project), USER),
});

const planTool = tool({
  name: "sprint_plan",
  title: "Propose what the next sprint is about",
  description:
    "Proposes the goal of the next sprint, and issues that lead to it. The user changes the order, takes out what they do not want, and starts it on the site: nothing is begun before that. " +
    "Few issues that one can finish, in the order in which you would do them, each with why it is to be done now.",
  input: (z) => ({
    project: z.string().optional().describe("When it is not the current git repository's"),
    goal: z
      .string()
      .optional()
      .describe("What is different for whoever uses it once the sprint is over, in one sentence; not a list of tasks"),
    add: z
      .array(
        z.strictObject({
          issue: key(z),
          why: z.string().optional().describe("Why now, in a few words: what it leads to, or what happens without it"),
        }),
      )
      .optional(),
  }),
  run: async (plan) => proposed(await propose(plan), USER),
});

export const SPRINT_COMMANDS: readonly Command[] = [sprint, add, goal];
export const SPRINT_TOOLS: readonly Tool[] = [readTool, planTool];
