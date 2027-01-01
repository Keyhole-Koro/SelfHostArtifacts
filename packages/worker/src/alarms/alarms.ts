/**
 * Alarms: issues that cannot wait. Each stands at the top of every screen of the owner until it is over (line.ts).
 *
 * If everything were urgent, nothing would be. So only two make an alarm: the owner, who gives an issue the priority
 * "urgent", and a check on GitHub to which they have said yes (issues/run-rules.ts). An agent that finds something asks.
 * And only two end one that a check has found: that check, once it finds it no more, and the owner. An agent that takes it
 * for done may be wrong, and then nobody would look again.
 */
import { type IssueState, isClosed, PRIORITY_NAMES } from "@codesk/shared";
import { isOwnerInPerson } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { run } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { keyOf } from "../issues/rows.ts";
import type { Change } from "../issues/writing.ts";
import type { Screen } from "../ui/screen.ts";
import { alarmOf, lower, raise, seen } from "./store.ts";

export const URGENT = PRIORITY_NAMES.indexOf("urgent");

/** What the new priority and state of an issue mean for its alarm, or for one that it is to become. */
export async function changeAlarm({ db, actor }: Work, change: Change, state: IssueState): Promise<void> {
  const { issue, fields, statements, at } = change;
  const closes = isClosed(state) && !isClosed(issue.state);
  if (isOwnerInPerson(actor)) {
    if (fields.priority !== undefined)
      statements.push(fields.priority === URGENT ? raise(issue.id, at, { told: true }) : lower(issue.id));
    return;
  }
  if (fields.priority === undefined && !closes) return;
  const alarm = await alarmOf(db, issue.id);
  if (!alarm) return;
  if (fields.priority !== undefined && fields.priority !== URGENT)
    throw new Refusal(
      409,
      "alarm",
      `${keyOf(issue)} is an alarm, and only the owner says that it is none. Tell them on the issue what you have found, and ask.`,
    );
  if (closes && alarm.watched)
    throw new Refusal(
      409,
      "alarm",
      `${keyOf(issue)} is an alarm of a check on GitHub. It is closed once that check finds it no more, or by the owner. Say on the issue what you have done; if it is none after all, ask the owner.`,
    );
}

/** The owner has these before their eyes now: what they have seen does not ring once more today (ring.ts). */
export function noteSeen({ db, later }: Work, { viewer }: Pick<Screen, "viewer">, key?: string): void {
  const keys = viewer.alarms.map((alarm) => alarm.key).filter((one) => !key || one === key);
  if (keys.length) later("what was seen of the alarms", () => run(db, seen(keys, new Date().toISOString())));
}
