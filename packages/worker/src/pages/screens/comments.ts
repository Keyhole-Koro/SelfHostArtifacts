import { Hono } from "hono";
import { fromForm, once, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { formFields } from "../../core/request.ts";
import { refuse } from "../../ui/refused.ts";
import { addComment, deleteComment, MAX_COMMENT_CHARS, MAX_QUOTE_CHARS, settleThread } from "../comments.ts";
import { PAGE_REFUSED } from "../page-words.ts";
import { pageToSee } from "../pages.ts";
import { backTo } from "./manage.ts";

/** What the forms among the comments on a page do (page-talk.ts). */
export const commentAnswers = new Hono<AppEnv>();
commentAnswers.onError((error, c) => {
  if (!(error instanceof Refusal)) throw error;
  // An answer to a thread that is gone is about the page: what was written is kept for that (ui/drafts.browser.ts).
  return refuse(c, error, PAGE_REFUSED, error.code === "bad_thread" ? `/a/${c.req.param("id")}` : undefined);
});

/** A comment on a page, or a reply in one of its threads; a passage quoted from the page starts a thread on it. */
commentAnswers.post("/a/:id/comments", passkeyed, fromForm, once, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  const body = fields.one("body")?.trim() ?? "";
  if (!body) throw new Refusal(400, "nothing_written", "Write something first.");
  if (body.length > MAX_COMMENT_CHARS)
    throw new Refusal(400, "bad_comment", `A comment is up to ${MAX_COMMENT_CHARS} characters long.`);
  const thread = fields.one("reply_to") || undefined;
  const quote = fields.one("quote")?.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE_CHARS);
  const mentions = fields.one("mentions")?.split(",").filter(Boolean).slice(0, 20);
  const id = await addComment(c.var.work, page, { body, thread, quote, mentions });
  const back = new URL(backTo(fields, page.id, "comments"), c.req.url);
  // What is said about a passage is read in the card at the passage: a new thread there has a card of its own.
  if (quote && !thread) {
    back.searchParams.set("thread", id);
    back.searchParams.delete("answer");
  }
  const address = back.pathname + back.search;
  return c.redirect(back.searchParams.has("thread") ? address : `${address}#c-${id}`, 303);
});

commentAnswers.post("/a/:id/comments/:cid/resolve", passkeyed, fromForm, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  await settleThread(c.var.work, page, c.req.param("cid"), fields.one("resolved") !== "0");
  return c.redirect(backTo(fields, page.id, "comments"), 303);
});

commentAnswers.post("/a/:id/comments/:cid/delete", passkeyed, fromForm, async (c) => {
  const page = await pageToSee(c.var.work, c.req.param("id"));
  await deleteComment(c.var.work, page, c.req.param("cid"));
  return c.redirect(backTo(await formFields(c), page.id, "comments"), 303);
});
