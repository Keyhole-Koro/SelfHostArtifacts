/**
 * Where an issue is worked on just now (0030_issue_work.sql): the conversations with agents that a program such as Agent
 * Deck shows on a computer, as that program tells them (reports.ts). A record is of the computer that signed the report.
 * Here is how the records are read, by whom, and how one is written: conversations change their state with every turn, so
 * a report writes one row, and no list asks anything for each of its rows.
 */
import {
  type IssueWork,
  type IssueWorkList,
  type IssueWorkOf,
  MAX_WORK,
  WORK_STATES,
  type WorkState,
} from "@codesk/shared";
import { isOwner, projectVisibleTo } from "../access/access.ts";
import { daysBefore } from "../core/days.ts";
import { allOf, among, NOTHING, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import type { IssueRow } from "./rows.ts";

const HOUR = 36e5;
/**
 * A program tells all that it has every 6 hours. After two of those nobody knows how a conversation stands: its computer
 * sleeps or is off, and its Deck cannot be opened either.
 */
const STALE_HOURS = 13;
/** After so many days of silence a record goes with the daily cleanup. */
const FORGOTTEN_DAYS = 7;

/** What was told last at this time or before is not known to hold any more. */
export const staleBefore = (now: Date): string => new Date(now.getTime() - STALE_HOURS * HOUR).toISOString();

/** A record as whoever asks is told it. */
interface WorkRow {
  computer: string;
  session: string;
  name: string;
  agent: string | null;
  branch: string | null;
  state: string;
  since: string;
  state_at: string;
  heard_at: string;
  here: number;
  deck: string | null;
}

/** The records `w` of a query, each with its computer `d`. Those of a computer that was revoked are gone with it. */
const RECORDS = sql`issue_work w join devices d on d.id = w.device_id and d.revoked_at is null`;

/** For whoever is not the owner a conversation works or lies idle: that it waits for the owner, only the owner is told. */
const stateFor = (actor: Actor): Sql =>
  isOwner(actor) ? sql`w.state` : sql`case w.state when 'idle' then 'idle' else 'working' end`;

/**
 * What whoever asks is told of a record: the columns of a WorkRow. Somebody invited learns on which computer an issue is
 * worked on, by which agent and on which branch. They do not learn what the conversation is called, how its program
 * names it or where that is: a name is made of what was said, and the key opens the conversation for whoever reaches the
 * Deck. Nor do they learn that it waits for the owner (fronts/waiting.ts), or since when.
 */
function columns(actor: Actor): Sql {
  const all = isOwner(actor);
  return sql`d.name as computer, ${all ? sql`w.session` : sql`''`} as session, ${all ? sql`w.name` : sql`''`} as name,
    w.agent, w.branch, ${stateFor(actor)} as state, w.since,
    ${all ? sql`w.state_at` : sql`case w.state when 'idle' then w.state_at else w.since end`} as state_at, w.heard_at,
    w.device_id is ${actor.type === "device" ? actor.id : null} as here, ${all ? sql`w.deck` : sql`null`} as deck`;
}
/** A row of those columns as JSON. */
const AS_JSON = sql`json_object('computer', computer, 'session', session, 'name', name, 'agent', agent, 'branch', branch,
  'state', state, 'since', since, 'state_at', state_at, 'heard_at', heard_at, 'here', here, 'deck', deck)`;

/**
 * What needs the reader most comes first: one that asks, one that waits, one that works, one that lies idle; at the end
 * those of which nothing is known any more. Among equals the one that is there longest.
 */
const order = (actor: Actor, now: Date): Sql =>
  sql`w.heard_at <= ${staleBefore(now)}, case ${stateFor(actor)} when 'asking' then 0 when 'waiting' then 1
    when 'working' then 2 else 3 end, w.since, d.name, w.session`;

function view(row: WorkRow, now: Date): IssueWork {
  const { computer, session, name, agent, branch, since, deck } = row;
  const state = (WORK_STATES as readonly string[]).includes(row.state) ? (row.state as WorkState) : "idle";
  return {
    computer,
    session,
    name,
    agent,
    branch,
    state,
    since,
    state_since: row.state_at,
    updated_at: row.heard_at,
    stale: row.heard_at <= staleBefore(now),
    here: !!row.here,
    deck,
    url: deck && session ? workUrl(deck, session) : null,
  };
}

/** Where a conversation is in its Deck. A session's letters are checked when it is told: nothing of it ends the fragment. */
const workUrl = (deck: string, session: string): string => `${deck}/#s=${encodeURIComponent(session)}`;

/** Where a Deck begins a conversation on an issue. It asks first: any site can make such a link. */
export const startUrl = (deck: string, key: string): string => `${deck}/#s=new&issue=${encodeURIComponent(key)}`;

/** A computer in whose Deck a conversation can begin. */
export interface DeckRow {
  name: string;
  deck: string;
}
/** The computers that have told where their Deck is (`codesk issue deck`), by name. */
const DECKS = sql`select name, deck from devices where deck is not null and revoked_at is null order by name, id`;

/** Where the owner begins a conversation on an issue. Nobody else is told where a Deck is. */
export const decksQuery = ({ actor }: Pick<Reader, "actor">): Sql<DeckRow> =>
  isOwner(actor) ? sql`${DECKS}` : NOTHING;
/** The same as a value of a query, JSON that decksIn() reads. */
export const decksOfRow = ({ actor }: Pick<Reader, "actor">): Sql =>
  isOwner(actor) ? sql`(select json_group_array(json_object('name', name, 'deck', deck)) from (${DECKS}))` : sql`null`;
export const decksIn = (value: string | null | undefined): DeckRow[] => (value ? (JSON.parse(value) as DeckRow[]) : []);

// --- Reading ---

type RowOfIssue = WorkRow & { issue_id: string };

/** The conversations on some issues that whoever asks sees, by the issue's id. */
export const workOn = ({ actor }: Pick<Reader, "actor">, ids: readonly string[], now = new Date()): Sql<RowOfIssue> =>
  sql`select w.issue_id, ${columns(actor)} from ${RECORDS} where w.issue_id in ${among(ids)}
    order by ${order(actor, now)}`;

/** What rows of workOn() say, for each issue. */
export function workBy(rows: RowOfIssue[], now = new Date()): (issue: Pick<IssueRow, "id">) => IssueWork[] {
  const lists = new Map<string, IssueWork[]>();
  for (const row of rows) lists.set(row.issue_id, [...(lists.get(row.issue_id) ?? []), view(row, now)]);
  return ({ id }) => lists.get(id) ?? [];
}

/**
 * The same as a value of the issue `i` of a query, for the rows of a list and the cards of a board, which ask nothing for
 * each row: JSON that workIn() reads. It costs a look into the table for each row that is shown.
 */
export const workOfRow = ({ actor }: Pick<Reader, "actor">, now = new Date()): Sql =>
  sql`(select json_group_array(${AS_JSON}) from (select ${columns(actor)} from ${RECORDS}
    where w.issue_id = i.id order by ${order(actor, now)}))`;

/** The conversations in a value of workOfRow(). */
export const workIn = (value: string | number | null | undefined, now = new Date()): IssueWork[] =>
  typeof value === "string" ? (JSON.parse(value) as WorkRow[]).map((row) => view(row, now)) : [];

type RowWithKey = WorkRow & { key: string };

/** Those of all issues that whoever asks sees. */
export const allWork = ({ actor }: Pick<Reader, "actor">, now: Date): Sql<RowWithKey> =>
  sql`select t.key || '-' || i.number as key, ${columns(actor)}
    from ${RECORDS} join issues i on i.id = w.issue_id join issue_trackers t on t.project = i.project
    where i.deleted_at is null and ${projectVisibleTo(actor, sql`i.project`)}
    order by ${order(actor, now)}, i.number`;

export const withKey = (rows: RowWithKey[], now: Date): IssueWorkOf[] =>
  rows.map((row) => ({ key: row.key, ...view(row, now) }));

/**
 * Changes when what is shown of the conversations does: how many there are, and when one last changed. A program that
 * shows them compares it, as it does the pulse of the issues, and then reads the records alone (workList), which are tens
 * of rows. It is not part of that pulse: a conversation changes with every turn, and whoever shows issues would read all
 * of them each time, thousands of rows. The same report again does not change it.
 */
export const WORK_PULSE = ({ actor }: Pick<Reader, "actor">): Sql =>
  isOwner(actor)
    ? sql`(select count(*) || '.' || max(changed_at) from issue_work)`
    : sql`(select count(*) || '.' || max(w.changed_at) from issue_work w join issues i on i.id = w.issue_id
        where i.deleted_at is null and ${projectVisibleTo(actor, sql`i.project`)})`;

/** The same as a question of its own, for whoever asks it with the records. */
export const workPulse = (reader: Pick<Reader, "actor">): Sql<{ w: string | null }> =>
  sql`select ${WORK_PULSE(reader)} as w`;

export async function workList(reader: Reader, now = new Date()): Promise<IssueWorkList> {
  const [rows, [pulse]] = await allOf(reader.db, [allWork(reader, now), workPulse(reader)]);
  return { w: pulse?.w ?? "-", work: withKey(rows, now) };
}

// --- Writing ---

/**
 * What a computer tells of a conversation. Of its name, agent, branch and Deck, null keeps what was told before and ''
 * takes it away. `told` is when its program saw this, by the program's clock; null when it does not say.
 */
export interface WorkReport {
  issue: string;
  device: string;
  session: string;
  state: WorkState;
  name: string | null;
  agent: string | null;
  branch: string | null;
  deck: string | null;
  told: number | null;
  /** A report that was longer on its way than a newer one changes nothing. */
  late: "ignored" | "counts";
}

/**
 * One row, new or changed. A computer has MAX_WORK of them at most: a new one beyond that is not written, and nothing is
 * changed. `changed_at` moves only with what is shown of the record: its state, name, agent, branch or Deck, or that it
 * is heard of again after it was stale.
 */
export function workWritten(r: WorkReport, now: Date): Sql {
  const { issue, device, session, name, agent, branch, deck, state, told } = r;
  const [at, heard] = [new Date(told ?? now.getTime()).toISOString(), now.toISOString()];
  const one = (column: Sql, given: string | null) =>
    sql`case when ${given} is null then ${column} else nullif(${given}, '') end`;
  return sql`insert into issue_work (issue_id, device_id, session, name, agent, branch, deck, state,
      since, state_at, changed_at, heard_at, told_at)
    select ${issue}, ${device}, ${session}, coalesce(${name}, ''), nullif(${agent}, ''), nullif(${branch}, ''),
      nullif(${deck}, ''), ${state}, ${at}, ${at}, ${heard}, ${heard}, coalesce(${told}, 0)
    where exists (select 1 from issue_work where issue_id = ${issue} and device_id = ${device} and session = ${session})
      or (select count(*) from issue_work where device_id = ${device}) < ${MAX_WORK}
    on conflict (issue_id, device_id, session) do update set
      name = coalesce(${name}, name),
      agent = ${one(sql`agent`, agent)},
      branch = ${one(sql`branch`, branch)},
      deck = ${one(sql`deck`, deck)},
      state = excluded.state,
      state_at = case when state = excluded.state then state_at else excluded.state_at end,
      changed_at = case when state = excluded.state and name = coalesce(${name}, name)
          and agent is ${one(sql`agent`, agent)} and branch is ${one(sql`branch`, branch)}
          and deck is ${one(sql`deck`, deck)} and heard_at > ${staleBefore(now)}
        then changed_at else excluded.changed_at end,
      heard_at = excluded.heard_at,
      told_at = coalesce(${told}, told_at)
    where ${r.late === "counts" ? sql`true` : sql`${told} is null or ${told} >= issue_work.told_at`}`;
}

/** A conversation has ended, unless a newer report of it was taken already. `told`: when its program saw that. */
export const workEnded = (r: Pick<WorkReport, "issue" | "device" | "session" | "told">): Sql =>
  sql`delete from issue_work where issue_id = ${r.issue} and device_id = ${r.device} and session = ${r.session}
    and (${r.told} is null or told_at <= ${r.told})`;

/** Those that one Deck of a computer had told have ended, but for these: pairs of an issue's id and a session. */
export const workEndedBut = (
  device: string,
  deck: string | null,
  still: readonly [issue: string, session: string][],
): Sql =>
  sql`delete from issue_work where device_id = ${device} and deck is ${deck}
    and not exists (select 1 from json_each(${JSON.stringify(still)}) k
      where k.value ->> 0 = issue_work.issue_id and k.value ->> 1 = issue_work.session)`;

// --- What is left behind ---

/** For computers that lose their access to the site: what they told is gone with them. */
export const forgetWorkOf = (deviceIds: Sql): Sql => sql`delete from issue_work where device_id in (${deviceIds})`;

/** The daily cleanup: a computer that is silent for so long has been put away, or its Deck is not used any more. */
export const expireWork = (now: Date): Sql[] => [
  sql`delete from issue_work where heard_at <= ${daysBefore(now, FORGOTTEN_DAYS)}`,
];
