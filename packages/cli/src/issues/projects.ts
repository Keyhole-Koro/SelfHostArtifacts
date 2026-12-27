import type { TrackerSummary } from "@rolltop/shared";
import { session, signedJson } from "../client.ts";
import { command } from "../operation.ts";
import { detectProject } from "../project.ts";
import { usage } from "./line.ts";

export async function trackers(): Promise<TrackerSummary[]> {
  return (await signedJson<{ trackers: TrackerSummary[] }>(session(), "GET", "/api/v1/issues/trackers")).trackers;
}

/** The names of projects and keys are the same in capitals and small letters. */
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** When a project keeps no issues: that, and which do. Undefined when it keeps some. */
export function noIssuesIn(project: string, all: TrackerSummary[]): string | undefined {
  if (all.some((t) => same(t.project, project))) return undefined;
  return `The project ${project} keeps no issues.${all.length ? ` These do: ${all.map((t) => `${t.project} (${t.key}, ${t.open} open)`).join(", ")}.` : ""}`;
}

export function formatTracker(t: TrackerSummary): string {
  const open = t.milestones.filter((m) => !m.closed);
  return [
    `${t.project} (${t.key}-…): ${t.open} open${t.deciding ? `, ${t.deciding} waiting for a decision` : ""}  ${t.url}`,
    ...(open.length
      ? [
          `  Milestones: ${open.map((m) => `${m.name} (${m.done}/${m.total}${m.due ? `, due ${m.due}` : ""})`).join("; ")}`,
        ]
      : []),
    ...(t.labels.length ? [`  Labels: ${t.labels.join(", ")}`] : []),
  ].join("\n");
}

export const projects = command({
  name: "issue projects",
  help: "  rolltop issue projects            The projects that keep issues, with their milestones and labels",
  words: [0, Infinity],
  run: async ({ words }) => {
    if (words.length) throw usage("projects");
    return { trackers: await trackers(), here: detectProject() ?? null };
  },
  text: (r) =>
    r.trackers.map(formatTracker).join("\n") ||
    "No project keeps issues yet. `rolltop issue new <title…> --key HAR` starts them.",
});

export const pulse = command({
  name: "issue pulse",
  help: `  rolltop issue pulse               A value that changes with every change of an issue, in any project: a program that shows issues
                                    looks at it again and again, and reads them only when it is another one. With --json
                                    also "w", which changes with the conversations that work on issues (rolltop issue work)`,
  words: [0, Infinity],
  run: async ({ words }) => {
    if (words.length) throw usage("pulse");
    // A site older than 1.0 has no `w`.
    return signedJson<{ v: string; w?: string }>(session(), "GET", "/api/v1/issues/pulse");
  },
  text: ({ v }) => v,
});
