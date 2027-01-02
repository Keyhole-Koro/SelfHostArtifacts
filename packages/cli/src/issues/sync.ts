import { type IssueState, type Pull, type PullRelation, STATE_NAMES } from "@codesk/shared";
import { session, signedJson } from "../client.ts";
import { plural } from "../format.ts";
import { command } from "../operation.ts";
import { numberOf, value } from "../options.ts";
import { gh } from "./github.ts";
import { usage } from "./line.ts";

interface SyncResult {
  repo: string;
  read: number;
  pulls: { url: string; issues: { key: string; state: IssueState; relation: PullRelation }[] }[];
}

/** A pull request as `gh` tells of it. */
interface GhPull {
  url: string;
  title: string;
  body: string;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  isCrossRepository: boolean;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  updatedAt: string;
  changedFiles: number;
  additions: number;
  deletions: number;
  author?: { login?: string };
}
const FIELDS =
  "url,title,body,headRefName,headRefOid,baseRefName,state,isDraft,isCrossRepository,createdAt,mergedAt,closedAt,updatedAt,changedFiles,additions,deletions,author";

export function pullOf(p: GhPull, defaultBranch: string): Pull {
  return {
    url: p.url,
    title: p.title.slice(0, 1000),
    body: p.body.slice(0, 300_000),
    branch: p.headRefName,
    state: p.state === "MERGED" ? "merged" : p.state === "CLOSED" ? "closed" : p.isDraft ? "draft" : "open",
    at: p.updatedAt,
    since: p.mergedAt ?? p.closedAt ?? p.createdAt,
    into_default: p.baseRefName === defaultBranch,
    head: p.headRefOid,
    files: p.changedFiles,
    additions: p.additions,
    deletions: p.deletions,
    ...(p.author?.login ? { by: p.author.login } : {}),
  };
}

/** Tells the site of a repository's latest pull requests: for repositories whose webhook is not set up, or was missed. */
async function syncPulls(repo: string | undefined, limit = 50): Promise<SyncResult> {
  const about = JSON.parse(
    gh(["repo", "view", ...(repo ? [repo] : []), "--json", "nameWithOwner,defaultBranchRef"]),
  ) as { nameWithOwner: string; defaultBranchRef: { name: string } };
  const latest = ["--state", "all", "--limit", String(limit)];
  const list = JSON.parse(gh(["pr", "list", "-R", about.nameWithOwner, ...latest, "--json", FIELDS])) as GhPull[];
  // Anybody can open one from a fork, so what those say moves nothing. Oldest first, so that the history tells it in order.
  const pulls = list
    .filter((p) => !p.isCrossRepository)
    .map((p) => pullOf(p, about.defaultBranchRef.name))
    .sort((a, b) => a.at!.localeCompare(b.at!));
  const out: SyncResult = { repo: about.nameWithOwner, read: pulls.length, pulls: [] };
  const s = session();
  for (let i = 0; i < pulls.length; i += 5) {
    const portion = { pulls: pulls.slice(i, i + 5) };
    const r = await signedJson<{ pulls: SyncResult["pulls"] }>(s, "POST", "/api/v1/issues/pulls", portion);
    out.pulls.push(...r.pulls.filter((p) => p.issues.length));
  }
  return out;
}

export const sync = command({
  name: "issue sync",
  help: `  codesk issue sync [--repo <owner/name>] [--limit n]
                                    Take in what gh says about a repository's latest pull requests: for one that is not connected`,
  words: [0, Infinity],
  options: { repo: value, limit: value },
  run: async ({ words, options: { repo, limit } }) => {
    if (words.length) throw usage("sync [--repo <owner/name>] [--limit n]");
    return syncPulls(repo, numberOf(limit, "limit"));
  },
  text: (r) =>
    [
      `Read ${plural(r.read, "pull request")} of ${r.repo}; belonging to issues: ${r.pulls.length}.`,
      ...r.pulls.map((p) => `${p.url}  ${p.issues.map((i) => `${i.key} [${STATE_NAMES[i.state]}]`).join(", ")}`),
    ].join("\n"),
});
