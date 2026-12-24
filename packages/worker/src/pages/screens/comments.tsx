import { Hono } from "hono";
import { fromForm, fromScript, passkeyed, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { formFields } from "../../core/request.ts";
import {
  addComment,
  deleteComment,
  findThread,
  MAX_COMMENT_CHARS,
  MAX_QUOTE_CHARS,
  settleThread,
} from "../comments.ts";
import { markSeen } from "../notifications.ts";
import { pageToSee } from "../pages.ts";

export const commentAnswers = new Hono<AppEnv>();

const commentsOf = (page: string, thread?: string) => `/a/${page}?comments=1${thread ? `#c-${thread}` : ""}`;

/** The comments panel was opened: the notifications about this page's comments are answered. */
commentAnswers.post("/a/:id/seen", signedIn, fromScript, async (c) => {
  const { id } = await pageToSee(c.var.work, c.req.param("id"));
  const { viewer } = c.var;
  const marked = await markSeen(c.env.DB, viewer.userId, id, { comments: true });
  return c.json({ unread: Math.max(0, viewer.unread - marked) });
});

/** A comment on a page, or a reply in one of its threads; a passage quoted from the page starts a thread on it. */
commentAnswers.post("/a/:id/comments", passkeyed, fromForm, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  const form = await formFields(c);
  const body = form.one("body")?.trim() ?? "";
  if (!body || body.length > MAX_COMMENT_CHARS)
    throw new Refusal(400, "bad_request", `A comment is 1 to ${MAX_COMMENT_CHARS} characters.`);
  const thread = form.one("reply_to") || undefined;
  if (thread && !(await findThread(c.env.DB, page.id, thread)))
    throw new Refusal(400, "bad_thread", "That thread is not on this page.");
  const id = await addComment(c.var.work, page, {
    body,
    thread,
    quote: form.one("quote")?.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE_CHARS),
    mentions: form.one("mentions")?.split(",").filter(Boolean).slice(0, 20),
  });
  return c.redirect(commentsOf(page.id, thread ?? id), 303);
});

commentAnswers.post("/a/:id/comments/:cid/resolve", passkeyed, fromForm, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  const thread = c.req.param("cid");
  await settleThread(c.var.work, page, thread, (await formFields(c)).one("resolved") !== "0");
  return c.redirect(commentsOf(page.id, thread), 303);
});

commentAnswers.post("/a/:id/comments/:cid/delete", passkeyed, fromForm, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  await deleteComment(c.var.work, page, c.req.param("cid"));
  return c.redirect(commentsOf(page.id), 303);
});
