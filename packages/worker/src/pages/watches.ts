import { all, among, run, type Sql, sql } from "../core/sql.ts";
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

/** Those among these targets that whoever asks watches, in the column `target`. Only people watch anything. */
export const watchingQuery = ({ actor }: Pick<Reader, "actor">, targets: string[]): Sql =>
  sql`select target from watches where user_id = ${actor.type === "user" ? actor.id : null} and target in ${among(targets)}`;

export async function watching(reader: Reader, targets: string[]): Promise<Set<string>> {
  const rows = await all<{ target: string }>(reader.db, watchingQuery(reader, targets));
  return new Set(rows.map(({ target }) => target));
}
