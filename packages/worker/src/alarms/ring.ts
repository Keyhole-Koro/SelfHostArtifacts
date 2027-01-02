/**
 * When an alarm rings. Every few minutes the site looks at the alarms (cron.ts), and rings for what has come since it last
 * did: that one was found, or that it waits for the owner. So nobody who changes an issue has to think of it, and what
 * happens within a moment rings once. What the owner does not take up rings again, but by day.
 */
import { attempt } from "../core/attempt.ts";
import type { Env } from "../core/env.ts";
import { all, run } from "../core/sql.ts";
import type { Lang } from "../ui/lang.ts";
import { type Clock, nextHour } from "../ui/when.ts";
import { OWNERS_BELLS, ring } from "./bells.ts";
import type { Notice } from "./push.ts";
import { firstLine } from "./says.ts";
import { hasRung, type RingRow, ringing } from "./store.ts";
import { ALARM_WORDS } from "./words.ts";

/**
 * When it looks whether an alarm is to ring; the other time in wrangler.toml is that of the daily cleanup. It is not in
 * index.ts: what that exports has to be a handler, or `wrangler dev` does not start.
 */
export const EVERY_FEW_MINUTES = "*/5 * * * *";

const HOUR = 3600_000;
/** What was just found may ask something in a moment, when its run has ended. That rings once. */
const MOMENT = 60_000;
/** What waits for the owner rings once more after so long, unless they have looked at it, */
const AGAIN = 3 * HOUR;
/** and each morning at this hour, where they are. */
export const MORNING = 8;
const NIGHT = 22;

/** Whether it rings now: for something new, or once more for the same. */
export function rings(alarm: RingRow, { now, ahead }: Pick<Clock, "now" | "ahead">): "new" | "again" | undefined {
  const { waits, newest, told, rang_at, times, seen_at, quiet_until } = alarm;
  if (quiet_until && Date.parse(quiet_until) > now) return undefined;
  if (newest > (told ?? "")) return waits || now - Date.parse(newest) >= MOMENT ? "new" : undefined;
  if (!waits || !rang_at || now - Date.parse(rang_at) < AGAIN) return undefined;
  const morning = nextHour(MORNING, { now, ahead }) - 24 * HOUR;
  if (Date.parse(rang_at) < morning) return "again";
  const isNight = now >= morning + (NIGHT - MORNING) * HOUR;
  return times === 1 && !isNight && !(seen_at && seen_at >= rang_at) ? "again" : undefined;
}

export const noticeOf =
  ({ key, title, project, waits, asks }: RingRow, why: "new" | "again") =>
  (lang: Lang): Notice => {
    const t = ALARM_WORDS[lang];
    const says = waits ? (why === "again" ? t.waitsStill : t.waitsNow) : t.found;
    const about = waits ? (asks === null ? t.toReceive : firstLine(asks)) : "";
    return {
      title: says,
      body: [`${project}: ${title}`, about].filter(Boolean).join("\n"),
      url: `/issues/${key}`,
      tag: key,
    };
  };

/** Rings for all alarms that are to ring now. One that no browser has taken rings the next time. */
export async function ringAll(env: Env, now = Date.now()): Promise<void> {
  const db = env.DB;
  const alarms = await ringing(db);
  if (!alarms.length) return;
  const bells = await all(db, OWNERS_BELLS);
  const newest = bells.at(-1);
  if (!newest) return;
  for (const alarm of alarms) {
    const why = rings(alarm, { now, ahead: newest.ahead });
    if (!why) continue;
    await attempt(`the ring of ${alarm.key}`, async () => {
      if (await ring(db, env, bells, noticeOf(alarm, why))) await run(db, hasRung(alarm, new Date(now).toISOString()));
    });
  }
}
