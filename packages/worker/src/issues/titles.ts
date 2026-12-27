/** The issues and pages that texts name, by their titles. */
import { type IssueState, isClosed, issueRef, pageIdsIn } from "@rolltop/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import { allOf, among, type Sql, sql } from "../core/sql.ts";
import type { Reader, Work } from "../core/work.ts";
import { issuesNamed } from "./rows.ts";

/** Undefined for what is not there, or not open to whoever reads. */
export interface Titles {
  issue(key: string): { title: string; closed: boolean } | undefined;
  page(id: string): string | undefined;
}

/** How many issues one page looks up. */
const MANY = 1000;

export interface NamedIssue {
  key: string;
  title: string;
  state: IssueState;
}
export interface NamedPage {
  id: string;
  title: string;
}

/** What asks for them, for a screen that has more to ask: first for the issues, then for the pages. */
export function titleQueries(
  { actor }: Reader,
  texts: readonly string[],
  origins: readonly string[],
): [issues: Sql<NamedIssue>, pages: Sql<NamedPage>] {
  const text = texts.join("\n");
  const keys = [...text.matchAll(/(?<![A-Za-z0-9_-])[A-Z][A-Z0-9]{1,9}-\d{1,7}(?![A-Za-z0-9_])/g)].map(([key]) => key);
  const refs = [...new Set(keys)].slice(0, MANY).map((key) => issueRef(key)!);
  return [
    sql`select distinct t.key || '-' || i.number as key, i.title, i.state from ${issuesNamed(refs)}
      where i.deleted_at is null and ${projectVisibleTo(actor, sql`i.project`)}`,
    // The plus keeps SQLite from going through all pages that are not in the trash.
    sql`select a.id, a.title from artifacts a
      where a.id in ${among(pageIdsIn(text, origins))} and +a.deleted_at is null and ${visibleTo(actor)}`,
  ];
}

export function titlesFrom(issues: readonly NamedIssue[] = [], pages: readonly NamedPage[] = []): Titles {
  const byKey = new Map(issues.map(({ key, title, state }) => [key, { title, closed: isClosed(state) }]));
  const byId = new Map(pages.map(({ id, title }) => [id, title]));
  return { issue: (key) => byKey.get(key), page: (id) => byId.get(id) };
}

export async function titlesIn(work: Work, texts: readonly string[]): Promise<Titles> {
  const queries = titleQueries(work, texts, work.config.origins);
  return titlesFrom(...(await allOf(work.db, queries)));
}
