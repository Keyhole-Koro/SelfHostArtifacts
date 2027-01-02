/** Issues as lists show them, with a little of what hangs on each. */
import type { IssueQuestion, IssueSprint, IssueSummary } from "@codesk/shared";
import { projectVisibleTo } from "../access/access.ts";
import { allOf, among, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { type SprintRow, stateOf } from "../sprints/store.ts";
import {
  asOf,
  CLOSED,
  type CommentRow,
  choicesOf,
  ISSUES_BY_KEY,
  type IssueRow,
  issueUrl,
  keyOf,
  OPEN_QUESTION,
  type RefRow,
} from "./rows.ts";
import { workBy, workOn } from "./work.ts";

type Of<Row> = Row & { issue_id: string };

/**
 * For issues that whoever asks may see. An issue, its parent, its parts and its milestone are of one project, so they may
 * see those too; only what blocks it can be of another.
 */
export async function summaries({ db, actor, config }: Work, issues: IssueRow[]): Promise<IssueSummary[]> {
  if (!issues.length) return [];
  const those = (of: (issue: IssueRow) => string | null) => among([...new Set(issues.flatMap((i) => of(i) ?? []))]);
  const ids = those((issue) => issue.id);
  const now = new Date();
  const [labels, blockers, pulls, parts, comments, parents, milestones, people, questions, sprints, tries, work] =
    await allOf(db, [
      sql<Of<{ label: string }>>`select issue_id, label from issue_labels where issue_id in ${ids} order by label`,
      sql<Of<{ key: string }>>`select l.to_id as issue_id, t.key || '-' || i.number as key
      from issue_links l join issues i on i.id = l.from_id join issue_trackers t on t.project = i.project
      where l.kind = 'blocks' and l.to_id in ${ids} and i.deleted_at is null and i.state not in ${CLOSED}
        and ${projectVisibleTo(actor, sql`i.project`)}
      order by t.key, i.number`,
      sql<Of<Pick<RefRow, "url" | "title" | "state" | "relation">>>`select issue_id, url, title, state, relation
      from issue_refs
      where kind = 'pull' and unlinked = 0 and issue_id in ${ids} order by created_at, url`,
      sql<Of<{ total: number; done: number }>>`select parent as issue_id, count(*) as total,
        sum(state = 'done') as done from issues
      where parent in ${ids} and deleted_at is null and state <> 'canceled' group by parent`,
      sql<Of<{ n: number }>>`select issue_id, count(*) as n from issue_comments
      where issue_id in ${ids} group by issue_id`,
      sql<{ id: string; key: string }>`select i.id, t.key || '-' || i.number as key from ${ISSUES_BY_KEY}
      where i.id in ${those((issue) => issue.parent)} and i.deleted_at is null`,
      sql<{ id: string; name: string }>`select id, name from issue_milestones
      where id in ${those((issue) => issue.milestone)}`,
      sql<{ id: string; name: string }>`select id, name from users
      where id in ${among([...new Set(issues.flatMap((i) => [i.receiver, i.accepted_by, i.doer].filter((id) => id !== null)))])}`,
      sql<CommentRow>`select c.* from issue_comments c where ${OPEN_QUESTION}
      and c.issue_id in ${those((issue) => issue.decision_at && issue.id)} order by c.created_at, c.n`,
      sql<SprintRow>`select * from sprints where id in ${those((issue) => issue.sprint)}`,
      sql<Of<{ total: number; tried: number; bad: number }>>`select issue_id, count(*) as total, count(result) as tried,
        coalesce(sum(result = 'bad'), 0) as bad from issue_tries where issue_id in ${ids} group by issue_id`,
      workOn(
        { actor },
        issues.map(({ id }) => id),
        now,
      ),
    ]);
  const [labelsOf, blockersOf, pullsOf, questionsOf] = [
    byIssue(labels),
    byIssue(blockers),
    byIssue(pulls),
    byIssue(questions),
  ];
  const partsOf = new Map(parts.map(({ issue_id, total, done }) => [issue_id, { done, total }]));
  const triesOf = new Map(tries.map(({ issue_id, ...how }) => [issue_id, how]));
  const commentsOf = new Map(comments.map(({ issue_id, n }) => [issue_id, n]));
  const keys = new Map(parents.map(({ id, key }) => [id, key]));
  const names = new Map(milestones.map(({ id, name }) => [id, name]));
  const person = new Map(people.map(({ id, name }) => [id, name]));
  const receiverOf = ({ receiver }: IssueRow): string | null => (receiver && person.get(receiver)) ?? null;
  const sprintsById = new Map(sprints.map((sprint) => [sprint.id, sprint]));
  const sprintOf = ({ sprint: id, sprint_why: why }: IssueRow): IssueSprint | null => {
    const sprint = id && sprintsById.get(id);
    return sprint ? { n: sprint.n, goal: sprint.goal, state: stateOf(sprint), why } : null;
  };
  const workOf = workBy(work, now);
  return issues.map((issue) => ({
    key: keyOf(issue),
    url: issueUrl(config.origin, keyOf(issue)),
    project: issue.project,
    title: issue.title,
    state: issue.state,
    priority: issue.priority,
    labels: labelsOf(issue).map(({ label }) => label),
    decision_since: issue.decision_at,
    questions: questionsOf(issue).map((question) => questionView(question, receiverOf(issue))),
    reviewed_at: issue.reviewed_at,
    receiver: receiverOf(issue),
    accepted_at: issue.accepted_at,
    accepted_by: (issue.accepted_by && person.get(issue.accepted_by)) ?? null,
    sprint: sprintOf(issue),
    doer: (issue.doer && person.get(issue.doer)) ?? null,
    milestone: (issue.milestone && names.get(issue.milestone)) ?? null,
    parent: (issue.parent && keys.get(issue.parent)) ?? null,
    branch: issue.branch,
    blocked_by: blockersOf(issue).map(({ key }) => key),
    pulls: pullsOf(issue).map(({ url, title, state, relation }) => ({
      url,
      title,
      state,
      closes: relation === "closes",
    })),
    boxes: issue.boxes ? { done: issue.boxes_done, total: issue.boxes } : null,
    parts: partsOf.get(issue.id) ?? null,
    comments: commentsOf.get(issue.id) ?? 0,
    tries: triesOf.get(issue.id) ?? null,
    work: workOf(issue),
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    closed_at: issue.closed_at,
  }));
}

/** Finds the rows that belong to an issue. */
function byIssue<Row extends { issue_id: string }>(rows: Row[]): (issue: IssueRow) => Row[] {
  const lists = new Map<string, Row[]>();
  for (const row of rows) {
    const list = lists.get(row.issue_id);
    if (list) list.push(row);
    else lists.set(row.issue_id, [row]);
  }
  return ({ id }) => lists.get(id) ?? [];
}

const questionView = (question: CommentRow, receiver: string | null): IssueQuestion => ({
  id: question.id,
  to: question.for_owner ? null : receiver,
  body: question.body,
  choices: choicesOf(question),
  recommended: question.recommended,
  author: question.author_name,
  asked_at: question.created_at,
  as_of: asOf(question),
});
