import { type Sql, sql } from "../core/sql.ts";

/**
 * The pages that the daily cleanup empties from the trash, where they are since before `cutoff`. What belongs to a page
 * goes with it, before the page does: `delete from labels where artifact_id in ${purged(cutoff)}`.
 */
export const purged = (cutoff: string): Sql =>
  sql`(select id from artifacts where deleted_at is not null and deleted_at <= ${cutoff})`;
