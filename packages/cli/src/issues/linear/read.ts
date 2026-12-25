import { execFileSync } from "node:child_process";
import { ArtifactError } from "../../error.ts";
import { pause } from "../../pause.ts";

/** Everything a team has at Linear that has a place here. It is only read there. */

interface Named {
  name: string;
}
interface Page<T> {
  nodes: T[];
  pageInfo?: { hasNextPage: boolean; endCursor: string | null };
}
interface Comment {
  id: string;
  body: string;
  quotedText: string | null;
  createdAt: string;
  editedAt: string | null;
  parent: { id: string } | null;
  user: Named | null;
  botActor: Partial<Named> | null;
  externalUser: Named | null;
}
export interface Attachment {
  url: string;
  title: string;
  metadata: Record<string, unknown> | null;
}
/** Another issue there, maybe another team's. */
interface Other {
  id: string;
  team: { key: string };
}
interface Relation {
  type: string;
  relatedIssue: Other;
}
export interface LinearIssue {
  id: string;
  number: number;
  title: string;
  description: string | null;
  priority: number;
  dueDate: string | null;
  estimate: number | null;
  trashed: boolean | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  canceledAt: string | null;
  state: { name: string; type: string };
  labels: Page<Named>;
  creator: Named | null;
  botActor: Partial<Named> | null;
  assignee: Named | null;
  parent: Other | null;
  project: { id: string } | null;
  comments: Page<Comment>;
  attachments: Page<Attachment>;
  relations: Page<Relation>;
}
export interface LinearProject {
  id: string;
  name: string;
  description: string | null;
  content: string | null;
  targetDate: string | null;
  createdAt: string;
  completedAt: string | null;
  canceledAt: string | null;
}
export interface LinearTeam {
  key: string;
  issues: LinearIssue[];
  projects: LinearProject[];
  /** Since when each issue (by number) has had the label that says it waits for a decision. */
  waiting: Map<number, string>;
}

const COMMENTS =
  "nodes { id body quotedText createdAt editedAt parent { id } user { name } botActor { name } externalUser { name } }";
const ATTACHMENTS = "nodes { url title metadata }";
const RELATIONS = "nodes { type relatedIssue { id team { key } } }";
const MORE = "pageInfo { hasNextPage endCursor }";
const ISSUE = `id number title description priority dueDate estimate trashed createdAt updatedAt startedAt completedAt canceledAt state { name type } labels(first: 30) { nodes { name } }
  creator { name } botActor { name } assignee { name } parent { id team { key } } project { id }
  comments(first: 40) { ${COMMENTS} ${MORE} } attachments(first: 30) { ${ATTACHMENTS} ${MORE} } relations(first: 30) { ${RELATIONS} ${MORE} }`;
const PROJECT = "id name description content targetDate createdAt completedAt canceledAt";

/** The key for Linear's API: LINEAR_API_KEY, or the one that the `linear` command keeps. It goes to Linear only. */
export function linearKey(): string {
  const own = process.env["LINEAR_API_KEY"]?.trim();
  if (own) return own;
  try {
    const kept = execFileSync("linear", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    }).trim();
    if (kept) return kept;
  } catch {
    // There is no such command, or it is not logged in.
  }
  throw new ArtifactError(
    "This needs a key for Linear's API: make a personal one in Linear (Settings, Security & access) and put it in LINEAR_API_KEY.",
    "no_linear_key",
  );
}

type Ask = <T>(query: string, variables?: Record<string, unknown>) => Promise<T>;

/** What asks Linear's API with a key, and again when Linear has no time. */
export function asker(key: string): Ask {
  return async <T>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: key },
        body: JSON.stringify({ query, variables }),
      });
      const answer = (await res.json().catch(() => ({}))) as {
        data?: T;
        errors?: { message: string; extensions?: { code?: string } }[];
      };
      if (res.ok && answer.data && !answer.errors?.length) return answer.data;
      const later =
        res.status === 429 || res.status >= 500 || answer.errors?.some((e) => e.extensions?.code === "RATELIMITED");
      if (!later || attempt === 4)
        throw new ArtifactError(
          `Linear says: ${answer.errors?.map((e) => e.message).join("; ") || `${res.status} ${res.statusText}`}`,
          "linear",
        );
      await pause(attempt * 5000);
    }
  };
}

/** What stands on all pages of a list of the team or issue `id`, from `after` on. */
async function everyPage<T, Answer>(
  ask: Ask,
  id: string,
  query: string,
  pageIn: (answer: Answer) => Page<T>,
  { after = null as string | null, read = (_soFar: number) => {} } = {},
): Promise<T[]> {
  const all: T[] = [];
  let next = after;
  do {
    const page = pageIn(await ask<Answer>(query, { id, after: next }));
    all.push(...page.nodes);
    next = page.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
    read(all.length);
  } while (next);
  return all;
}

async function teamNamed(ask: Ask, name: string): Promise<{ id: string; key: string }> {
  const { teams } = await ask<{ teams: Page<{ id: string; key: string }> }>(
    "query { teams(first: 100) { nodes { id key } } }",
  );
  const found = teams.nodes.find((t) => t.key.toUpperCase() === name.toUpperCase());
  if (!found)
    throw new ArtifactError(
      `Linear has no team ${name}; there ${teams.nodes.length === 1 ? "is" : "are"}: ${teams.nodes.map((t) => t.key).join(", ")}.`,
      "no_team",
    );
  return found;
}

async function issuesOf(ask: Ask, team: string, say: (line: string) => void): Promise<LinearIssue[]> {
  const issues = await everyPage(
    ask,
    team,
    `query($id: ID!, $after: String) { issues(first: 40, after: $after, includeArchived: true, filter: { team: { id: { eq: $id } } }) { nodes { ${ISSUE} } ${MORE} } }`,
    (d: { issues: Page<LinearIssue> }) => d.issues,
    { read: (soFar) => say(`${soFar} issues read`) },
  );
  /** Reads the rest of a talk (or of links) longer than what came with the issue. */
  const complete = async <T>(issue: string, name: string, fields: string, { nodes, pageInfo }: Page<T>) => {
    if (!pageInfo?.hasNextPage) return;
    const rest = await everyPage(
      ask,
      issue,
      `query($id: String!, $after: String) { issue(id: $id) { ${name}(first: 100, after: $after) { ${fields} ${MORE} } } }`,
      (d: { issue: Record<string, Page<T>> }) => d.issue[name]!,
      { after: pageInfo.endCursor },
    );
    nodes.push(...rest);
  };
  for (const i of issues) {
    await complete(i.id, "comments", COMMENTS, i.comments);
    await complete(i.id, "attachments", ATTACHMENTS, i.attachments);
    await complete(i.id, "relations", RELATIONS, i.relations);
  }
  return issues;
}

const projectsOf = (ask: Ask, team: string): Promise<LinearProject[]> =>
  everyPage(
    ask,
    team,
    `query($id: String!, $after: String) { team(id: $id) { projects(first: 50, after: $after, includeArchived: true) { nodes { ${PROJECT} } ${MORE} } } }`,
    (d: { team: { projects: Page<LinearProject> } }) => d.team.projects,
  );

/** When each issue that has a label got it last, by the issue's number. */
async function labeledSince(ask: Ask, issues: LinearIssue[], label: string): Promise<Map<number, string>> {
  const has = issues.filter((i) => i.labels.nodes.some((l) => l.name === label));
  if (!has.length) throw new ArtifactError(`No issue has the label "${label}".`, "no_label");
  const since = new Map<number, string>();
  for (const i of has) {
    const { issue } = await ask<{ issue: { history: Page<{ createdAt: string; addedLabels: Named[] | null }> } }>(
      "query($id: String!) { issue(id: $id) { history(first: 100) { nodes { createdAt addedLabels { name } } } } }",
      { id: i.id },
    );
    const added = issue.history.nodes.filter((h) => h.addedLabels?.some((l) => l.name === label));
    const last = added
      .map((h) => h.createdAt)
      .sort()
      .at(-1);
    since.set(i.number, last ?? i.createdAt);
  }
  return since;
}

/** `say` hears how far it is. */
export async function readTeam(
  ask: Ask,
  team: string,
  waitingLabel: string | undefined,
  say: (line: string) => void,
): Promise<LinearTeam> {
  const { id, key } = await teamNamed(ask, team);
  const issues = await issuesOf(ask, id, say);
  const projects = await projectsOf(ask, id);
  const waiting = waitingLabel ? await labeledSince(ask, issues, waitingLabel) : new Map<number, string>();
  return { key, issues, projects, waiting };
}
