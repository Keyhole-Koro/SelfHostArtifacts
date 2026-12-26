/**
 * What the answer to an agent says besides, when it asked for something else: that the user left a wish for the front of the
 * project, or else that something about the project is worth a thought. An agent that never asks for the front would hear
 * of neither. Only the API gives such answers, and whoever signs a request to it works for the owner.
 */
import { type Noted, STANDARD_IS_FOR } from "@artifact/shared";
import { attempt } from "../core/attempt.ts";
import { daysBefore } from "../core/days.ts";
import { first, run, type Sql, sql } from "../core/sql.ts";
import { shortened } from "../core/text.ts";
import type { Work } from "../core/work.ts";
import { OPEN_QUESTION } from "../issues/rows.ts";
import { type Standard, standardFor } from "./standard.ts";

/** A wish is told until somebody has dealt with it, but a hint only once in so many days. */
const DAYS_BETWEEN_HINTS = 14;
/** So many questions that the owner can answer only by typing are worth a hint. */
const MANY = 5;

interface NoteRow {
  wish: string | null;
  /** Null: no hint is due, or nobody has opened the front yet. */
  standard: Standard | null;
  newest: number | null;
  pages: number;
  filed: number;
  /** Open questions without choices, counted up to MANY. */
  typed: number;
}

/**
 * The few issues that wait anywhere are found by the index on decision_at: the "+" keeps SQLite from going through all
 * those of the project instead.
 */
export const noteQuery = (project: string, now: Date): Sql =>
  sql`select f.standard, f.newest,
      (select text from front_wishes where project = p.name and done_at is null order by id limit 1) as wish,
      exists (select 1 from artifacts where project = p.name and deleted_at is null) as pages,
      exists (select 1 from issues where project = p.name and deleted_at is null) as filed,
      (select count(*) from (select 1 from issues i join issue_comments c on c.issue_id = i.id
        where i.decision_at > '' and +i.project = ${project} and i.deleted_at is null
          and ${OPEN_QUESTION} and c.choices is null limit ${MANY})) as typed
    from (select ${project} as name) p left join fronts f on f.project = p.name
      and coalesce(f.hinted_at, '') < ${daysBefore(now, DAYS_BETWEEN_HINTS)}`;

/** What to add to the answer about this project. Whatever goes wrong here, that answer is as good without it. */
export async function noteOn(work: Work, project: string | null | undefined, to: "change" | "list"): Promise<Noted> {
  const note = project && (await attempt("note", () => noteIn(work, project, to)));
  return note ? { note } : {};
}

async function noteIn({ db, later }: Work, project: string, to: "change" | "list"): Promise<string | undefined> {
  const now = new Date();
  const { wish, ...row } = (await first<NoteRow>(db, noteQuery(project, now)))!;
  if (wish)
    return `The user left a wish for the front of ${project}: “${shortened(wish, 120)}”. front_read shows it (artifact front read in a shell).`;
  // Programs that show issues read lists all day long, and would use up a hint that nobody sees.
  const hint = to === "change" ? hintIn(project, row) : undefined;
  if (hint)
    later("note: hinted", () =>
      run(db, sql`update fronts set hinted_at = ${now.toISOString()} where project = ${project}`),
    );
  return hint;
}

function hintIn(project: string, { standard, newest, pages, filed, typed }: Omit<NoteRow, "wish">): string | undefined {
  if (!standard) return undefined;
  const fits = standardFor({ counts: { pages }, hasIssues: !!filed });
  // Once somebody has changed the front, or found that it is good as it is, that holds.
  if (!newest && fits && fits !== standard)
    return `${project} still has the front for ${STANDARD_IS_FOR[standard]} that it began with, though the one for ${STANDARD_IS_FOR[fits]} may fit better by now. front_read tells how to judge that (artifact front read --guide in a shell).`;
  if (typed === MANY)
    return `In ${project}, ${MANY} or more questions wait for the user with no choices to tap (issue_list with waiting). Where an answer can be picked, give yours some: issue_comment with edit, choices and recommended.`;
  return undefined;
}
