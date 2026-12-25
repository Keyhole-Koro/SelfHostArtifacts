import {
  type IssueImport,
  type IssueImportReport,
  type IssueListResponse,
  type IssueState,
  MAX_ISSUE_FILE_BYTES,
  STATE_NAMES,
} from "@artifact/shared";
import { type Session, session, signedJson } from "../../client.ts";
import { ArtifactError } from "../../error.ts";
import { command } from "../../operation.ts";
import { flag, value } from "../../options.ts";
import { detectProject } from "../../project.ts";
import { usage } from "../line.ts";
import { keepPicture } from "../pictures.ts";
import { differences, inOthers, type Told } from "./compare.ts";
import { type Converted, convert } from "./convert.ts";
import { asker, type LinearTeam, linearKey, readTeam } from "./read.ts";
import { filesOf } from "./text.ts";

/**
 * Issues brought over from Linear (`artifact issue import linear`): with their numbers, times, authors, comments,
 * links and pictures. It only reads there. It can be run again until one stops using Linear: what is here already is
 * brought up to date, but for issues that somebody has changed here since, and for the state of those that a pull request
 * has moved.
 */

interface LinearImport {
  team: string;
  project?: string;
  /** The label that says at Linear that the owner has to decide something: here the issue waits for them instead. */
  waitingLabel?: string;
  /** Read and count, but send nothing. */
  dryRun?: boolean;
  /** Also bring issues up to date that somebody has changed here since. */
  force?: boolean;
}

interface LinearReport extends Told {
  project: string;
  key: string;
  dry_run: boolean;
  issues: number;
  comments: number;
  milestones: number;
  links: number;
  pictures: number;
  waiting: number;
  states: Partial<Record<IssueState, number>>;
  left: string[];
  /** What differs between Linear and here when both are compared at the end. */
  differs: string[];
}

/** What came of sending a team's issues. */
type Brought = { converted: Converted } & Pick<LinearReport, "pictures" | "differs" | keyof Told>;
const nothing = (): Told => ({ kept: [], moved: [], taken: [], elsewhere: [] });

/** Issues in portions that the site takes at once: few enough for the 10 ms that Cloudflare's free plan gives a request, and not much over 200 KB. */
export function portions<T>(items: T[], most = 5, size = 200_000): T[][] {
  const out: T[][] = [];
  let bytes = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    if (!out.length || out.at(-1)!.length >= most || bytes + n > size) {
      out.push([]);
      bytes = 0;
    }
    out.at(-1)!.push(item);
    bytes += n;
  }
  return out;
}

/** Brings a picture that Linear keeps here. Undefined when it is gone, or no picture. */
async function moveFile(url: string, apiKey: string, project: string): Promise<string | undefined> {
  const res = await fetch(url, { headers: { authorization: apiKey } });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_ISSUE_FILE_BYTES) return undefined;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_ISSUE_FILE_BYTES) return undefined;
  const name = new URL(url).pathname.split("/").at(-1)!.slice(0, 200);
  try {
    return await keepPicture(session(), project, name, bytes);
  } catch (e) {
    if (e instanceof ArtifactError && e.code === "bad_picture") return undefined;
    throw e;
  }
}

/** Sends a team's issues with their pictures, and compares what is here then. */
async function bring(
  s: Session,
  team: LinearTeam,
  { project, waitingLabel, force }: LinearImport & { project: string },
  apiKey: string,
  say: (line: string) => void,
): Promise<Brought> {
  const send = (part: Partial<IssueImport>) =>
    signedJson<IssueImportReport>(s, "POST", `/api/v1/issues/import${force ? "?force=1" : ""}`, {
      project,
      key: team.key,
      from: "linear",
      ...part,
    });
  // First, so that the project keeps issues: pictures belong to it. And what is made here from now on gets a number of its own.
  const files = new Map<string, string>();
  const { highest, milestones } = convert(team, files, waitingLabel);
  await send({ highest, milestones });
  for (const url of filesOf(team)) {
    const here = await moveFile(url, apiKey, project);
    if (here) files.set(url, here);
  }
  // Again, now that it is known where the pictures in their texts are.
  const converted = convert(team, files, waitingLabel);
  if (files.size) await send({ milestones: converted.milestones });

  const told = nothing();
  let sent = 0;
  for (const issues of portions(converted.issues)) {
    const { kept, moved = [], taken, elsewhere = [] } = await send({ issues });
    told.kept.push(...kept);
    told.moved.push(...moved);
    told.taken.push(...taken);
    told.elsewhere.push(...elsewhere);
    sent += issues.length;
    say(`${sent} of ${converted.issues.length} issues sent`);
  }
  await send({ relations: converted.relations });

  const all = `/api/v1/issues?project=${encodeURIComponent(project)}&state=all&limit=500`;
  const here = await signedJson<IssueListResponse>(s, "GET", all);
  return { converted, pictures: files.size, ...told, differs: differences(converted, team.key, told, here) };
}

/** What would come of it, when nothing is sent. */
function plan(team: LinearTeam, waitingLabel: string | undefined): Brought {
  const converted = convert(team, new Map(), waitingLabel);
  // The files still lead to Linear only because they were not brought.
  const left = converted.left.filter((l) => !l.includes("https://uploads.linear.app/"));
  return { converted: { ...converted, left }, pictures: filesOf(team).size, ...nothing(), differs: [] };
}

export async function importLinear(o: LinearImport, say: (line: string) => void = () => {}): Promise<LinearReport> {
  const project = o.project ?? detectProject();
  if (!project) throw new ArtifactError("Name the project the issues go into (--project).", "no_project");
  const s = session();
  const apiKey = linearKey();
  const team = await readTeam(asker(apiKey), o.team, o.waitingLabel, say);
  const { converted, ...rest } = o.dryRun
    ? plan(team, o.waitingLabel)
    : await bring(s, team, { ...o, project }, apiKey, say);
  const { issues, milestones, relations, left } = converted;
  const states: LinearReport["states"] = {};
  for (const i of issues) states[i.state] = (states[i.state] ?? 0) + 1;
  return {
    project,
    key: team.key,
    dry_run: o.dryRun === true,
    issues: issues.length,
    comments: issues.reduce((n, i) => n + i.comments.length, 0),
    milestones: milestones.length,
    links: relations.links.length + relations.parents.length,
    pictures: rest.pictures,
    waiting: issues.filter((i) => i.decision_at).length,
    states,
    kept: rest.kept,
    moved: rest.moved,
    taken: rest.taken,
    elsewhere: rest.elsewhere,
    left,
    differs: rest.differs,
  };
}

export function formatLinear(r: LinearReport): string {
  const states = Object.entries(r.states).map(([s, n]) => `${n} ${STATE_NAMES[s as IssueState]}`);
  return [
    `${r.dry_run ? "There are" : "Brought over"}: ${r.issues} issues (${states.join(", ")}) with ${r.comments} comments, ${r.links} links, ${r.milestones} milestones and ${r.pictures} pictures, as ${r.key}-… of ${r.project}.${r.waiting ? ` ${r.waiting} wait for a decision.` : ""}`,
    ...(r.kept.length
      ? [
          `Changed here since they were brought, so left as they are (--force brings them up to date all the same): ${r.kept.join(", ")}`,
        ]
      : []),
    ...(r.moved.length
      ? [`Moved here by pull requests, so they stay in the state that they have: ${r.moved.join(", ")}`]
      : []),
    ...(r.taken.length ? [`Not brought, because another issue has their key here: ${r.taken.join(", ")}`] : []),
    ...elsewhere(r),
    ...(r.left.length ? ["What does not come along:", ...r.left.map((l) => `  ${l}`)] : []),
    ...(r.dry_run
      ? ["Nothing was sent. Without --dry-run it is."]
      : r.differs.length
        ? ["Compared with Linear, these differ:", ...r.differs.map((d) => `  ${d}`)]
        : [
            "Compared with Linear: every issue is here, with the same title, state, labels, links and number of comments.",
          ]),
  ].join("\n");
}

function elsewhere(r: LinearReport): string[] {
  const names = (some: Told["elsewhere"]) => some.map(({ key, here }) => `${key} is ${here}`).join(", ");
  const others = inOthers(r.key, r);
  const own = r.elsewhere.filter((one) => !others.includes(one));
  return [
    ...(own.length ? [`Here under another number, which they keep: ${names(own)}`] : []),
    ...(others.length ? [`Not brought, because they are in another project here: ${names(others)}`] : []),
  ];
}

export const importIssues = command({
  name: "issue import",
  help: `  artifact issue import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]
                                    Bring a team's issues over from Linear with numbers, comments, links and pictures; it only reads there
                                    (LINEAR_API_KEY, or the linear command's key). Run it again to bring them up to date.
                                    --waiting-label: the label that says there that you have to decide something`,
  words: [0, Infinity],
  options: { team: value, project: value, "waiting-label": value, "dry-run": flag, force: flag },
  run: async ({ words, options: { team, project, "waiting-label": waitingLabel, "dry-run": dryRun, force } }) => {
    if (words.length !== 1 || words[0] !== "linear" || !team)
      throw usage("import linear --team <KEY> [--project <name>] [--waiting-label <l>] [--dry-run] [--force]");
    return importLinear({ team, project, waitingLabel, dryRun, force }, (line) => console.error(line));
  },
  text: formatLinear,
  failed: (r) => r.differs.length > 0 || r.taken.length > 0 || inOthers(r.key, r).length > 0,
});
