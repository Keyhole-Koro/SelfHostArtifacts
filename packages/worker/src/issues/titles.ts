/** The issues and pages that texts name, by their titles. */
import { isClosed, issueRef, pageIdsIn } from "@artifact/shared";
import { visibleTo } from "../access/access.ts";
import { all, among, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { keyOf } from "./rows.ts";
import { findIssues } from "./store.ts";

/** Undefined for what is not there, or not open to whoever reads. */
export interface Titles {
  issue(key: string): { title: string; closed: boolean } | undefined;
  page(id: string): string | undefined;
}

/** How many issues one page looks up. */
const MANY = 1000;

export async function titlesIn(work: Work, texts: string[]): Promise<Titles> {
  const text = texts.join("\n");
  const keys = [...text.matchAll(/(?<![A-Za-z0-9_-])[A-Z][A-Z0-9]{1,9}-\d{1,7}(?![A-Za-z0-9_])/g)].map(([key]) => key);
  const refs = [...new Set(keys)].slice(0, MANY).map((key) => issueRef(key)!);
  const ids = pageIdsIn(text, work.config.origin);
  const [issues, pages] = await Promise.all([
    findIssues(work, refs),
    ids.length
      ? all<{ id: string; title: string }>(
          work.db,
          sql`select a.id, a.title from artifacts a
            where a.deleted_at is null and a.id in ${among(ids)} and ${visibleTo(work.actor)}`,
        )
      : [],
  ]);
  const byKey = new Map(issues.map((issue) => [keyOf(issue), { title: issue.title, closed: isClosed(issue.state) }]));
  const byId = new Map(pages.map(({ id, title }) => [id, title]));
  return { issue: (key) => byKey.get(key), page: (id) => byId.get(id) };
}
