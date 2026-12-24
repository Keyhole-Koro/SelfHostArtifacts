import type { Shape } from "@artifact/shared";

export type Standard = "work" | "read";

/**
 * The front that a project starts with, by what there is in it; none while there is nothing. It is chosen once and then
 * kept, so that a front never turns into another one under its reader because somebody filed an issue.
 */
export function standardFor({ pages, issues }: { pages: number; issues: number }): Standard | undefined {
  if (issues) return "work";
  return pages ? "read" : undefined;
}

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
          where: { state: ["in_review", "in_progress"] },
          group: "state",
          limit: 20,
        },
        // Those that wait for an answer stand above already, and nobody can begin with them.
        { id: "next", show: "list", of: "issues", where: { state: ["todo", "backlog"], waiting: false }, limit: 5 },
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
};
