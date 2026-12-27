/**
 * What belongs to an issue beside other issues: pull requests, commits, pages of this site and other addresses, linked by
 * hand or because its texts name them. And the pictures that its texts show.
 */
import { type IssueUpdate, pageIdsIn } from "@rolltop/shared";
import { all, among, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { event, type Stamp } from "./history.ts";
import { keyOf, type RefRow } from "./rows.ts";
import { type Change, tell } from "./writing.ts";

/** The page of this site that an address names. `origins` are those that the site has and had (core/env.ts). */
export function pageNamed(address: string, origins: readonly string[]): string | undefined {
  const site = origins.find((origin) => address.startsWith(`${origin}/a/`));
  return site && /^\/a\/([0-9a-z]{16})(?![0-9a-z])/.exec(address.slice(site.length))?.[1];
}

/**
 * What kind of thing an address is, and the page of this site that it names. A page is known by its id: what stands in the
 * database may have an address of the site from before.
 */
export function refKind(address: string, origins: readonly string[]): Pick<RefRow, "url" | "kind" | "page_id"> {
  const page = pageNamed(address, origins);
  if (page) return { url: `${origins[0]}/a/${page}`, kind: "page", page_id: page };
  const pull = /^(https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+)(?:[/?#].*)?$/.exec(address)?.[1];
  if (pull) return { url: pull, kind: "pull", page_id: null };
  const isCommit = /^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/commit\/[0-9a-f]{7,64}$/.test(address);
  return { url: address, kind: isCommit ? "commit" : "link", page_id: null };
}

/** Links addresses by hand: they stay, whatever a pull request or a text says later. `has`: what is linked already. */
export const addRefs = (
  origins: readonly string[],
  stamp: Stamp,
  links: { url: string; title?: string }[] = [],
  has: RefRow[] = [],
): Sql[] =>
  links.flatMap(({ url: address, title }) => {
    const named = refKind(address, origins);
    const { kind, page_id } = named;
    const url = has.find((ref) => page_id && ref.page_id === page_id)?.url ?? named.url;
    const there = has.some((ref) => ref.url === url && !ref.unlinked);
    const added = sql`insert into issue_refs (issue_id, url, kind, title, page_id, created_at, updated_at)
      values (${stamp.issueId}, ${url}, ${kind}, ${title || null}, ${page_id}, ${stamp.at}, ${stamp.at})
      on conflict (issue_id, url) do update set title = coalesce(excluded.title, title), named = 0, imported = 0,
        unlinked = 0`;
    return there ? [added] : [added, event(stamp, "ref", { url, title: title || undefined })];
  });

/** Links addresses, and takes some off. Returns what else there is to say. */
export async function changeRefs(work: Work, change: Change, update: IssueUpdate): Promise<string[]> {
  const { links = [], remove_links: off = [] } = update;
  if (!links.length && !off.length) return [];
  const { issue, statements } = change;
  const { origins } = work.config;
  const refs = await all<RefRow>(work.db, sql`select * from issue_refs where issue_id = ${issue.id}`);
  statements.push(...addRefs(origins, change, links, refs));
  const notes: string[] = [];
  for (const address of off) {
    const { url, page_id } = refKind(address, origins);
    const isIt = (one: RefRow) => (page_id ? one.page_id === page_id : one.url === url || one.url === address);
    const ref = refs.find((one) => isIt(one) && !one.unlinked);
    if (!ref) {
      notes.push(`${url} was not linked with ${keyOf(issue)}.`);
      continue;
    }
    // News of a pull request that somebody took off does not bring it back.
    const isNews = ref.kind === "pull" || ref.kind === "commit";
    statements.push(sql`${isNews ? sql`update issue_refs set unlinked = 1` : sql`delete from issue_refs`}
      where issue_id = ${issue.id} and url = ${ref.url}`);
    tell(change, "unref", { url, title: ref.title ?? undefined });
  }
  return notes;
}

/** An issue is linked with this page already, under whichever address of the site. */
export const isLinked = (issueId: string, page: Sql): Sql =>
  sql`exists (select 1 from issue_refs r where r.issue_id = ${issueId} and r.page_id = ${page})`;

/** What texts name: the ids of pages of this site, and the hashes of pictures. */
interface Named {
  pages: string[];
  pictures: string[];
}

export const namedIn = (texts: string[], origins: readonly string[]): Named => ({
  pages: [...new Set(texts.flatMap((text) => pageIdsIn(text, origins)))],
  pictures: [
    ...new Set(texts.flatMap((text) => [...text.matchAll(/\/issues\/files\/([0-9a-f]{64})\./g)].map((m) => m[1]!))),
  ],
});

/** Links the pages that a text names, and knows its pictures to be in use. */
export const mention = (
  origins: readonly string[],
  { issueId, at }: Omit<Stamp, "by">,
  { pages, pictures }: Named,
): Sql[] => [
  ...(pages.length
    ? [
        sql`insert or ignore into issue_refs (issue_id, url, kind, title, named, page_id, created_at, updated_at)
          select ${issueId}, ${`${origins[0]}/a/`} || a.id, 'page', a.title, 1, a.id, ${at}, ${at}
          from artifacts a where a.id in ${among(pages)} and not ${isLinked(issueId, sql`a.id`)}`,
      ]
    : []),
  ...(pictures.length
    ? [
        sql`insert or ignore into issue_file_uses (sha256, issue_id)
          select value, ${issueId} from json_each(${JSON.stringify(pictures)})`,
      ]
    : []),
];

/** `what`, a piece of SQL, is still somewhere in the texts of an issue. */
const said = (issueId: string, what: Sql): Sql =>
  sql`(exists (select 1 from issues i where i.id = ${issueId} and instr(i.body, ${what}))
    or exists (select 1 from issue_comments c where c.issue_id = ${issueId} and instr(c.body, ${what})))`;

/**
 * Follows a text of an issue that has changed from `was` to `is`: links the pages that it newly names, and drops those that
 * no text names any more, but for the ones that somebody linked by hand. The same with its pictures, which the history may
 * still show.
 */
export function followText(origins: readonly string[], stamp: Omit<Stamp, "by">, was: string, is: string): Sql[] {
  const { issueId } = stamp;
  const [before, after] = [namedIn([was], origins), namedIn([is], origins)];
  const only = (these: string[], those: string[]) => these.filter((one) => !those.includes(one));
  const gone = { pages: only(before.pages, after.pages), pictures: only(before.pictures, after.pictures) };
  const come = { pages: only(after.pages, before.pages), pictures: only(after.pictures, before.pictures) };
  return [
    ...(gone.pages.length
      ? [
          sql`delete from issue_refs where issue_id = ${issueId} and kind = 'page' and named = 1
            and page_id in ${among(gone.pages)} and not ${said(issueId, sql`'/a/' || page_id`)}`,
        ]
      : []),
    ...(gone.pictures.length
      ? [
          sql`delete from issue_file_uses where issue_id = ${issueId} and sha256 in ${among(gone.pictures)}
            and not ${said(issueId, sql`sha256`)} and not exists (select 1 from issue_events e
              where e.issue_id = ${issueId} and e.kind = 'body' and instr(e.detail, sha256))`,
        ]
      : []),
    ...mention(origins, stamp, come),
  ];
}
