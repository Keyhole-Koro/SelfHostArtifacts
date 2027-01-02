/**
 * The page that a workflow on GitHub writes about what another run has found, such as what a hole in a library means for
 * the project. It stands with the issue of that run. The owner has said yes to the workflow (run-rules.ts), and GitHub
 * says which run is asking (core/github-token.ts), so there is no secret to keep.
 *
 * An issue says only what GitHub itself has set, as agents change code by what they read there (runs.ts). What a page says
 * may be from an AI that has read words of strangers. So none of it gets into the issue, not even as the name of the page,
 * and a run can write this one page and no other, of words, tables, code and links to places that the owner has allowed.
 */
import type { RunPage } from "@codesk/shared";
import { runNamed, titleSchema } from "@codesk/shared";
import type { RunIdentity } from "../core/github-token.ts";
import { Refusal } from "../core/refusal.ts";
import { first, run, sql } from "../core/sql.ts";
import { shortened } from "../core/text.ts";
import type { Work } from "../core/work.ts";
import { storeText } from "../pages/blobs.ts";
import { MARKDOWN, saidInMarkdown } from "../pages/editing.ts";
import { ownersAlone } from "../pages/owners.ts";
import { type Beside, createPage, type Made, saveVersion } from "../pages/publish.ts";
import { getPage, getVersion, madeByRun, runsDevice } from "../pages/store.ts";
import { notPlain } from "../render/plain.ts";
import { onGitHub } from "./history.ts";
import { addRefs } from "./refs.ts";
import { type IssueRow, keyOf } from "./rows.ts";
import { pageOfRule, pageRulesFor, type RunRuleRow } from "./run-rules.ts";
import { keyOfRun, STARTS } from "./runs.ts";
import { issueById } from "./store.ts";

const ENTRY = "index.md";
/** What a run sends at most. The pages that there are have a tenth of that. */
export const MAX_PAGE_BYTES = 100_000;

interface RunRow {
  project: string;
  run: string;
  issue_id: string;
  page: string | null;
  repo_id: string | null;
  branch: string | null;
}

/** A page for the issue of a run, by the rule that allows it. */
interface Wanted {
  rule: RunRuleRow;
  row: RunRow;
}

/** The run that the page is about: GitHub has told of it, and it has an issue. */
async function wantedBy({ db }: Work, who: RunIdentity, name: string): Promise<Wanted> {
  // "harbor/boat/.github/workflows/explain.yml@refs/heads/main": of the repository itself, and as it is on that branch.
  const [start, end] = [`${who.repository}/`, `@${who.ref}`];
  const isItsOwn = who.workflow_ref.startsWith(start) && who.workflow_ref.endsWith(end);
  const workflow = isItsOwn ? who.workflow_ref.slice(start.length, -end.length) : "";
  const rules = workflow ? await pageRulesFor(db, who.repository, workflow) : [];
  if (!rules.length)
    throw new Refusal(
      403,
      "not_allowed",
      `The owner has not allowed ${workflow || "this workflow"} of ${who.repository} to write pages. Ask with: codesk issue connect --workflow … --page … --page-by …`,
    );
  for (const rule of rules) {
    const named = runNamed(rule.run_name, name);
    const row =
      named &&
      (await first<RunRow>(
        db,
        sql`select * from issue_runs where project = ${rule.project} and run = ${keyOfRun(rule, named)}`,
      ));
    if (row) return { rule, row };
  }
  throw new Refusal(
    404,
    "no_issue",
    "There is no issue of a run with this name. GitHub may not have told of it yet: try again in a minute.",
  );
}

/** As with the runs that make issues: only what whoever may write to the repository has started, on its default branch. */
function checkRun(who: RunIdentity, { repo_id, branch }: RunRow): void {
  if (!STARTS.includes(who.event_name))
    throw new Refusal(403, "not_allowed", `A run that was started by ${who.event_name.slice(0, 40)} writes no page.`);
  // The names are from the token and the rule. Only the numbers tell a repository from a later one of the same name.
  if (!repo_id || repo_id !== who.repository_id)
    throw new Refusal(403, "not_allowed", "This is not the repository that the issue came from.");
  if (!branch || who.ref !== `refs/heads/${branch}`)
    throw new Refusal(403, "not_allowed", `Only a run on the branch ${branch ?? "that is the default"} writes pages.`);
}

/** Takes the page that a run has sent: the first time it is a new one, and then the next version of that. */
export async function takeRunPage(work: Work, who: RunIdentity, { run: name, markdown }: RunPage) {
  const { rule, row } = await wantedBy(work, who, name);
  checkRun(who, row);
  const { title, hosts, workflow } = pageOfRule(rule)!;
  const wrong = notPlain(markdown, hosts);
  if (wrong.length)
    throw new Refusal(
      400,
      "not_plain",
      `A page from a run has words, tables, code and links to ${hosts.join(", ") || "its own sections"}, and nothing else. This one has ${wrong.join("; ")}.`,
    );
  const issue = await issueById(work.db, row.issue_id);
  if (!issue) throw new Refusal(410, "deleted", "The issue was deleted.");

  // It counts as made by the workflow. Nobody can sign in as that, nor sign a request.
  const device = runsDevice(rule.id, `${workflow.replace(/^.*\//, "")} (GitHub)`);
  await run(work.db, device.known);
  const its: Work = { ...work, actor: { type: "device", id: device.id, name: device.name } };
  const file = await storeText(its, markdown, MARKDOWN);
  const text = { entry: ENTRY, files: { [ENTRY]: file }, ...saidInMarkdown(its, markdown) };
  const how = { notes: { issue: keyOf(issue), run: who.run_id } };
  const made = row.page
    ? await nextVersion(its, row.page, file.sha256, text, how)
    : await createPage(
        its,
        {
          title: titleSchema.parse(
            shortened(
              title.replace("{title}", () => issue.title),
              200,
            ),
          ),
          ...text,
        },
        { project: issue.project },
        { ...how, beside: withIssue(work, row, issue) },
      );
  return { issue: keyOf(issue), id: made.id, version: made.version };
}

/** Written with the page: that it is the one of this run, and that the issue has it. Of two at once, one is written. */
const withIssue =
  (work: Work, { project, run, issue_id: issueId }: RunRow, issue: IssueRow): Beside =>
  (id) => {
    const at = new Date().toISOString();
    const { origins } = work.config;
    return {
      holds: sql`exists (select 1 from issue_runs where project = ${project} and run = ${run} and page is null)
        and exists (select 1 from issues where id = ${issueId} and deleted_at is null and project = ${issue.project})`,
      statements: [
        sql`update issue_runs set page = ${id} where project = ${project} and run = ${run}`,
        sql`update issues set updated_at = ${at} where id = ${issueId}`,
        ...addRefs(origins, { issueId, by: onGitHub(work), at }, [{ url: `${origins[0]}/a/${id}` }]),
      ],
    };
  };

type Text = Omit<Parameters<typeof saveVersion>[2], "title">;

/** What the owner has done with the page goes before what a run says: one that they deleted or changed stays so. */
async function nextVersion(
  work: Work,
  id: string,
  sha256: string,
  text: Text,
  how: Parameters<typeof saveVersion>[3],
): Promise<Made> {
  const page = await getPage(work.db, id);
  if (!page) throw new Refusal(410, "deleted", "The page was deleted, so it is not written again.");
  const now = await getVersion(work.db, id, page.current_version);
  if (!now || !madeByRun(now) || (await ownersAlone(work.db, id)))
    throw new Refusal(409, "changed", "Somebody else has changed the page since, so it stays as it is.");
  if (now.files[ENTRY]?.sha256 === sha256) return { id, version: now.version, project: page.project };
  return saveVersion(work, page, { title: page.title, ...text }, how);
}
