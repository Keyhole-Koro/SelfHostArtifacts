/**
 * What belongs to an issue beside other issues: pull requests, commits, pages of this site and other addresses, linked by
 * hand or because its texts name them. And the pictures that its texts show.
 */
import { type IssueUpdate, pageIdsIn } from "@artifact/shared";
import { all, among, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { event, type Stamp } from "./history.ts";
import { keyOf, type RefRow } from "./rows.ts";
import { type Change, tell } from "./writing.ts";

/** What kind of thing an address is, and the page of this site that it names. */
export function refKind(address: string, origin: string): Pick<RefRow, "url" | "kind" | "page_id"> {
  const page = address.startsWith(`${origin}/a/`)
    ? /^\/a\/([0-9a-z]{16})(?![0-9a-z])/.exec(address.slice(origin.length))?.[1]
    : undefined;
  if (page) return { url: `${origin}/a/${page}`, kind: "page", page_id: page };
  const pull = /^(https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+)(?:[/?#].*)?$/.exec(address)?.[1];
  if (pull) return { url: pull, kind: "pull", page_id: null };
  const isCommit = /^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/commit\/[0-9a-f]{7,64}$/.test(address);
  return { url: address, kind: isCommit ? "commit" : "link", page_id: null };
}

/** Links addresses by hand: they stay, whatever a pull request or a text says later. `has`: what is linked already. */
export const addRefs = (
  origin: string,
  stamp: Stamp,
  links: { url: string; title?: string }[] = [],
  has: RefRow[] = [],
): Sql[] =>
  links.flatMap(({ url: address, title }) => {
    const { url, kind, page_id } = refKind(address, origin);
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
  const { origin } = work.config;
  const refs = await all<RefRow>(work.db, sql`select * from issue_refs where issue_id = ${issue.id}`);
  statements.push(...addRefs(origin, change, links, refs));
  const notes: string[] = [];
  for (const address of off) {
    const { url } = refKind(address, origin);
    const ref = refs.find((one) => (one.url === url || one.url === address) && !one.unlinked);
    if (!ref) {
      notes.push(`${url} was not linked with ${keyOf(issue)}.`);
      continue;
    }
    // News of a pull request that somebody took off does not bring it back.
    const isNews = ref.kind === "pull" || ref.kind === "commit";
    statements.push(sql`${isNews ? sql`update issue_refs set unlinked = 1` : sql`delete from issue_refs`}
      where issue_id = ${issue.id} and url = ${ref.url}`);
    tell(change, "unref", { url: ref.url, title: ref.title ?? undefined });
  }
  return notes;
}

/** What texts name: the ids of pages of this site, and the hashes of pictures. */
interface Named {
  pages: string[];
  pictures: string[];
}

export const namedIn = (texts: string[], origin: string): Named => ({
  pages: [...new Set(texts.flatMap((text) => pageIdsIn(text, origin)))],
  pictures: [
    ...new Set(texts.flatMap((text) => [...text.matchAll(/\/issues\/files\/([0-9a-f]{64})\./g)].map((m) => m[1]!))),
  ],
});

/** Links the pages that a text names, and knows its pictures to be in use. */
export const mention = (origin: string, { issueId, at }: Omit<Stamp, "by">, { pages, pictures }: Named): Sql[] => [
  ...(pages.length
    ? [
        sql`insert or ignore into issue_refs (issue_id, url, kind, title, named, page_id, created_at, updated_at)
          select ${issueId}, ${`${origin}/a/`} || a.id, 'page', a.title, 1, a.id, ${at}, ${at}
          from artifacts a where a.id in ${among(pages)}`,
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
export function followText(origin: string, stamp: Omit<Stamp, "by">, was: string, is: string): Sql[] {
  const { issueId } = stamp;
  const [before, after] = [namedIn([was], origin), namedIn([is], origin)];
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
    ...mention(origin, stamp, come),
  ];
}
