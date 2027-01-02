/**
 * What the pull requests of an issue change, for the owner to look at where they receive it. GitHub is asked for it at that
 * moment, with a token that can only read (GITHUB_READ_TOKEN). The site keeps no code: what GitHub says stays for two
 * minutes in the cache of the data centre, so that what was read ahead is there at the press.
 */
import { run, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { maySecret } from "./may-secret.ts";
import type { RefRow } from "./rows.ts";

/** A pull request as it is linked with an issue. */
export type PullRef = Pick<RefRow, "url" | "title" | "state" | "head" | "files" | "additions" | "deletions">;

export interface ChangedFile {
  path: string;
  /** Where it was before, if it was moved. */
  from?: string;
  is: "added" | "removed" | "renamed" | "modified";
  additions: number;
  deletions: number;
  /** What is other in it, as GitHub writes that. Without it there is nothing to show, for this reason. */
  patch?: string;
  without?: "secret" | "moved" | "no_text" | "too_long";
}

/** What a pull request changes: some of its files, and how much it is in all. */
export interface Diff {
  /** The commit that this is the state of. */
  head: string;
  files: number;
  additions: number;
  deletions: number;
  page: number;
  pages: number;
  changed: ChangedFile[];
}

/** Why there is none: what the reader can do about it is another thing each time. */
export type WhyNot = "no_token" | "bad_token" | "not_open" | "too_often" | "too_much" | "no_answer";

class Unread extends Error {
  readonly why: WhyNot;
  constructor(why: WhyNot) {
    super(why);
    this.why = why;
  }
}

/** So many files are read at once. A request has 10 ms on the free plan, and 100 files take most of that. */
export const PAGE_FILES = 30;
/** GitHub tells of no more. */
const MOST_FILES = 3000;
/** More text than this takes longer to take apart than a request has. */
const MOST_TEXT = 1_500_000;
const API = "https://api.github.com/repos/";
const PATIENCE = 8000;
const KEPT_SECONDS = 120;
/** So many pull requests of an issue are read before somebody asks for them. */
const AHEAD = 3;

/** Where the pull request is on GitHub. Undefined: it is on another server, for which there is no token. */
function onGitHub(url: string): string | undefined {
  const [, owner, repo, number] = /^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/pull\/(\d+)$/i.exec(url) ?? [];
  return repo && !/^\.+$/.test(repo) ? `${owner}/${repo}/pulls/${number}` : undefined;
}
export const isReadable = ({ url }: Pick<PullRef, "url">): boolean => onGitHub(url) !== undefined;

function whyNot({ status, headers }: Response): WhyNot {
  if (status === 401) return "bad_token";
  if (status === 429 || (status === 403 && headers.get("x-ratelimit-remaining") === "0")) return "too_often";
  // Of a private repository that the token does not open GitHub says that there is none.
  return status === 403 || status === 404 ? "not_open" : "no_answer";
}

/** Asks GitHub about a pull request; `what` comes after its address. What was pushed to it makes another question. */
async function ask({ env, config, later }: Work, { url, head }: PullRef, what = ""): Promise<string> {
  const token = env.GITHUB_READ_TOKEN?.trim();
  if (!token) throw new Unread("no_token");
  const where = `${onGitHub(url)}${what}`;
  const key = `${config.origin}/diffs/${head ?? "newest"}/${where}`;
  const cache = await caches.open("diffs");
  const kept = await cache.match(key);
  if (kept) return kept.text();
  try {
    const answer = await fetch(API + where, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "codesk",
      },
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (!answer.ok) throw new Unread(whyNot(answer));
    const text = await answer.text();
    const headers = { "cache-control": `max-age=${KEPT_SECONDS}` };
    later("keep what GitHub said", () => cache.put(key, new Response(text, { headers })));
    return text;
  } catch (e) {
    throw e instanceof Unread ? e : new Unread("no_answer");
  }
}

interface RawPull {
  head: { sha: string };
  changed_files: number;
  additions: number;
  deletions: number;
}
interface RawFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

const askHowMuch = async (work: Work, pull: PullRef): Promise<RawPull> => {
  const said = JSON.parse(await ask(work, pull)) as RawPull;
  const { changed_files, additions, deletions } = said;
  if (pull.files !== changed_files || pull.additions !== additions || pull.deletions !== deletions)
    work.later("note how much a pull request changes", () =>
      run(
        work.db,
        sql`update issue_refs set files = ${changed_files}, additions = ${additions}, deletions = ${deletions}
          where url = ${pull.url} and kind = 'pull'`,
      ),
    );
  return said;
};
const askFiles = (work: Work, pull: PullRef, page: number): Promise<string> =>
  ask(work, pull, `/files?per_page=${PAGE_FILES}&page=${page}`);

/** What a pull request changes, or why that cannot be shown here. */
export async function readDiff(work: Work, pull: PullRef, page = 1): Promise<Diff | WhyNot> {
  try {
    const [about, files] = await Promise.all([askHowMuch(work, pull), askFiles(work, pull, page)]);
    if (files.length > MOST_TEXT) return "too_much";
    return {
      head: about.head.sha,
      files: about.changed_files,
      additions: about.additions,
      deletions: about.deletions,
      page,
      pages: Math.max(1, Math.ceil(Math.min(about.changed_files, MOST_FILES) / PAGE_FILES)),
      changed: (JSON.parse(files) as RawFile[]).map(changedFile),
    };
  } catch (e) {
    if (e instanceof Unread) return e.why;
    throw e;
  }
}

/** Reads what the owner is likely to look at next, once the issue is before them. If that does not work, nobody waits for it. */
export function readAhead(work: Work, pulls: readonly PullRef[]): void {
  if (!work.env.GITHUB_READ_TOKEN?.trim()) return;
  const next = pulls.filter((pull) => pull.state !== "closed" && isReadable(pull)).slice(0, AHEAD);
  for (const pull of next)
    work.later("read a pull request ahead", () => Promise.all([askHowMuch(work, pull), askFiles(work, pull, 1)]));
}

const IS: Record<string, ChangedFile["is"]> = { added: "added", removed: "removed", renamed: "renamed" };

function changedFile({ filename, previous_filename: from, status, additions, deletions, patch }: RawFile): ChangedFile {
  const file: ChangedFile = {
    path: filename,
    ...(from && { from }),
    is: IS[status] ?? "modified",
    additions,
    deletions,
  };
  if (maySecret(filename) || (from && maySecret(from))) return { ...file, without: "secret" };
  if (patch) return { ...file, patch };
  // GitHub leaves out what is too long, and has nothing to say of pictures and the like.
  if (additions + deletions > 0) return { ...file, without: "too_long" };
  return { ...file, without: status === "renamed" ? "moved" : "no_text" };
}

// --- Taken apart, line by line ---

/** A line that stays, goes or comes, with its number: of one that goes, that which it had. */
export interface PatchLine {
  is: "stays" | "goes" | "comes";
  n: number;
  text: string;
}
/** A passage in which something is other. `in`: the function or heading that it is in, as git has found it. */
export interface Passage {
  in: string;
  lines: PatchLine[];
  /** The file ends there without the end of a line, before or after. */
  endsBare: boolean;
}

export function passagesOf(patch: string): Passage[] {
  const all: Passage[] = [];
  let [was, is] = [0, 0];
  for (const line of patch.split("\n")) {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (at) {
      [was, is] = [Number(at[1]), Number(at[2])];
      all.push({ in: at[3]!, lines: [], endsBare: false });
      continue;
    }
    const passage = all.at(-1);
    if (!passage) continue;
    const text = line.slice(1);
    if (line[0] === "+") passage.lines.push({ is: "comes", n: is++, text });
    else if (line[0] === "-") passage.lines.push({ is: "goes", n: was++, text });
    else if (line[0] === "\\") passage.endsBare = true;
    else {
      passage.lines.push({ is: "stays", n: is++, text });
      was++;
    }
  }
  return all;
}
