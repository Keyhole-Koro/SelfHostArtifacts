import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { instructsAgents } from "../pages.ts";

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

/**
 * Whether a save changes nothing and makes no version. On design instructions it always does: agents
 * follow what someone else wrote there once the owner has saved it (design.ts).
 */
export const nothingNew = async (c: Context<AppEnv>, id: string, same: boolean) =>
  same && !(await instructsAgents(c.env.DB, id));
