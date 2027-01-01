import type { Shape } from "@codesk/shared";
import { type Sql, sql } from "../core/sql.ts";

/** For issues; for pages that one reads from the first to the last; for those of which one wants to see the last. */
export const STANDARDS = ["work", "read", "log"] as const;
export type Standard = (typeof STANDARDS)[number];

/** So many pages make a log. */
export const LOG = 8;

/**
 * The front that fits a project by what there is in it; null while there is nothing. The one that it starts with is kept,
 * so that a front never turns into another one under its reader because somebody filed an issue.
 *
 * Pages are a log when nobody has given them an order to be read in: none stands under another or came in a set, all stand
 * as they came, and it took more than a day until all were there.
 */
export const standardFor = (project: string): Sql =>
  sql`case when exists (select 1 from issues where project = ${project} and deleted_at is null) then 'work' else (
    select case when count(*) = 0 then null
        when count(*) >= ${LOG} and count(parent) + count(set_id) = 0
          and julianday(max(created_at)) - julianday(min(created_at)) > 1
          and group_concat(id order by position, created_at) = group_concat(id order by created_at, position) then 'log'
        else 'read' end
      from artifacts where project = ${project} and deleted_at is null) end`;

export const NO_BLOCKS: Shape = { v: 1, frame: {} };

/** What counts of an issue that somebody works on, or will: a row says of these what there is to say. */
const OF_WORK = ["title", "key", "waiting", "reviewed", "priority", "boxes", "pulls", "updated"];

/** Their blocks have no titles: a block without one is named after what it shows, in the language of whoever reads it. */
export const STANDARD_SHAPES: Record<Standard, Shape> = {
  work: {
    v: 1,
    frame: {
      header: [
        {
          id: "now",
          show: "facts",
          items: [{ of: "issues", take: "count", where: { state: ["in_review", "in_progress"] } }],
        },
      ],
      left: [{ id: "changed", show: "list", of: "pages", sort: "-updated", limit: 5 }],
      centre: [
        { id: "ask", show: "ask" },
        {
          id: "work",
          show: "list",
          of: "issues",
          fields: OF_WORK,
          where: { state: ["in_review", "in_progress"] },
          group: "state",
          limit: 20,
        },
        // Those that wait for an answer stand above already, and nobody can begin with them.
        {
          id: "next",
          show: "list",
          of: "issues",
          fields: OF_WORK,
          where: { state: ["todo", "backlog"], waiting: false },
          limit: 5,
        },
      ],
    },
  },
  read: {
    v: 1,
    frame: {
      left: [{ id: "pages", show: "list", of: "pages", as: "tree" }],
      centre: [{ id: "page", show: "page", page: "stopped" }],
      footer: [{ id: "steps", show: "steps" }],
    },
  },
  log: {
    v: 1,
    frame: {
      left: [{ id: "months", show: "list", of: "pages", fields: ["title", "created"], group: "created", limit: 100 }],
      centre: [{ id: "newest", show: "page", page: "newest" }],
    },
  },
};
