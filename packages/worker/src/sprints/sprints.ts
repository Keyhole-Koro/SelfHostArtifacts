/**
 * A sprint is what a project does next: a goal, and the issues that lead to it, in the order in which they are taken up.
 * One is planned while another one runs. Who does what and who receives it is settled in the plan. Then the owner starts
 * it, and with that they have reviewed every issue of it that an agent does (issues/reviewed.ts): those are taken up one
 * after the other. What is still open in the one that ran goes on in the new one, before everything else.
 *
 * Agents fill the plan with issues and propose goals. All else only the owner says, on a screen: what a computer sends, an
 * agent may have made up, and one that could start a sprint would ask nobody any more.
 *
 * What comes up on the way does not go into the sprint by itself. The owner puts it by for the next one (`candidate_at`),
 * or has it done now, before the others.
 */
import { type IssueRef, isClosed, isToBegin, type SprintPlan, STATE_NAMES } from "@codesk/shared";
import { isOwner, isOwnerInPerson, whoSeesProject } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { all, among, batch, batchIf, first, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { authorOf } from "../issues/history.ts";
import { needIssues } from "../issues/issues.ts";
import { asReviewed, lapse } from "../issues/reviewed.ts";
import { CLOSED, type IssueRow, keyOf, NOT_BEGUN, OPEN, OPEN_QUESTION } from "../issues/rows.ts";
import { needTracker } from "../issues/trackers.ts";
import { type Change, changing, newsIn, setIssue, tell, untilWritten, written } from "../issues/writing.ts";
import {
  beginPlan,
  endsOf,
  type InSprint,
  ideasOf,
  openIn,
  PLANNED,
  RUNNING,
  type SprintRow,
  sprintsOf,
} from "./store.ts";

function checkPlans({ actor }: Work): void {
  if (!isOwnerInPerson(actor)) throw new Refusal(403, "not_owner", "Only the owner plans a sprint and starts it.");
}

const about = (issue: IssueRow) => ({ issue: keyOf(issue), state: issue.state });

/** The plan of a project. The first thing that goes into it begins it. */
async function planOf(work: Work, project: string): Promise<SprintRow> {
  const { planned } = await sprintsOf(work, project);
  if (planned) return planned;
  await run(work.db, beginPlan(project, new Date().toISOString()));
  return (await sprintsOf(work, project)).planned ?? planOf(work, project);
}

/**
 * What makes a batch fail unless a sprint is still planned, or still runs: then all of it is planned anew. `issue` is one
 * that the batch changes.
 */
const whileIs = (issue: string, { id }: SprintRow, such: Sql): Sql[] => [
  sql`update issues set version = case when exists (select 1 from sprints s where s.id = ${id} and ${such}) then version end
    where id = ${issue}`,
];

// --- The plan ---

/** What it is about. `n`: which one they mean, for it may have been started meanwhile. */
export async function setGoal(work: Work, project: string, n: number, goal: string): Promise<void> {
  checkPlans(work);
  if ((await sprintsOf(work, project)).running?.n !== n) await planOf(work, project);
  const at = new Date().toISOString();
  const [changed] = await batch(work.db, [
    sql`update sprints set goal = ${goal} where project = ${project} and n = ${n} and ended_at is null`,
    newsIn(project, at),
  ]);
  if (!changed) throw new Refusal(409, "sprint_over", `Sprint ${n} of ${project} is over.`);
}

/** So many goals are there to choose from. */
const IDEAS = 4;

/** An agent proposes what the next sprint is to be about. The owner takes it with a tap, or writes something else. */
async function proposeGoal(work: Work, project: string, goal: string): Promise<string[]> {
  const plan = await planOf(work, project);
  if (plan.goal === goal) return [];
  const ideas = [goal, ...ideasOf(plan).filter((idea) => idea !== goal)].slice(0, IDEAS);
  await batch(work.db, [
    sql`update sprints set ideas = ${JSON.stringify(ideas)} where id = ${plan.id}`,
    newsIn(project, new Date().toISOString()),
  ]);
  return [
    plan.goal
      ? `The goal is "${plan.goal}", as the owner wrote it. Yours stands beside it as a proposal.`
      : "The goal is a proposal until the owner takes it.",
  ];
}

/** An issue for the plan, and why now, in a few words. */
export interface Added {
  issue: IssueRow;
  why?: string | undefined;
}

/**
 * Puts issues at the end of the plan, all in one go. Returns why some of them cannot be in it: those stay as they are.
 * With only one, that is thrown.
 */
export async function addToPlan(work: Work, project: string, those: readonly Added[]): Promise<Refusal[]> {
  if (!isOwner(work.actor)) checkPlans(work);
  const { db } = work;
  // One that is named twice goes in once.
  const added = new Map(those.map((one) => [one.issue.id, one]));
  let issues = [...added.values()].map(({ issue }) => issue);
  return untilWritten(async () => {
    const { running } = await sprintsOf(work, project);
    const plan = await planOf(work, project);
    let { last } = await endsOf(db, plan.id);
    const [by, at] = [authorOf(work), new Date().toISOString()];
    const refused: Refusal[] = [];
    const statements: Sql[] = [];
    for (const issue of issues) {
      const change: Change = { issueId: issue.id, by, at, issue, fields: {}, statements: [] };
      try {
        checkMayGoIn(work, issue, running);
      } catch (error) {
        if (!(error instanceof Refusal) || issues.length === 1) throw error;
        refused.push(error);
        continue;
      }
      if (goesIn(change, plan, last + 1, added.get(issue.id)?.why)) last++;
      if (Object.keys(change.fields).length)
        statements.push(setIssue(issue, { ...change.fields, updated_at: at }), ...change.statements);
    }
    if (statements.length) statements.push(...whileIs(issues[0]!.id, plan, PLANNED));
    if (await written(db, statements)) return { result: refused };
    const refs = issues.map(({ tracker_key, number }) => ({ key: tracker_key, number }));
    const now = await needIssues(work, refs);
    issues = refs.map(now);
    return undefined;
  }, `The plan of ${project} is being changed all the time. Try again.`);
}

/** Fills in the change that puts an issue in its place in the plan. False: it was in it already. */
function goesIn(change: Change, plan: SprintRow, place: number, why: string | undefined): boolean {
  const { issue, fields } = change;
  if (issue.sprint === plan.id) {
    if (why !== undefined && why !== issue.sprint_why) fields.sprint_why = why || null;
    return false;
  }
  // From now on it waits for the start of that sprint, and is begun with it.
  if (issue.reviewed_at) lapse(change);
  Object.assign(fields, { sprint: plan.id, place, sprint_why: why || null, candidate_at: null });
  tell(change, "sprint", { to: plan.n });
  return true;
}

/** Only what is still to be done goes in, and an agent does not take back what the owner has said about an issue. */
function checkMayGoIn({ actor }: Work, issue: IssueRow, running: SprintRow | undefined): void {
  if (isClosed(issue.state))
    throw new Refusal(
      409,
      "closed",
      `${keyOf(issue)} is ${STATE_NAMES[issue.state]}: nothing is to be done.`,
      about(issue),
    );
  if (isOwnerInPerson(actor)) return;
  if (running && issue.sprint === running.id)
    throw new Refusal(
      409,
      "in_sprint",
      `${keyOf(issue)} is in the sprint that runs. If it is not done by the end, it goes on in the next one by itself.`,
      about(issue),
    );
  if (issue.reviewed_at)
    throw new Refusal(
      409,
      "reviewed",
      `The owner has reviewed ${keyOf(issue)}: an agent takes it up without waiting for a sprint.`,
      about(issue),
    );
}

/** What an agent proposes: a goal, and issues, each with why. Returns what there is to say about that. */
export async function propose(work: Work, { project: name, goal, add = [] }: SprintPlan): Promise<string[]> {
  const { project } = await needTracker(work, name);
  const issues = await needIssues(
    work,
    add.map(({ key }) => key),
  );
  const those = add.map(({ key, why }) => ({ issue: issues(key as IssueRef), why }));
  const other = those.find(({ issue }) => issue.project !== project);
  if (other)
    throw new Refusal(400, "other_project", `${keyOf(other.issue)} is of ${other.issue.project}, not of ${project}.`);
  const refused = those.length ? await addToPlan(work, project, those) : [];
  const notes = goal === undefined ? [] : await proposeGoal(work, project, goal);
  return [...notes, ...refused.map(({ message }) => message)];
}

/** Takes it out of the plan again. */
export const takeOut = (work: Work, issue: IssueRow): Promise<void> =>
  changing(work, issue, async (change) => {
    checkPlans(work);
    const { issue: now, fields } = change;
    const { planned } = await sprintsOf(work, now.project);
    if (!planned || now.sprint !== planned.id) return;
    Object.assign(fields, OUT);
    tell(change, "sprint", { from: planned.n });
  });
const OUT = { sprint: null, place: null, sprint_why: null, doer: null } as const;

/** One place up or down in the plan. */
export async function move(work: Work, issue: IssueRow, by: 1 | -1): Promise<void> {
  checkPlans(work);
  const { db } = work;
  const { planned } = await sprintsOf(work, issue.project);
  if (!planned || issue.sprint !== planned.id) return;
  const ids = (await all(db, openIn(issue.project, planned.id))).map(({ id }) => id);
  const [at, to] = [ids.indexOf(issue.id), ids.indexOf(issue.id) + by];
  if (at < 0 || to < 0 || to >= ids.length) return;
  [ids[at], ids[to]] = [ids[to]!, ids[at]!];
  await batch(db, [
    // It says nothing else than before, so its version stays, and no history tells of it.
    sql`update issues set place = ${placeIn(ids)} where sprint = ${planned.id} and id in ${among(ids)}`,
    newsIn(issue.project, new Date().toISOString()),
  ]);
}

/** The place of an issue `issues` of a query in this order: the first is 1. */
const placeIn = (ids: readonly string[]): Sql =>
  sql`(select j.key + 1 from json_each(${JSON.stringify(ids)}) j where j.value = issues.id)`;

/** Who does it: somebody who sees the project, or an agent (null). */
export const nameDoer = (work: Work, issue: IssueRow, id: string | null): Promise<void> =>
  changing(work, issue, async (change) => {
    checkPlans(work);
    const { issue: now, fields } = change;
    const person =
      id === null
        ? undefined
        : await first<{ id: string; name: string }>(
            work.db,
            sql`select u.id, u.name from users u where u.id = ${id} and ${whoSeesProject(now.project)}`,
          );
    if (id !== null && !person)
      throw new Refusal(400, "no_doer", `Nobody of that name sees ${now.project} (any more).`);
    if ((person?.id ?? null) === now.doer) return;
    fields.doer = person?.id ?? null;
    if (person && now.reviewed_at) lapse(change);
    tell(change, "doer", { to: person?.name ?? null });
  });

// --- The start ---

/** An issue that an agent takes up once the sprint has begun. */
const FOR_AGENT = sql`doer is null and reviewed_at is null and state in ${NOT_BEGUN}`;

/**
 * Starts what is planned, and ends what runs. `seen`: the versions of all its issues, by key, as they had them before them,
 * for they have reviewed these with it. When one of them says something else by now, or another one has come in, nothing
 * is started.
 */
export const start = (work: Work, project: string, seen: ReadonlyMap<string, number>): Promise<{ n: number }> =>
  untilWritten(async () => {
    checkPlans(work);
    const { db } = work;
    const plan = await planOf(work, project);
    const { running } = await sprintsOf(work, project);
    const [goesOn, isNew] = await Promise.all([
      running ? all(db, openIn(project, running.id)) : [],
      all(db, openIn(project, plan.id)),
    ]);
    const issues = [...goesOn, ...isNew];
    checkSeen(project, issues, seen);

    const at = new Date().toISOString();
    const by = authorOf(work);
    const ids = JSON.stringify(issues.map(({ id }) => id));
    const versions = JSON.stringify(Object.fromEntries(issues.map(({ id, version }) => [id, version])));
    const [those, sprints] = [sql`id in (select value from json_each(${ids}))`, among([plan.id, running?.id ?? null])];
    const tells = (kind: string, detail: Sql, which: Sql) =>
      sql`insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail)
        select lower(hex(randomblob(8))), id, ${at}, ${by.userId}, ${by.deviceId}, ${by.name}, ${kind}, ${detail}
        from issues where ${those} and ${which} order by place`;
    const done = await batchIf(
      db,
      sql`exists (select 1 from sprints s where s.id = ${plan.id} and ${PLANNED})
        and not exists (select 1 from sprints s where s.project = ${project} and ${RUNNING} and s.id is not ${running?.id ?? null})
        and not exists (select 1 from issues i where i.sprint in ${sprints} and i.deleted_at is null and i.state in ${OPEN}
          and i.version is not (select j.value from json_each(${versions}) j where j.key = i.id))`,
      [
        // Those that go on, for the others were put in it before.
        tells("sprint", sql`${JSON.stringify({ from: running?.n, to: plan.n })}`, sql`sprint is not ${plan.id}`),
        tells("reviewed", sql`'{}'`, FOR_AGENT),
        tells("state", sql`json_object('from', state, 'to', 'todo')`, sql`${FOR_AGENT} and state <> 'todo'`),
        // What was done before it began was done in the one before.
        sql`update issues set sprint = ${running?.id ?? null} where sprint = ${plan.id} and state in ${CLOSED}`,
        // Whatever stands at the right of "=" is as it was before, for all of them.
        sql`update issues set sprint = ${plan.id}, place = ${placeIn(issues.map(({ id }) => id))},
            state = case when ${FOR_AGENT} then 'todo' else state end,
            reviewed_at = case when ${FOR_AGENT} then ${at} else reviewed_at end,
            decision_at = case when ${FOR_AGENT} and not exists (select 1 from issue_comments c
              where c.issue_id = issues.id and ${OPEN_QUESTION}) then null else decision_at end,
            updated_at = ${at}, version = version + 1
          where ${those}`,
        sql`update sprints set ended_at = ${at} where id = ${running?.id ?? null}`,
        sql`update sprints set started_at = ${at}, ideas = '[]' where id = ${plan.id}`,
        newsIn(project, at),
      ],
    );
    return done && { result: { n: plan.n } };
  }, `The sprint of ${project} is being changed all the time. Try again.`);

function checkSeen(project: string, issues: readonly InSprint[], seen: ReadonlyMap<string, number>): void {
  if (!issues.length)
    throw new Refusal(400, "nothing_planned", `Nothing is planned for the next sprint of ${project}.`);
  const others = issues.filter((issue) => seen.get(keyOf(issue)) !== issue.version).map(keyOf);
  if (!others.length) return;
  throw new Refusal(
    409,
    "plan_changed",
    `The plan has changed since you looked at it: ${others.join(", ")}. Look at it again before you start.`,
    { issues: others },
  );
}

// --- On the way ---

/** Puts it by for the next sprint: it stands first among what one plans from. */
export const putBy = (work: Work, issue: IssueRow): Promise<void> =>
  changing(work, issue, async (change) => {
    checkPlans(work);
    const { issue: now, fields, at } = change;
    if (isClosed(now.state))
      throw new Refusal(
        409,
        "closed",
        `${keyOf(now)} is ${STATE_NAMES[now.state]}: nothing is to be done.`,
        about(now),
      );
    if (!isToBegin(now.state))
      throw new Refusal(409, "begun", `${keyOf(now)} is ${STATE_NAMES[now.state]} already.`, about(now));
    if (now.candidate_at && !now.sprint) return;
    if (now.reviewed_at) lapse(change);
    Object.assign(fields, OUT, { candidate_at: at });
    tell(change, "put_by", {});
  });

/** Or it is to be done now, before the others. `version`: that of the issue as they have read it. */
export const doNow = (work: Work, issue: IssueRow, version: number): Promise<void> =>
  changing(work, issue, async (change) => {
    checkPlans(work);
    const { issue: now, fields } = change;
    const { running } = await sprintsOf(work, now.project);
    if (!running) throw new Refusal(409, "no_sprint", `No sprint of ${now.project} runs.`);
    await asReviewed(work, change, version);
    const { first } = await endsOf(work.db, running.id);
    Object.assign(fields, { sprint: running.id, place: first - 1, candidate_at: null });
    change.statements.push(...whileIs(now.id, running, RUNNING));
    if (now.sprint !== running.id) tell(change, "sprint", { to: running.n, now: true });
  });

/** They take that back, or the other: it is in no sprint, and nothing is said of it, as when it came up. */
export const leaveOpen = (work: Work, issue: IssueRow): Promise<void> =>
  changing(work, issue, async (change) => {
    checkPlans(work);
    const { issue: now, fields } = change;
    if (now.candidate_at) {
      fields.candidate_at = null;
      return;
    }
    const { running } = await sprintsOf(work, now.project);
    if (!running || now.sprint !== running.id) return;
    if (!isToBegin(now.state))
      throw new Refusal(409, "begun", `${keyOf(now)} is ${STATE_NAMES[now.state]} already.`, about(now));
    if (now.reviewed_at) lapse(change);
    Object.assign(fields, OUT);
    tell(change, "sprint", { from: running.n });
  });
