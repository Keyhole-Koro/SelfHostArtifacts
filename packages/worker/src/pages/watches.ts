import { all, among, run, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";

// Who wants to hear of what: of a page, or of everything in a project.

export const pageTarget = (id: string) => `a:${id}`;
export const projectTarget = (name: string) => `p:${name}`;

export async function setWatch(db: D1Database, userId: string, target: string, on: boolean): Promise<void> {
  await run(
    db,
    on
      ? sql`insert or ignore into watches (user_id, target, created_at)
          values (${userId}, ${target}, ${new Date().toISOString()})`
      : sql`delete from watches where user_id = ${userId} and target = ${target}`,
  );
}

/** Those among these targets that whoever asks watches. */
export async function watching({ db, actor }: Reader, targets: string[]): Promise<Set<string>> {
  if (actor.type !== "user") return new Set();
  const rows = await all<{ target: string }>(
    db,
    sql`select target from watches where user_id = ${actor.id} and target in ${among(targets)}`,
  );
  return new Set(rows.map((row) => row.target));
}
