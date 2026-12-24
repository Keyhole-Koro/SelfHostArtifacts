import type { CommentListResponse } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { jsonBody } from "../../core/request.ts";
import { addComment, findThread, listComments, MAX_COMMENT_CHARS, MAX_QUOTE_CHARS } from "../comments.ts";
import { artifactUrl } from "../links.ts";
import { type ArtifactRow, getArtifact } from "../store.ts";

export const commentsApi = new Hono<AppEnv>();

async function pageOf(c: Context<AppEnv, "/artifacts/:id/comments">): Promise<ArtifactRow> {
  const page = await getArtifact(c.env.DB, c.req.param("id"));
  if (!page) throw new Refusal(404, "not_found", "No artifact has this id (or it is in the trash).");
  return page;
}

/** A page's comments, oldest first: each thread's first comment, then its replies after it. */
commentsApi.get("/artifacts/:id/comments", async (c) => {
  const page = await pageOf(c);
  const comments = await listComments(c.env.DB, page.id);
  return c.json<CommentListResponse>({
    comments: comments.map((comment) => ({
      id: comment.id,
      reply_to: comment.reply_to,
      author: comment.author_name,
      by_agent: comment.author_device !== null,
      body: comment.body,
      quote: comment.quote,
      version: comment.version,
      resolved: comment.resolved_at !== null,
      created_at: comment.created_at,
    })),
  });
});

const commentSchema = z.object({
  body: z.string().trim().min(1).max(MAX_COMMENT_CHARS),
  reply_to: z.string().optional(),
  quote: z.string().trim().max(MAX_QUOTE_CHARS).optional(),
  resolve: z.boolean().optional(),
});

/** An agent comments on a page, or replies in a thread (and may settle it, after doing what it asked). */
commentsApi.post("/artifacts/:id/comments", async (c) => {
  const page = await pageOf(c);
  const { body, quote, reply_to, resolve: settles } = await jsonBody(c, commentSchema);
  const thread = reply_to || undefined; // Some agents send "" for none.
  if (thread && !(await findThread(c.env.DB, page.id, thread)))
    throw new Refusal(
      400,
      "bad_thread",
      "reply_to is not a thread on this page (use the id of a thread's first comment).",
    );
  if (settles && !thread)
    throw new Refusal(400, "bad_request", "resolve settles the thread you reply in; send it with reply_to.");
  const id = await addComment(c.var.work, page, { body, quote, thread, settles });
  return c.json({ id, url: `${artifactUrl(c, page.id)}?comments=1#c-${thread ?? id}` }, 201);
});
