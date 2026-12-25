import { DESIGN_LABEL, type IssueState } from "@artifact/shared";
import { isOwner } from "../access/access.ts";
import { type AccessRow, listAccess, type PathRestriction, restrictionsOn } from "../access/restrictions.ts";
import type { Reader } from "../core/work.ts";
import { issuesOfPage } from "../issues/lists.ts";
import { peopleWhoCanSee, projectByName } from "../projects/store.ts";
import { listComments, peopleToName, type Thread, threadsOf } from "./comments.ts";
import { type DesignPage, designPages } from "./design.ts";
import { labelsOf } from "./labels.ts";
import {
  HOME_LABEL,
  type HomePage,
  homePages,
  listLabels,
  listMarkdownPages,
  listProjects,
  type MarkdownPage,
  type ProjectStats,
} from "./lists.ts";
import { mayChange } from "./pages.ts";
import { type LinkedPage, linkedFrom, linksTo } from "./search.ts";
import { type ArtifactRow, type VersionAuthor, type VersionRow, versionAuthors } from "./store.ts";
import { TEMPLATE_LABEL } from "./templates.ts";
import { ancestorsOf, type TreeRow, treeFor } from "./tree.ts";
import { pageTarget, projectTarget, watching } from "./watches.ts";

/**
 * What the screens of a page show: what is there for whoever asks, and what they may do with it.
 * Whoever is not `passkeyed` has a session that only looks, and may do nothing.
 */

export interface PageReading {
  page: ArtifactRow;
  /** The version that is shown, and who saved which, the newest first. */
  version: VersionRow;
  versions: VersionAuthor[];
  labels: string[];
  /** On the page and on the pages above it. */
  restrictions: PathRestriction[];
  /** For the owner, when the page has instructions for agents: whether these get them. */
  design?: DesignPage;

  /** The pages of its project, and those of them that are above it, from the top down. */
  tree: TreeRow[];
  above: TreeRow[];
  membersOnly: boolean;
  /** The projects one can go to, each with its front page if it has one. */
  projects: ProjectStats[];
  homes: Map<string, HomePage>;

  linkedFrom: LinkedPage[];
  linksTo: LinkedPage[];
  issues: { key: string; title: string; state: IssueState }[];

  threads: Thread[];
  /** Who can be named in a comment. */
  people: { id: string; name: string }[];

  watched: { page: boolean; project: boolean };
  may: {
    /** Comment on it, and watch it. */
    join: boolean;
    /** Edit, label, move and restrict it, and add pages next to it. */
    change: boolean;
    /** Make a public link to it, and move it to another project. */
    own: boolean;
  };
}

export async function readPage(
  reader: Reader,
  { page, version }: { page: ArtifactRow; version: VersionRow },
  passkeyed: boolean,
): Promise<PageReading> {
  const { db, actor } = reader;
  const { id, project } = page;
  // Where it is.
  const [tree, projects, homes, kept] = await Promise.all([
    treeFor(reader, project),
    listProjects(reader),
    homePages(reader),
    project === null ? undefined : projectByName(db, project),
  ]);
  // What it is, and what it belongs to.
  const [versions, labels, restrictions, from, to, issues] = await Promise.all([
    versionAuthors(db, id),
    labelsOf(db, [id]).then((all) => all.get(id) ?? []),
    restrictionsOn(db, id),
    linkedFrom(reader, id),
    linksTo(reader, id),
    issuesOfPage(reader, id),
  ]);
  // What is said about it, and by whom.
  const [comments, people, watched, change] = await Promise.all([
    listComments(db, id),
    peopleToName(db, id),
    watching(reader, [pageTarget(id), ...(project === null ? [] : [projectTarget(project)])]),
    passkeyed && mayChange(reader, id),
  ]);
  const instructs = isOwner(actor) && labels.includes(DESIGN_LABEL);
  return {
    page,
    version,
    versions,
    labels,
    restrictions,
    design: instructs ? (await designPages(db, { project })).find((design) => design.id === id) : undefined,
    tree,
    above: ancestorsOf(tree, id),
    membersOnly: kept?.access === "members",
    projects,
    homes,
    linkedFrom: from,
    linksTo: to,
    issues,
    threads: threadsOf(comments),
    people,
    watched: { page: watched.has(pageTarget(id)), project: project !== null && watched.has(projectTarget(project)) },
    may: { join: passkeyed, change, own: passkeyed && isOwner(actor) },
  };
}

/** What those who may change a page choose from. */
export interface PageChoices {
  /** Whom its restriction lets in, and whom it can: whoever sees its project. The owner is never kept out. */
  letIn: AccessRow[];
  people: { id: string; name: string }[];
  /** The project's pages that a new one can start from. */
  templates: MarkdownPage[];
  /** Labels that other pages of the project have. */
  labels: string[];
}

export async function pageChoices(
  reader: Reader,
  { page, labels }: Pick<PageReading, "page" | "labels">,
): Promise<PageChoices> {
  const [letIn, people, templates, inUse] = await Promise.all([
    listAccess(reader.db, page.id),
    peopleWhoCanSee(reader.db, page.project),
    listMarkdownPages(reader, page.project, TEMPLATE_LABEL),
    listLabels(reader, page.project),
  ]);
  const taken = [...labels, HOME_LABEL, DESIGN_LABEL];
  return {
    letIn,
    people: people.filter(({ role }) => role !== "root"),
    templates,
    labels: inUse.map(({ label }) => label).filter((label) => !taken.includes(label)),
  };
}
