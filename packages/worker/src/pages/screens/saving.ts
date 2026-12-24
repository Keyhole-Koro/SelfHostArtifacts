import type { VersionFile } from "@artifact/shared";
import type { Context } from "hono";
import { z } from "zod";
import { instructsAgents } from "../../access/access.ts";
import type { AppEnv } from "../../core/app.ts";
import { sha256Hex, utf8 } from "../../core/encoding.ts";
import { blobKey } from "../blobs.ts";

/** The device that browser edits are recorded under: one per person, revoked, so it can never sign a request. */
export async function browserDevice(c: Context<AppEnv>): Promise<string> {
  const viewer = c.get("viewer");
  const id = `web-${viewer.userId}`;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    "insert or ignore into devices (id, name, public_key, created_at, revoked_at, user_id) values (?, ?, '', ?, ?, ?)",
  )
    .bind(id, `${viewer.name} (browser)`, now, now, viewer.userId)
    .run();
  return id;
}

/** Stores a Markdown text as a blob, unless it is there already; returns its file entry. */
export async function storeMarkdown(c: Context<AppEnv>, markdown: string): Promise<VersionFile> {
  return storeText(c, markdown, "text/markdown; charset=utf-8");
}

export async function storeText(c: Context<AppEnv>, text: string, type: string): Promise<VersionFile> {
  const bytes = utf8(text);
  const sha256 = await sha256Hex(bytes);
  if (!(await c.env.BLOBS.head(blobKey(sha256)))) await c.env.BLOBS.put(blobKey(sha256), bytes, { sha256 });
  return { sha256, size: bytes.length, type };
}

export const blobText = async (c: Context<AppEnv>, sha256: string) => (await c.env.BLOBS.get(blobKey(sha256)))?.text();

export const titleSchema = z
  .string()
  .trim()
  .min(1, "A page needs a title.")
  .max(200, "A title is at most 200 characters.");

/** For both editors: the title if the person changed it. Otherwise none is sent, and one given meanwhile stays. */
export const NEW_TITLE = `const newTitle = () => { const t = document.getElementById("title"); return t.value === t.defaultValue ? undefined : t.value; };
`;

export const saveSchema = z.object({
  base_version: z.number().int().positive(),
  /** Only when the person changed it: whatever the page is called by now stays otherwise. */
  title: titleSchema.optional(),
  /** A Markdown page's text. */
  markdown: z.string().optional(),
  /** An HTML page's changed files, by path. */
  files: z.record(z.string(), z.string()).optional(),
  /** The version a file's text is from, where that is not base_version: one merged after a conflict. */
  file_bases: z.record(z.string(), z.number().int().positive()).optional(),
  merge: z.boolean().optional(),
  /** Saved by itself, as someone fills in the page's fields: the feed tells it once, not at each save. */
  autosave: z.boolean().optional(),
});

/** Who saved a version: the person, or the agent's device. */
export async function savedBy(c: Context<AppEnv>, id: string, version: number): Promise<string> {
  const row = await c.env.DB.prepare(
    "select d.name from versions v join devices d on d.id = v.created_by where v.artifact_id = ? and v.version = ?",
  )
    .bind(id, version)
    .first<{ name: string }>();
  return (row?.name ?? "someone").replace(/ \(browser\)$/, "");
}

/**
 * Whether a save changes nothing and makes no version. On design instructions it always does: agents
 * follow what someone else wrote there once the owner has saved it (design.ts).
 */
export const nothingNew = async (c: Context<AppEnv>, id: string, same: boolean) =>
  same && !(await instructsAgents(c.env.DB, id));
