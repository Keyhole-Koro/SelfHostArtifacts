import { DESIGN_LABEL, DIAGRAM_LABEL, OWNERS_LABELS } from "@codesk/shared";
import { changeableBy, isOwner, visibleTo } from "../access/access.ts";
import { type AccessRow, accessQuery, type PathPage, pathQuery } from "../access/restrictions.ts";
import { all, allOf, NOTHING, type Sql, sql } from "../core/sql.ts";
import { personOf, type Reader, type Work } from "../core/work.ts";
import { type IssueOfPage, issuesOfPageQuery } from "../issues/lists.ts";
import { peopleQuery } from "../projects/store.ts";
import {
  commentsQuery,
  namesQuery,
  type OpenThread,
  openThreads,
  saidQuery,
  type Thread,
  threadsOf,
} from "./comments.ts";
import { designPages } from "./design.ts";
import { type KindsPage, kindsPages } from "./diagram-kinds.ts";
import { HOME_LABEL, homeQuery, labelsQuery } from "./lists.ts";
import type { OwnersPage } from "./owners.ts";
import { noSuchPage, noSuchVersion } from "./pages.ts";
import { editingQuery } from "./presence.ts";
import { type LinkedPage, linkedFromQuery, linksToQuery } from "./search.ts";
import { shareActive, shareKey, sharePath } from "./share.ts";
import {
  type PageRecord,
  parsed,
  type VersionAuthor,
  type VersionRow,
  versionAuthorsQuery,
  versionQuery,
} from "./store.ts";
import { type TreeRow, treeQuery } from "./tree.ts";
import { pageTarget, projectTarget, watchingQuery } from "./watches.ts";

// What the screen of a page shows: the page as it is for whoever looks, and what stands in the part that is open beside
// it. The database is far away, so each of these asks for all that it needs at once.

export interface PageLook {
  page: PageRecord;
  /** The version that is shown. */
  version: VersionRow;
  isLatest: boolean;
  /** Who saved the version that is shown, the latest one, and the first. */
  authors: VersionAuthor[];
  labels: string[];
  /** The page and those above it, from the page up. */
  path: PathPage[];
  /** The page on which its project begins, for which the name of the project stands. */
  home: string | undefined;
  /** The threads that wait to be settled, with the passages that they are about. */
  open: OpenThread[];
  /** Who else is editing it now. */
  editing: string[];
  /** Who can be named in a comment: everybody who sees the page. */
  people: { id: string; name: string }[];
  may: {
    /** Comment on it, and be told what changes. */
    join: boolean;
    /** Edit, label, move and restrict it, and add pages under it. */
    change: boolean;
    /** Make a public link to it, move it to another project, and delete it. */
    own: boolean;
  };
}

/** The page at an address, in the version that this asks for. A session that is not `full` only looks. */
export async function lookAt(
  reader: Reader,
  id: string,
  { version: asked, full }: { version?: number | undefined; full: boolean },
): Promise<PageLook> {
  const { db, actor } = reader;
  const latest = sql`(select current_version from artifacts where id = ${id})`;
  const [[row], [version], authors, labels, path, [home], said, others, people] = await allOf(db, [
    sql<PageRecord & { changes: number }>`select a.*, ${changeableBy(actor)} as changes from artifacts a
      where a.id = ${id} and a.deleted_at is null and ${visibleTo(actor)}`,
    versionQuery(id, asked),
    versionAuthorsQuery(id, sql`v.version in (1, ${asked ?? null}, ${latest})`),
    sql<{ label: string }>`select label from labels where artifact_id = ${id} order by label`,
    pathQuery(id),
    homeQuery(sql`(select project from artifacts where id = ${id})`),
    saidQuery(id),
    editingQuery(id, personOf(actor) ?? ""),
    namesQuery(id),
  ]);
  if (!row) throw noSuchPage();
  if (!version) throw noSuchVersion(asked ?? row.current_version);
  const { changes, ...page } = row;
  return {
    page,
    version: parsed(version),
    isLatest: version.version === page.current_version,
    authors,
    labels: labels.map(({ label }) => label),
    path,
    home: home?.id,
    open: openThreads(said),
    editing: others.map(({ name }) => name),
    people,
    may: { join: full, change: full && changes === 1, own: full && isOwner(actor) },
  };
}

/** What is known of a page besides, and what whoever may change it chooses from. */
export interface PageDetails {
  issues: IssueOfPage[];
  linkedFrom: LinkedPage[];
  linksTo: LinkedPage[];
  watched: { page: boolean; project: boolean };
  /** Whom its restriction lets in, and whom it can: whoever sees its project. The owner is never kept out. */
  letIn: AccessRow[];
  people: { id: string; name: string }[];
  /** Labels that other pages of the project have. */
  labels: string[];
  /** The pages of its project. */
  tree: TreeRow[];
  /** For the owner, when the page has instructions for agents: whether these get them. */
  design: OwnersPage | undefined;
  /** For the owner, when the page brings kinds of diagram: which, or why it does not. */
  kinds: KindsPage | undefined;
  /**
   * For the owner: how many of the pages that it links to stay closed to whoever reads it by its public link. Those that
   * were published together with it are none of them: the link opens their files too.
   */
  closedToLink: number;
  /** For the owner: the address of its public link, if there is one, */
  link: string | undefined;
  /** and whether that opens it to anybody signed in who does not see it here. */
  isKept: boolean;
}

export async function pageDetails(work: Work, { page, labels, may, path }: PageLook): Promise<PageDetails> {
  const { db, actor } = work;
  const { id, project } = page;
  const targets = [pageTarget(id), ...(project === null ? [] : [projectTarget(project)])];
  const forWhoChanges = <Row>(query: Sql<Row>): Sql<Row> => (may.change ? query : NOTHING);
  const secret = work.env.CONTENT_TOKEN_SECRET;
  const isOwners = (label: string) => isOwner(actor) && labels.includes(label);
  const [answers, design, kinds, key] = await Promise.all([
    allOf(db, [
      issuesOfPageQuery(work, id),
      linkedFromQuery(work, id),
      linksToQuery(work, id),
      watchingQuery(work, targets),
      forWhoChanges(accessQuery(id)),
      forWhoChanges(peopleQuery(project)),
      forWhoChanges(labelsQuery(work, project)),
      forWhoChanges(treeQuery(actor, project)),
      forWhoChanges(sql<{ access: string }>`select access from spaces where name = ${project}`),
      may.own
        ? sql<{ n: number }>`select count(*) as n from links l join artifacts a on a.id = l.to_id
            where l.from_id = ${id} and a.deleted_at is null and (a.set_id is null or a.set_id is not ${page.set_id})`
        : NOTHING,
    ]),
    isOwners(DESIGN_LABEL) ? designPages(db, { project }) : [],
    isOwners(DIAGRAM_LABEL) ? kindsPages(db) : [],
    may.own && shareActive(page) ? shareKey(secret, id, page.share_nonce) : undefined,
  ]);
  const [issues, linkedFrom, linksTo, watched, letIn, people, inUse, tree, [space], [closed]] = answers;
  const watches = new Set(watched.map(({ target }) => target));
  const taken = [...labels, HOME_LABEL, ...OWNERS_LABELS];
  return {
    issues,
    linkedFrom,
    linksTo,
    watched: { page: watches.has(pageTarget(id)), project: project !== null && watches.has(projectTarget(project)) },
    letIn,
    people: people.filter(({ role }) => role !== "root"),
    labels: inUse.map(({ label }) => label).filter((label) => !taken.includes(label)),
    tree,
    design: design.find((page) => page.id === id),
    kinds: kinds.find((page) => page.id === id),
    closedToLink: closed?.n ?? 0,
    link: key && work.config.origin + sharePath(id, key),
    isKept: space?.access === "members" || path.some(({ restriction }) => restriction === "view"),
  };
}

/** All that is said about a page, in threads, the oldest first. */
export const pageTalk = async ({ db }: Reader, { page: { id } }: PageLook): Promise<Thread[]> =>
  threadsOf(await all(db, commentsQuery(id)));
