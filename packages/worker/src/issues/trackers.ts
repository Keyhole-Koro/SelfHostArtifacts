/** The projects that keep issues, each with a key for them: HAR makes HAR-1, HAR-2, … */
import { projectChangeableBy, projectVisibleTo } from "../access/access.ts";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { all, allOf, batchIf, first, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { projectNamed } from "../projects/projects.ts";
import { ensureProject } from "../projects/store.ts";
import { BY_DUE, CLOSED, type MilestoneRow, type TrackerRow } from "./rows.ts";
import { untilWritten } from "./writing.ts";

/** A tracker with what its issues can be found by, and how many of them there are. */
export interface Tracker extends TrackerRow {
  /** Whoever asks may change its issues, and not only comment on them. */
  changeable: boolean;
  open: number;
  /** How many of the open ones wait for the owner to decide something. */
  deciding: number;
  milestones: MilestoneWithCounts[];
  /** The most used first. */
  labels: string[];
}

/** `total`: how many issues it has, without the canceled ones. */
export type MilestoneWithCounts = MilestoneRow & { total: number; done: number };

/**
 * All trackers that whoever asks may see. In what is counted, that is a condition of the groups: it is asked once for each
 * of them, and not for every issue.
 */
export async function trackersInFull({ db, actor }: Reader): Promise<Tracker[]> {
  const [trackers, counts, milestones, labels] = await allOf<
    [
      TrackerRow & { changeable: number },
      { project: string; open: number; deciding: number },
      MilestoneWithCounts,
      { project: string; label: string },
    ]
  >(db, [
    sql`select t.*, ${projectChangeableBy(actor, sql`t.project`)} as changeable from issue_trackers t
      where ${projectVisibleTo(actor, sql`t.project`)} order by t.project collate nocase`,
    sql`select i.project, count(*) as open, count(i.decision_at) as deciding from issues i
      where i.deleted_at is null and i.state not in ${CLOSED}
      group by i.project having ${projectVisibleTo(actor, sql`i.project`)}`,
    sql`select m.*, coalesce(n.total, 0) as total, coalesce(n.done, 0) as done from issue_milestones m
      left join (select milestone, count(*) as total, sum(state = 'done') as done from issues
        where milestone is not null and deleted_at is null and state <> 'canceled' group by milestone) n
        on n.milestone = m.id
      where ${projectVisibleTo(actor, sql`m.project`)} order by ${BY_DUE}`,
    sql`select i.project, l.label, count(*) as n from issue_labels l join issues i on i.id = l.issue_id
      where i.deleted_at is null
      group by i.project, l.label having ${projectVisibleTo(actor, sql`i.project`)} order by n desc, l.label`,
  ]);
  return trackers.map((tracker) => {
    const { project } = tracker;
    const count = counts.find((one) => one.project === project);
    return {
      ...tracker,
      changeable: tracker.changeable === 1,
      open: count?.open ?? 0,
      deciding: count?.deciding ?? 0,
      milestones: milestones.filter((milestone) => milestone.project === project),
      labels: labels.filter((one) => one.project === project).map(({ label }) => label),
    };
  });
}

/** How many issues are open in each project that whoever asks sees. */
export async function openIssues({ db, actor }: Reader): Promise<Map<string, number>> {
  const rows = await all<{ project: string; n: number }>(
    db,
    sql`select project, count(*) as n from issues where deleted_at is null and state not in ${CLOSED}
      group by project having ${projectVisibleTo(actor, sql`project`)}`,
  );
  return new Map(rows.map(({ project, n }) => [project, n]));
}

export const listTrackers = ({ db, actor }: Reader): Promise<TrackerRow[]> =>
  all(
    db,
    sql`select t.* from issue_trackers t where ${projectVisibleTo(actor, sql`t.project`)}
      order by t.project collate nocase`,
  );

/** That of the project with exactly this name. */
export const trackerCalled = ({ db, actor }: Reader, project: string): Promise<TrackerRow | undefined> =>
  first(
    db,
    sql`select t.* from issue_trackers t where t.project = ${project} and ${projectVisibleTo(actor, sql`t.project`)}`,
  );

/** That of the project which a name coming in means (see projectNamed). */
export const trackerOf = async (reader: Reader, project: string): Promise<TrackerRow | undefined> =>
  trackerCalled(reader, await projectNamed(reader.db, project));

export async function needTracker(reader: Reader, project: string): Promise<TrackerRow> {
  const tracker = await trackerOf(reader, project);
  if (tracker) return tracker;
  throw new Refusal(404, "no_tracker", `The project ${project} keeps no issues yet.`);
}

/** The keys that news from GitHub can name: that of one project, or all of them. */
export async function keysFor(db: D1Database, project: string | null): Promise<string[]> {
  const trackers = await all<Pick<TrackerRow, "key">>(
    db,
    sql`select key from issue_trackers where ${project === null ? sql`true` : sql`project = ${project}`}`,
  );
  return trackers.map(({ key }) => key);
}

/** The issues of a project, or what starts them when it keeps none yet: that is written with the first of them (batchIf). */
export interface TrackerToBe extends Pick<TrackerRow, "project" | "key"> {
  /** What has to be true for it: nobody has started them meanwhile, nor taken the key. */
  holds: Sql;
  begins: Sql[];
}

/** Where a new issue of the project goes. When it keeps none yet, `key` starts them. */
export async function trackerFor(work: Work, project: string, key?: string): Promise<TrackerToBe> {
  const { db } = work;
  const tracker = await trackerOf(work, project);
  if (tracker && key && key !== tracker.key)
    throw new Refusal(
      409,
      "tracker_exists",
      `The issues of ${tracker.project} have the key ${tracker.key}, not ${key}.`,
    );
  if (tracker) return { project: tracker.project, key: tracker.key, holds: sql`true`, begins: [] };
  if (!key) {
    const others = await listTrackers(work);
    throw new Refusal(
      400,
      "no_tracker",
      `The project ${project} keeps no issues yet. To start them, name a key for them too (key: HAR makes HAR-1, HAR-2, …).${others.length ? ` Projects that keep issues: ${others.map((t) => `${t.project} (${t.key})`).join(", ")}.` : ""}`,
    );
  }
  const other = await first<TrackerRow>(db, sql`select * from issue_trackers where key = ${key}`);
  if (other) throw new Refusal(409, "key_taken", `${key} is the key of the project ${other.project}. Pick another.`);
  const [name, now] = [await projectNamed(db, project), new Date().toISOString()];
  return {
    project: name,
    key,
    holds: sql`not exists (select 1 from issue_trackers where project = ${name} or key = ${key})`,
    begins: [
      ensureProject(name, now),
      sql`insert into issue_trackers (project, key, created_at) values (${name}, ${key}, ${now})`,
    ],
  };
}

/** The same, and starts them for themselves, before there is one. */
export const trackerStarted = (
  work: Work,
  project: string,
  key: string,
): Promise<Pick<TrackerRow, "project" | "key">> =>
  untilWritten(async () => {
    const { holds, begins, ...its } = await trackerFor(work, project, key);
    if (begins.length && !(await batchIf(work.db, holds, begins))) return undefined;
    return { result: its };
  }, `The issues of ${project} are being started. Try again.`);

/** Starts the issues of a project because somebody says so. */
export async function startTracker(
  work: Work,
  project: string,
  key: string,
): Promise<Pick<TrackerRow, "project" | "key">> {
  const tracker = await trackerStarted(work, project, key);
  const { project: id } = tracker;
  await audit(work, "issue.tracker_create", { type: "project", id }, { metadata: { key: tracker.key } });
  return tracker;
}
