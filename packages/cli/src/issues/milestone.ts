import type { MilestoneInput } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError, badArgs } from "../error.ts";
import { operation } from "../operation.ts";
import { flag, value } from "../options.ts";
import { detectProject } from "../project.ts";
import { BODY, bodyOf, given, orNone, usage } from "./line.ts";

interface Milestone {
  project: string;
  name: string;
  due: string | null;
  closed: boolean;
  created: boolean;
}

export const milestone = operation({
  name: "issue milestone",
  command: {
    help: "  artifact issue milestone <name> [--project <name>] [--rename <n>] [--body … | --body-file …] [--due <2027-01-31>|none] [--closed | --reopen]",
    words: [0, Infinity],
    options: { project: value, rename: value, ...BODY, due: value, closed: flag, reopen: flag },
    input: ({ words, options: o }) => {
      const name = words.join(" ").trim();
      if (!name) throw usage("milestone <name>");
      if (o.closed && o.reopen) throw badArgs("Give --closed or --reopen, not both.");
      return given({
        name,
        project: o.project,
        rename: o.rename,
        body: bodyOf(o),
        due: orNone(o.due),
        closed: o.closed ? true : o.reopen ? false : undefined,
      });
    },
  },
  tool: {
    title: "Make or change a milestone",
    description:
      "A milestone groups a project's issues under an aim, and perhaps a day. Make one before you put issues in it; closed when it is reached or given up.",
    input: (z) => ({
      name: z.string(),
      project: z.string().optional().describe("When it is not the current git repository's"),
      rename: z.string().optional(),
      body: z.string().optional().describe("What it is for, in Markdown"),
      due: z.string().nullable().optional().describe("A day: 2027-01-31"),
      closed: z.boolean().optional(),
    }),
  },
  run: (change): Promise<Milestone> => {
    const project = change.project ?? detectProject();
    if (!project) throw new ArtifactError("Name the milestone's project.", "no_project");
    const asked: MilestoneInput = { ...change, project };
    return signedJson(session(), "POST", "/api/v1/issues/milestones", asked);
  },
  text: (m) =>
    `${m.created ? "Made" : "Now"}: the milestone "${m.name}" of ${m.project}${m.due ? `, due ${m.due}` : ""}${m.closed ? ", closed" : ""}.`,
});
