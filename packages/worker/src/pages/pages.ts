import { DESIGN_LABEL } from "@artifact/shared";
import { changeableBy, isOwner, visibleTo } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { first, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { type ArtifactRow, getArtifact, getVersion, type VersionRow } from "./store.ts";

/** The page, if it is there and whoever asks sees it. */
export const findPage = (reader: Reader, id: string): Promise<ArtifactRow | undefined> =>
  first<ArtifactRow>(
    reader.db,
    sql`select a.* from artifacts a where a.id = ${id} and a.deleted_at is null and ${visibleTo(reader.actor)}`,
  );

/** The page that was asked for. What is hidden from somebody is answered in the same way as what is not there. */
export async function pageToSee(reader: Reader, id: string): Promise<ArtifactRow> {
  const page = await findPage(reader, id);
  if (page) return page;
  throw noSuchPage();
}

export const noSuchPage = () =>
  new Refusal(404, "not_found", "There is no such page. It may be in the trash, or not open to you.");
export const noSuchVersion = (asked: string | number) =>
  new Refusal(404, "not_found", `This page has no version ${asked}.`);

/** The page that an agent names. It sees all of them. */
export async function pageNamed({ db }: Reader, id: string): Promise<ArtifactRow> {
  const page = await getArtifact(db, id);
  if (page) return page;
  throw new Refusal(404, "not_found", "No artifact has this id (or it is in the trash).");
}

/** One of its versions, which is the current one unless the address asks for another (`?v=`). */
export async function versionToSee(
  reader: Reader,
  id: string,
  asked?: string | number,
): Promise<{ page: ArtifactRow; version: VersionRow }> {
  const page = await pageToSee(reader, id);
  const version = await getVersion(reader.db, id, Number(asked ?? page.current_version));
  if (version) return { page, version };
  throw noSuchVersion(asked ?? page.current_version);
}

/** The page, if whoever asks may change it. */
export async function pageToChange(reader: Reader, id: string): Promise<ArtifactRow> {
  const page = await pageToSee(reader, id);
  if (await mayChange(reader, id)) return page;
  throw new Refusal(
    403,
    "read_only",
    (await instructsAgents(reader.db, id))
      ? "Agents follow this page, so only the owner can change it."
      : "Only the owner, this project's editors and the people this page lets edit it can change it.",
  );
}

/** Whether whoever asks may change a page that they see. */
export async function mayChange(reader: Reader, id: string): Promise<boolean> {
  if (isOwner(reader.actor)) return true;
  const page = await first(
    reader.db,
    sql`select a.id from artifacts a where a.id = ${id} and a.deleted_at is null and ${changeableBy(reader.actor)}`,
  );
  return page !== undefined;
}

/** Whether a page holds the owner's design instructions (design.ts), which agents follow. */
export async function instructsAgents(db: D1Database, id: string): Promise<boolean> {
  const label = await first(db, sql`select 1 from labels where artifact_id = ${id} and label = ${DESIGN_LABEL}`);
  return label !== undefined;
}
