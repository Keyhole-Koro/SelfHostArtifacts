/**
 * What was made for an issue is received by one person (`receiver`): the owner, or whom the owner names. While the issue
 * is in review they look at what the agent hands over (its report), and receive it or give it back. Only they themselves
 * say so, on a screen: what a computer sends, an agent may have made up, and one that receives its own work would ask
 * nobody any more.
 *
 * Received, the issue is done, unless a pull request of it is not merged yet. Then it stays in review with
 * `accepted_at` until GitHub tells of the merge (pulls.ts), and an agent finds it by that and merges. This site writes
 * nothing to GitHub. It holds for what they have seen: it ends when the issue leaves the review (states.ts), and when
 * something is pushed to one of its pull requests.
 *
 * Given back, the issue goes on with what they wrote: in the conversation that works on it, or as one that is up next.
 */
import { type IssueState, STATE_NAMES } from "@codesk/shared";
import { isOwnerInPerson, projectVisibleTo, whoSeesProject } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { all, first, NOTHING, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader, Work } from "../core/work.ts";
import { remark } from "./comments.ts";
import { isOnItsWay } from "./pulls.ts";
import { openQuestions, waitAgain } from "./questions.ts";
import { ISSUES_BY_KEY, type IssueRow, keyOf, type RefRow } from "./rows.ts";
import { moveTo } from "./states.ts";
import { staleBefore } from "./work.ts";
import { changing, tell } from "./writing.ts";

/** Whether whoever asks is the one who receives it. */
export const isReceiver = ({ actor }: Pick<Reader, "actor">, { receiver }: Pick<IssueRow, "receiver">): boolean =>
  receiver === null ? isOwnerInPerson(actor) : actor.type === "user" && actor.id === receiver;

/** The same of the issue `i` of a query. */
const isTheirs = (actor: Actor): Sql =>
  sql`(case when i.receiver is null then ${isOwnerInPerson(actor) ? 1 : 0} else i.receiver is ${actor.type === "user" ? actor.id : null} end)`;

function checkReceiver(work: Work, issue: IssueRow): void {
  if (isReceiver(work, issue)) return;
  throw new Refusal(403, "not_receiver", `${keyOf(issue)} is received by somebody else.`, about(issue));
}

const about = (issue: IssueRow): { issue: string; state: IssueState } => ({ issue: keyOf(issue), state: issue.state });

function checkInReview(issue: IssueRow): void {
  if (issue.state === "in_review") return;
  const says = `${keyOf(issue)} is ${STATE_NAMES[issue.state]}: there is nothing to receive.`;
  throw new Refusal(409, "not_in_review", says, about(issue));
}

/** `version`: that of the issue as they have seen it. */
export const accept = (work: Work, issue: IssueRow, version: number): Promise<void> =>
  changing(work, issue, async (change) => {
    const { issue: now, fields, at } = change;
    checkReceiver(work, now);
    if (now.accepted_at) return;
    checkInReview(now);
    if (now.version !== version)
      throw new Refusal(
        409,
        "made_meanwhile",
        `${keyOf(now)} has changed since you looked at it. Look at it again before you receive it.`,
        about(now),
      );
    tell(change, "accepted", {});
    const refs = await all<RefRow>(work.db, sql`select * from issue_refs where issue_id = ${now.id}`);
    if (!refs.some(isOnItsWay)) moveTo(change, "done");
    // They had put it on their list to look at it, and now they have. What an agent asks still waits for its answer.
    else if (now.decision_at && !(await openQuestions(work.db, now.id)).length) fields.decision_at = null;
    fields.accepted_at = at;
    fields.accepted_by = change.by.userId;
  });

/** They take that back: it waits for them again, also when it was done with that. */
export const takeBack = (work: Work, issue: IssueRow): Promise<void> =>
  changing(work, issue, async (change) => {
    const { issue: now, fields, statements } = change;
    checkReceiver(work, now);
    if (!now.accepted_at) return;
    fields.accepted_at = null;
    fields.accepted_by = null;
    tell(change, "unaccepted", {});
    if (now.state !== "done") return;
    moveTo(change, "in_review");
    statements.push(waitAgain(now.id));
  });

/** `body`: what is to be other than it is. */
export const giveBack = (work: Work, issue: IssueRow, body: string): Promise<void> =>
  changing(work, issue, async (change) => {
    const { issue: now, fields, statements, at } = change;
    checkReceiver(work, now);
    checkInReview(now);
    statements.push(...remark(work.config.origins, change, body));
    tell(change, "returned", {});
    const isWorkedOn = await first(
      work.db,
      sql`select 1 from issue_work w join devices d on d.id = w.device_id and d.revoked_at is null
        where w.issue_id = ${now.id} and w.heard_at > ${staleBefore(new Date(at))}`,
    );
    moveTo(change, isWorkedOn ? "in_progress" : "todo");
    // Nobody is there who would go on with it, so whichever agent is free does (reviewed.ts). Only the owner starts agents.
    if (!isWorkedOn && isOwnerInPerson(work.actor)) fields.reviewed_at = at;
  });

/** The owner names who receives it, of those who see its project. Null: they do so themselves. */
export const nameReceiver = (work: Work, issue: IssueRow, id: string | null): Promise<void> =>
  changing(work, issue, async (change) => {
    const { issue: now, fields } = change;
    const person =
      id === null
        ? undefined
        : await first<{ id: string; name: string; role: string }>(
            work.db,
            sql`select u.id, u.name, u.role from users u where u.id = ${id} and ${whoSeesProject(now.project)}`,
          );
    if (id !== null && !person)
      throw new Refusal(400, "no_receiver", `Nobody of that name sees ${now.project} (any more).`);
    const receiver = person && person.role !== "root" ? person.id : null;
    if (receiver === now.receiver) return;
    fields.receiver = receiver;
    tell(change, "receiver", { to: receiver && person!.name });
  });

/** Somebody who can receive what is made in a project. */
export interface Person {
  id: string;
  name: string;
  /** They are the owner, who does so as long as nobody else is named. */
  owns: number;
}

/** Of a project, for the owner, who names one of them: the owner first. */
export const receiversQuery = ({ actor }: Pick<Reader, "actor">, project: string): Sql<Person> =>
  isOwnerInPerson(actor)
    ? sql`select u.id, u.name, u.role = 'root' as owns from users u where ${whoSeesProject(project)}
        order by owns desc, u.name, u.id`
    : NOTHING;

/** An issue in review, as the one who looks at one after the other has it in their list. */
export interface ToReceive {
  key: string;
  title: string;
  priority: number;
  /** Since when it is in review: for one that was brought here so, since then. That it was received for a while is no matter. */
  since: string;
  /** The reader receives it. */
  theirs: number;
  /** The name of who does; null: the owner. */
  receiver: string | null;
  /** When it was received. It waits for its merge since. */
  accepted_at: string | null;
}

/** All in review in a project: first what the reader receives, and there what is urgent, then what has waited longest. */
export const toReceiveQuery = ({ actor }: Pick<Reader, "actor">, project: string): Sql<ToReceive> =>
  sql`select t.key || '-' || i.number as key, i.title, i.priority, u.name as receiver, i.accepted_at,
      ${isTheirs(actor)} as theirs,
      coalesce((select max(e.at) from issue_events e where e.issue_id = i.id and (e.kind in ('created', 'imported')
        or (e.kind = 'state' and json_extract(e.detail, '$.to') = 'in_review' and not exists (select 1 from issue_events u
          where u.issue_id = e.issue_id and u.at = e.at and u.kind = 'unaccepted')))), i.created_at) as since
    from ${ISSUES_BY_KEY} left join users u on u.id = i.receiver
    where i.project = ${project} and i.state = 'in_review' and i.deleted_at is null
      and ${projectVisibleTo(actor, sql`i.project`)}
    order by i.accepted_at is not null, theirs desc, case i.priority when 0 then 5 else i.priority end, since, i.number`;

/** How many are in review in a project, and how many of them the reader has still to receive. */
export interface InReview {
  all: number;
  theirs: number;
}
export const inReviewQuery = ({ actor }: Pick<Reader, "actor">, project: string): Sql<InReview> =>
  sql`select count(*) as "all", coalesce(sum(i.accepted_at is null and ${isTheirs(actor)}), 0) as theirs from issues i
    where i.project = ${project} and i.state = 'in_review' and i.deleted_at is null
      and ${projectVisibleTo(actor, sql`i.project`)}`;
