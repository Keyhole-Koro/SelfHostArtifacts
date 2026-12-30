/**
 * Pages that count for the whole site, by a label that only the owner gives: how pages are to look and read (design.ts),
 * and more kinds of diagram (diagram-kinds.ts). Nobody else changes such a page (access/access.ts), and one that someone
 * else saved last does not count until the owner has saved it.
 */
import { DESIGN_LABEL, DIAGRAM_LABEL, OWNERS_LABELS, type OwnersLabel, type VersionFile } from "@codesk/shared";
import { ownersLabelOf } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import { all, first, type Sql, sql } from "../core/sql.ts";
import { isBrowser, nameOfPerson } from "./store.ts";

export interface OwnersPage {
  id: string;
  title: string;
  description: string | null;
  project: string | null;
  version: number;
  updated_at: string;
  /** The file with its text, and all of them. */
  file: VersionFile;
  files: Record<string, VersionFile>;
  /** Why it does not count: it is not in Markdown, or someone else (`by`) saved it last. */
  unused?: "format" | "author";
  by?: string;
}

/** Those with a label for which `which` holds. */
export async function ownersPages(
  db: D1Database,
  label: OwnersLabel,
  { which = sql`true`, order }: { which?: Sql | undefined; order: Sql },
): Promise<OwnersPage[]> {
  const rows = await all<
    Pick<OwnersPage, "id" | "title" | "description" | "project" | "version" | "updated_at"> & {
      entry: string;
      files: string;
      created_by: string;
      role: string | null;
      name: string | null;
    }
  >(
    db,
    sql`select a.id, a.title, a.description, a.project, a.updated_at, v.version, v.entry, v.files, v.created_by, u.role,
        coalesce(u.name, d.name) as name
      from labels l join artifacts a on a.id = l.artifact_id
      join versions v on v.artifact_id = a.id and v.version = a.current_version
      left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
      where l.label = ${label} and a.deleted_at is null and ${which} order by ${order}`,
  );
  return rows.map(({ entry, files: stored, created_by, role, name, ...page }) => {
    const files = JSON.parse(stored) as Record<string, VersionFile>;
    // Only the owner lets a computer publish, so what an agent saved is the owner's.
    const others = isBrowser(created_by) && role !== "root";
    return {
      ...page,
      file: files[entry]!,
      files,
      ...(others
        ? { unused: "author" as const, by: nameOfPerson(name ?? "Someone") }
        : entry.endsWith(".md")
          ? {}
          : { unused: "format" as const }),
    };
  });
}

/** What counts, in the words of a refusal. */
const COUNTS: Record<OwnersLabel, string> = {
  [DESIGN_LABEL]: "Agents follow",
  [DIAGRAM_LABEL]: "Diagrams are drawn by",
};
/** Of the labels that somebody adds. */
export function refuseOwnersLabels(labels: readonly string[] = []): void {
  const label = OWNERS_LABELS.find((one) => labels.includes(one));
  if (label)
    throw new Refusal(403, "only_owner", `${COUNTS[label]} pages labeled ${label}, so only the owner adds that label.`);
}

/** Why only the owner changes a page. Nothing for one that has none of these labels. */
export async function ownersAlone(db: D1Database, id: string): Promise<string | undefined> {
  const has = await first(db, ownersLabelOf(id));
  return has && `${COUNTS[has.label]} this page, so only the owner can change it.`;
}
