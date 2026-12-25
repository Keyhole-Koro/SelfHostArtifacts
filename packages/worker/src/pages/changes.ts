import { DESIGN_LABEL, type LabelRequest, type MoveRequest } from "@artifact/shared";
import { isOwner } from "../access/access.ts";
import { type Can, type Restriction, setAccess, setRestriction } from "../access/restrictions.ts";
import { type AuditAction, type AuditMetadata, audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { first, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { projectNamed, spellingStays } from "../projects/projects.ts";
import { peopleWhoCanSee } from "../projects/store.ts";
import { changeLabels } from "./labels.ts";
import { mayChange } from "./pages.ts";
import { checkParent, conflict } from "./publish.ts";
import { indexLater } from "./semantic.ts";
import { type ArtifactRow, getArtifact, replaceText, trashArtifact } from "./store.ts";
import { canHold, move, overtaken, placeAmongSiblings, siblingsOf, wholeTree } from "./tree.ts";

/**
 * What changes about a page without a new version: where it is, who may see and change it, its labels, what the search
 * finds of it, and whether it is in the trash. Whoever asks may change the `page` that these take: it comes from
 * pageToChange, or an agent named it.
 */

const noted = (work: Work, action: AuditAction, id: string, metadata?: AuditMetadata) =>
  audit(work, action, { type: "artifact", id }, { metadata });

// --- Where it is ---

/** Moves a page where an agent wants it, and returns it as it is then. */
export async function movePage(work: Work, page: ArtifactRow, asked: MoveRequest): Promise<ArtifactRow> {
  const { db } = work;
  const project = asked.project === undefined ? page.project : await projectNamed(db, asked.project);
  if (asked.parent === undefined && asked.position === undefined) refuseSpelling(page, asked.project, project);
  if (asked.parent) await checkParent(work, asked.parent, project, page);
  await move(db, page, { project, parent: asked.parent });
  if (asked.position !== undefined) await placeAmongSiblings(db, await wholeTree(db, project), page.id, asked.position);
  const moved = await getArtifact(db, page.id);
  if (!moved) throw await overtaken(db, page.id);
  const { parent, position } = moved;
  await noted(work, "artifact.move", page.id, { project: moved.project, parent, position });
  return moved;
}

/** Moves a page, with those under it, to the project that a name means (null: to none), under its front page. */
export async function moveToProject(work: Work, id: string, name: string | null): Promise<void> {
  const project = await projectNamed(work.db, name);
  const page = await getArtifact(work.db, id);
  if (!page) throw new Refusal(404, "not_found", "404 Not Found");
  if (project !== name) refuseSpelling(page, name, project);
  await move(work.db, page, { project });
  await noted(work, "artifact.move", id, { project });
}

/** To spell the name of a page's project in another way moves nothing. */
function refuseSpelling(page: ArtifactRow, asked: string | null | undefined, project: string | null): void {
  if (project && asked && asked !== project && project === page.project)
    throw new Refusal(409, "same_project", spellingStays(project));
}

/** Puts a page under another one of its project (null: at the top). */
export async function moveUnder(work: Work, page: ArtifactRow, parent: string | null): Promise<void> {
  const fits = await first(work.db, sql`select 1 where ${canHold(parent, page.project, page.id)}`);
  if (!fits)
    throw new Refusal(
      400,
      "bad_parent",
      "That page cannot hold this one: it is not in the same project, or it is this page or below it.",
    );
  if (parent && !(await mayChange(work, parent)))
    throw new Refusal(403, "read_only", "Only the people who may change that page can put pages under it.");
  await move(work.db, page, { project: page.project, parent });
  await noted(work, "artifact.move", page.id, { parent });
}

/** Moves a page one place up or down among the pages with the same parent. */
export async function moveOnePlace({ db }: Work, page: ArtifactRow, direction: "up" | "down"): Promise<void> {
  const tree = await wholeTree(db, page.project);
  const place = siblingsOf(tree, page.id).findIndex((row) => row.id === page.id) + 1;
  await placeAmongSiblings(db, tree, page.id, direction === "up" ? place - 1 : place + 1);
}

// --- Who may see and change it ---

/** Opens a page (null), or lets only those edit or see it, and the pages under it, whom it lists. */
export async function restrictPage(work: Work, page: ArtifactRow, restriction: Restriction | null): Promise<void> {
  await setRestriction(work, page.id, restriction);
  await noted(work, "artifact.restrict", page.id, { restriction });
}

/** Lists somebody on a restricted page. */
export async function listPerson(work: Work, page: ArtifactRow, user: string, can: Can): Promise<void> {
  // A restriction only narrows the project's rules: only people who may see the project count.
  if (!(await peopleWhoCanSee(work.db, page.project)).some((person) => person.id === user))
    throw new Refusal(400, "not_in_project", "That person cannot see this project.");
  await setAccess(work.db, page.id, user, can);
  await noted(work, "artifact.access", page.id, { user, can });
}

/** Takes somebody off a restricted page. */
export async function unlistPerson(work: Work, page: ArtifactRow, user: string): Promise<void> {
  if ("id" in work.actor && work.actor.id === user && !isOwner(work.actor))
    throw new Refusal(400, "yourself", "You cannot take yourself off. Open the page to everyone, or ask the owner.");
  await setAccess(work.db, page.id, user, null);
  await noted(work, "artifact.access", page.id, { user, can: null });
}

// --- What it says ---

/** Changes a page's labels, and returns those that it has then. */
export async function relabel(work: Work, page: ArtifactRow, change: LabelRequest): Promise<string[]> {
  if (change.add?.includes(DESIGN_LABEL) && !isOwner(work.actor))
    throw new Refusal(
      403,
      "only_owner",
      `Agents follow pages labeled ${DESIGN_LABEL}, so only the owner adds that label.`,
    );
  const labels = await changeLabels(work.db, page.id, change);
  await noted(work, "artifact.labels", page.id, { labels: labels.length });
  return labels;
}

/**
 * Records the text and links of a page's current version, as the command read them from its files: for pages published
 * before versions kept their text (artifact reindex).
 */
export async function recordText(
  work: Work,
  page: ArtifactRow,
  { version, text, links }: { version: number; text: string; links: string[] },
): Promise<void> {
  if (version !== page.current_version) throw conflict(work, page.current_version);
  if (!(await replaceText(work.db, page, { text, links }))) {
    const latest = await getArtifact(work.db, page.id);
    throw latest ? conflict(work, latest.current_version) : await overtaken(work.db, page.id);
  }
  indexLater(work, page.id);
}

/** Moves a page to the trash. The pages under it move up, with its restriction. */
export async function trashPage(work: Work, id: string): Promise<void> {
  if (!(await trashArtifact(work.db, id)))
    throw new Refusal(404, "not_found", "No artifact has this id (or it is already in the trash).");
  await noted(work, "artifact.trash", id);
}
