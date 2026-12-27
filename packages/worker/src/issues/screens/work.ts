import { type IssueState, type IssueWork, issueRef } from "@rolltop/shared";
import { Hono } from "hono";
import { projectVisibleTo } from "../../access/access.ts";
import { stillSignedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { allOf, NOTHING, sql } from "../../core/sql.ts";
import { screenOf } from "../../ui/screen.ts";
import { issuesNamed } from "../rows.ts";
import { allWork, decksQuery, withKey, workPulse } from "../work.ts";
import { workMark, workPart } from "../work-marks.ts";

/**
 * What a screen that stays open asks for when only the conversations on issues stand otherwise (fronts/pulse.ts): the
 * marks of all issues that are worked on, and all that the issues say of them which the screen names with `all` (the one
 * that it is about, or that is open beside a list). The script puts them into their places (ui/frame/marks.browser.ts).
 * It reads the conversations and no issue, tens of rows, where the screen would read thousands.
 */
export const workScreen = new Hono<AppEnv>();

/** A screen shows one issue as a whole, and a few more could. */
const MOST = 4;

workScreen.get("/work", stillSignedIn, async (c) => {
  const { work } = c.var;
  const screen = screenOf(c);
  const now = new Date();
  const named = [...new Set(c.req.queries("all") ?? [])].flatMap((key) => issueRef(key) ?? []).slice(0, MOST);
  const [records, [pulse], issues, decks] = await allOf(work.db, [
    allWork(work, now),
    workPulse(work),
    named.length
      ? sql<{
          key: string;
          state: IssueState;
        }>`select t.key || '-' || i.number as key, i.state from ${issuesNamed(named)}
          where i.deleted_at is null and ${projectVisibleTo(work.actor, sql`i.project`)}`
      : NOTHING,
    named.length ? decksQuery(work) : NOTHING,
  ]);
  const of = new Map<string, IssueWork[]>();
  for (const { key, ...one } of withKey(records, now)) of.set(key, [...(of.get(key) ?? []), one]);
  return c.json({
    now: pulse?.w ?? "-",
    marks: Object.fromEntries([...of].map(([key, those]) => [key, String(workMark(those, screen) ?? "")])),
    whole: Object.fromEntries(
      issues.map(({ key, state }) => [key, String(workPart(key, state, of.get(key) ?? [], decks, screen) || "")]),
    ),
  });
});
