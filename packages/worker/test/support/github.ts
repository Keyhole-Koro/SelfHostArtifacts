/** What stands in the place of GitHub where it is asked about pull requests (src/issues/diffs.ts). */
import { afterAll, beforeAll } from "@codesk/testing";

/** A file as GitHub tells of it. */
export interface FileThere {
  filename: string;
  previous_filename?: string;
  status?: string;
  patch?: string;
  /** Where the patch does not tell them. */
  additions?: number;
  deletions?: number;
}
export interface PullThere {
  head?: string;
  files: FileThere[];
}

/** The pull requests that are there, by their address in the API: "o/app/pulls/7". */
export const there = new Map<string, PullThere>();
/** What it is asked, and with which token. */
export const asked: { what: string; token: string | null }[] = [];
/** What it answers instead of that. */
export const github: { says?: () => Response | Promise<Response> } = {};

const API = "https://api.github.com/repos/";
const signs = (patch: string | undefined, sign: string) =>
  (patch ?? "").split("\n").filter((line) => line.startsWith(sign)).length;
const counted = (file: FileThere) => ({
  status: "modified",
  additions: signs(file.patch, "+"),
  deletions: signs(file.patch, "-"),
  ...file,
});

function answer(address: string, init: RequestInit | undefined): Response | Promise<Response> {
  const { pathname, searchParams } = new URL(address);
  const what = pathname.slice("/repos/".length);
  asked.push({ what: what + new URL(address).search, token: new Headers(init?.headers).get("authorization") });
  if (github.says) return github.says();
  const pull = there.get(what.replace(/\/files$/, ""));
  if (!pull) return Response.json({ message: "Not Found" }, { status: 404 });
  const files = pull.files.map(counted);
  const sum = (of: "additions" | "deletions") => files.reduce((all, file) => all + file[of], 0);
  if (!what.endsWith("/files"))
    return Response.json({
      head: { sha: pull.head ?? "c".repeat(40) },
      changed_files: files.length,
      additions: sum("additions"),
      deletions: sum("deletions"),
    });
  const [size, page] = [Number(searchParams.get("per_page")), Number(searchParams.get("page"))];
  return Response.json(files.slice((page - 1) * size, page * size));
}

/** For a file of tests: from its beginning on, until its end. */
export function standInForGitHub(): void {
  const real = globalThis.fetch;
  beforeAll(() => {
    globalThis.fetch = async (address, init) =>
      String(address).startsWith(API) ? answer(String(address), init) : real(address, init);
  });
  afterAll(() => {
    globalThis.fetch = real;
  });
}
