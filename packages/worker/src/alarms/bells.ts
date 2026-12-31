/**
 * The browsers that ring. An owner lets one ring in their account (settings.ts), and it does for every alarm, while no page
 * of ours is open and whether their computers run or not: the site itself sends it.
 */
import { z } from "zod";
import { passkeyLabel } from "../accounts/passkeys.ts";
import type { Viewer } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { randomId } from "../core/encoding.ts";
import type { Env } from "../core/env.ts";
import { Refusal } from "../core/refusal.ts";
import { seal, unseal } from "../core/sealed.ts";
import { bytesOf } from "../core/signed.ts";
import { all, batch, first, joined, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import type { Lang } from "../ui/lang.ts";
import type { Clock } from "../ui/when.ts";
import { isPushService, type Notice, newSiteKey, type Sent, type SiteKey, type Subscription, send } from "./push.ts";
import { ALARM_WORDS } from "./words.ts";

export interface BellRow extends Subscription {
  id: string;
  user_id: string;
  label: string;
  lang: Lang;
  ahead: number;
  created_at: string;
}

export const bellsOf = (userId: string): Sql<BellRow> =>
  sql`select * from bells where user_id = ${userId} order by created_at, id`;
/** Those of all owners. */
export const OWNERS_BELLS: Sql<BellRow> = sql`select b.* from bells b join users u on u.id = b.user_id where u.role = 'root'
  order by b.created_at, b.id`;

const PURPOSE = "bell key";

/** The key of this site. One that cannot be read any more, as the site has another secret now, takes the bells with it. */
export async function siteKey(db: D1Database, { SESSION_SECRET }: Env): Promise<SiteKey> {
  const stored = async () => {
    const row = await first<{ public_key: string; private_key: string }>(db, sql`select * from bell_key`);
    const privateKey = row && (await unseal(row.private_key, SESSION_SECRET, PURPOSE));
    return privateKey ? { publicKey: row.public_key, privateKey } : undefined;
  };
  const there = await stored();
  if (there) return there;
  const { publicKey, privateKey } = await newSiteKey();
  const box = await seal(privateKey, SESSION_SECRET, PURPOSE);
  const before = await first<{ private_key: string }>(db, sql`select private_key from bell_key`);
  const isStill = before
    ? sql`exists (select 1 from bell_key where private_key = ${before.private_key})`
    : sql`not exists (select 1 from bell_key)`;
  await batch(db, [
    sql`delete from bells where ${isStill}`,
    sql`insert into bell_key (one, public_key, private_key) select 1, ${publicKey}, ${box} where ${isStill}
      on conflict (one) do update set public_key = excluded.public_key, private_key = excluded.private_key`,
  ]);
  // Two may have made one in the same moment: the one that is stored counts.
  return (await stored())!;
}

const bytes = (length: number) =>
  z
    .string()
    .max(200)
    .refine((text) => bytesOf(text)?.length === length, "that is not a key of a browser");

/** What a browser says of itself when it subscribes. */
export const subscriptionSchema = z.object({
  endpoint: z.string().max(2000).refine(isPushService, "that is not the address of a push service that is known here"),
  keys: z.object({ p256dh: bytes(65), auth: bytes(16) }),
});

/** So many browsers of a person ring. */
const MOST = 20;

export async function addBell(
  work: Work,
  { userId, sessionId }: Viewer,
  { endpoint, keys }: z.infer<typeof subscriptionSchema>,
  { lang, ahead }: Pick<Clock, "lang" | "ahead">,
): Promise<void> {
  const { db, request } = work;
  const [id, label, now] = [randomId(), passkeyLabel(request.userAgent ?? ""), new Date().toISOString()];
  const others = await all(db, sql`select id from bells where user_id = ${userId} and endpoint <> ${endpoint}`);
  if (others.length >= MOST)
    throw new Refusal(409, "too_many", `${MOST} browsers ring already. Take one off the list first.`);
  await run(
    db,
    sql`insert into bells (id, user_id, session_id, endpoint, p256dh, auth, label, lang, ahead, created_at)
      values (${id}, ${userId}, ${sessionId}, ${endpoint}, ${keys.p256dh}, ${keys.auth}, ${label}, ${lang}, ${ahead}, ${now})
      on conflict (endpoint) do update set user_id = excluded.user_id, session_id = excluded.session_id,
        p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, lang = excluded.lang, ahead = excluded.ahead`,
  );
  await audit(work, "bell.add", { type: "bell", id }, { metadata: { label } });
}

export async function removeBell(work: Work, { userId }: Viewer, id: string): Promise<void> {
  const row = await first<{ label: string }>(
    work.db,
    sql`delete from bells where id = ${id} and user_id = ${userId} returning label`,
  );
  if (row) await audit(work, "bell.remove", { type: "bell", id }, { metadata: { label: row.label } });
}

/** Rings each of them with what `says` gives in its language, and forgets those that are gone. Returns how many rang. */
export async function ring(
  db: D1Database,
  env: Env,
  bells: readonly BellRow[],
  says: (lang: Lang) => Notice,
): Promise<number> {
  if (!bells.length) return 0;
  const key = await siteKey(db, env);
  const sent: Sent[] = await Promise.all(bells.map((bell) => send(bell, says(bell.lang), key)));
  const gone = bells.filter((_, i) => sent[i] === "gone");
  if (gone.length)
    await run(
      db,
      sql`delete from bells where id in (${joined(
        gone.map(({ id }) => sql`${id}`),
        ", ",
      )})`,
    );
  return sent.filter((one) => one === "sent").length;
}

/** To hear whether they do. Says how many of theirs rang, and of how many. */
export async function tryBells({ db, env }: Work, { userId }: Viewer): Promise<{ rang: number; of: number }> {
  const bells = await all(db, bellsOf(userId));
  const rang = await ring(db, env, bells, (lang) => {
    const t = ALARM_WORDS[lang];
    return { title: t.trying, body: t.tryingSays, url: "/account#bells", tag: "try" };
  });
  return { rang, of: bells.length };
}
