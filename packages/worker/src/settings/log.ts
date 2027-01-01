import { Hono } from "hono";
import { onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import type { AuditAction, AuditActorType, AuditResult } from "../core/audit.ts";
import { all, sql } from "../core/sql.ts";
import { item, items } from "../ui/forms.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { type Icon, icon } from "../ui/icons.ts";
import { more, time, title } from "../ui/parts.ts";
import type { Screen } from "../ui/screen.ts";
import { settings } from "./frame.ts";
import { DONE, LOG_WORDS } from "./log-words.ts";

/** The part of the settings that shows what was done, at /settings/log. */
export const logSettings = new Hono<AppEnv>();

const AT_ONCE = 50;

interface Entry {
  id: string;
  event_at: string;
  actor_type: AuditActorType;
  actor_label: string | null;
  /** An AuditAction, of this version or of an older one. */
  action: string;
  target_type: string;
  target_id: string | null;
  result: AuditResult;
  ip_address: string | null;
  metadata: string | null;
  /** What the page or the link for a secret is called that it is about, as long as it is kept. */
  called: string | null;
  /** The page can be opened. */
  opens: number | null;
  /** Who was made a member, or is none any more. */
  person: string | null;
}

/** The latest entries, or those before the one with that id. One more than are shown tells whether there are others. */
const entriesBefore = (db: D1Database, before: string | undefined): Promise<Entry[]> =>
  all(
    db,
    sql`select e.*, coalesce(a.title, s.label) as called, a.deleted_at is null as opens, u.name as person
      from audit_events e
      left join artifacts a on e.target_type = 'artifact' and a.id = e.target_id
      left join secrets s on e.target_type = 'secret' and s.id = e.target_id
      left join users u on e.target_type = 'project' and u.id = json_extract(e.metadata, '$.user')
      where ${before ? sql`(e.event_at, e.id) < (select event_at, id from audit_events where id = ${before})` : sql`true`}
      order by e.event_at desc, e.id desc limit ${AT_ONCE + 1}`,
  );

logSettings.get("/log", onlyOwner, (c) =>
  settings(c, "log", async (screen) => {
    const t = LOG_WORDS[screen.lang];
    const before = c.req.query("before");
    const found = await entriesBefore(c.env.DB, before);
    const entries = found.slice(0, AT_ONCE);
    const last = found.length > AT_ONCE && entries.at(-1);
    return {
      lead: title(t.about),
      body: html`<section>${items(
        entries.map((entry) => line(screen, entry)),
        t.none,
      )}<p class="ways">${last && more(`/settings/log?before=${last.id}`, t.earlier)}${
        before && more("/settings/log", t.latest)
      }</p></section>`,
    };
  }),
);

const SIGNS: Record<AuditActorType, Icon> = { user: "person", device: "computer", anonymous: "globe", system: "pulse" };

function line({ lang, clock }: Screen, entry: Entry): Html {
  const t = LOG_WORDS[lang];
  const { action, actor_type, actor_label, result, ip_address, event_at } = entry;
  const says = Object.hasOwn(DONE[lang], action) ? DONE[lang][action as AuditAction] : action;
  const about = aboutWhat(entry);
  return item({
    sign: icon(SIGNS[actor_type], 18),
    title: html`${title(says)}${result !== "success" && html` <span class="tag">${t[result]}</span>`}`,
    under: [
      about && html`<b>${about}</b>`,
      actor_label ?? (actor_type === "anonymous" || actor_type === "system" ? t[actor_type] : null),
      time(event_at, clock),
      ip_address,
    ],
  });
}

/** What it was done to, as a link where that leads somewhere. */
function aboutWhat({ target_type, target_id, metadata, called, opens, person }: Entry): Piece {
  const { name, label, key, source, collection } = JSON.parse(metadata ?? "{}") as Record<string, string | undefined>;
  if (target_type === "artifact" && called && opens) return html`<a href="/a/${target_id}">${title(called)}</a>`;
  if (called) return title(called);
  if (target_type === "issue") return html`<a href="/issues/${target_id}">${target_id}</a>`;
  if (target_type === "project") {
    const project = html`<a href="/p/${encodeURIComponent(target_id!)}">${target_id}</a>`;
    return person || key ? html`${project}: ${person ?? key}` : project;
  }
  if (collection) return `${collection} / ${name}`;
  return name ?? label ?? source ?? null;
}
