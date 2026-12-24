/** The projects that keep issues, each with a key for them: HAR makes HAR-1, HAR-2, … */
import { projectVisibleTo } from "../access/access.ts";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { all, first, sql, statement } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { ensureSpace, projectNamed } from "../projects/spaces.ts";
import type { TrackerRow } from "./rows.ts";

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
  const trackers = await all<TrackerRow>(
    db,
    sql`select key from issue_trackers where ${project === null ? sql`true` : sql`project = ${project}`}`,
  );
  return trackers.map(({ key }) => key);
}

/** Where a new issue of the project goes. When it keeps none yet, `key` starts them. */
export async function trackerFor(work: Work, project: string, key?: string): Promise<TrackerRow> {
  const tracker = await trackerOf(work, project);
  if (tracker && key && key !== tracker.key)
    throw new Refusal(
      409,
      "tracker_exists",
      `The issues of ${tracker.project} have the key ${tracker.key}, not ${key}.`,
    );
  if (tracker) return tracker;
  if (key) return createTracker(work, project, key);
  const others = await listTrackers(work);
  throw new Refusal(
    400,
    "no_tracker",
    `The project ${project} keeps no issues yet. To start them, name a key for them too (key: HAR makes HAR-1, HAR-2, …).${others.length ? ` Projects that keep issues: ${others.map((t) => `${t.project} (${t.key})`).join(", ")}.` : ""}`,
  );
}

/** Starts the issues of a project for themselves, before there is one. */
export async function startTracker(work: Work, project: string, key: string): Promise<TrackerRow> {
  const tracker = await createTracker(work, project, key);
  const { project: id } = tracker;
  await audit(work, "issue.tracker_create", { type: "project", id }, { metadata: { key: tracker.key } });
  return tracker;
}

async function createTracker(work: Work, project: string, key: string): Promise<TrackerRow> {
  const { db } = work;
  const name = await projectNamed(db, project);
  const started = async () => {
    const has = await trackerCalled(work, name);
    if (!has || has.key === key) return has;
    throw new Refusal(
      409,
      "tracker_exists",
      `The project ${has.project} keeps its issues as ${has.key}-1, ${has.key}-2, …`,
    );
  };
  const has = await started();
  if (has) return has;
  const now = new Date().toISOString();
  await db.batch([
    ensureSpace(db, name, now),
    statement(
      db,
      sql`insert or ignore into issue_trackers (project, key, created_at) values (${name}, ${key}, ${now})`,
    ),
  ]);
  const tracker = await started();
  if (tracker) return tracker;
  const other = await first<TrackerRow>(db, sql`select * from issue_trackers where key = ${key}`);
  throw new Refusal(409, "key_taken", `${key} is the key of the project ${other?.project}. Pick another.`);
}
