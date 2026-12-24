import { type Context, Hono } from "hono";
import { canEditPage, canSeePage } from "../../access/access.ts";
import { fromForm, fromScript, passkeyed, signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { attempt } from "../../core/attempt.ts";
import { audit } from "../../core/audit.ts";
import { IDS } from "../../core/ids.ts";
import { markSeen, pageTarget, record, setWatch } from "../activity.ts";
import {
  addComment,
  type CommentRow,
  deleteComment,
  getComment,
  MAX_COMMENT_CHARS,
  MAX_QUOTE_CHARS,
  setResolved,
  threadPeople,
} from "../comments.ts";
import { type ArtifactRow, getArtifact } from "../store.ts";

export const commentAnswers = new Hono<AppEnv>();

/** A comment on a page, or a reply in one of its threads; a passage quoted from the page starts a thread on it. */
/** The comments panel was opened: the notifications about this page's comments are answered. */
commentAnswers.post("/a/:id/seen", signedIn, fromScript, async (c) => {
  const id = c.req.param("id");
  const viewer = c.get("viewer");
  const artifact = await getArtifact(c.env.DB, id);
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.json({ error: "not found" }, 404);
  const marked = await markSeen(c.env.DB, viewer.userId, id, { comments: true });
  return c.json({ unread: Math.max(0, viewer.unread - marked) });
});

commentAnswers.post("/a/:id/comments", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  const viewer = c.get("viewer");
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.notFound();
  const form = await c.req.parseBody();
  const body = typeof form["body"] === "string" ? form["body"].trim() : "";
  if (!body || body.length > MAX_COMMENT_CHARS)
    return c.text(`A comment is 1 to ${MAX_COMMENT_CHARS} characters.`, 400);
  const replyTo = typeof form["reply_to"] === "string" && form["reply_to"] ? form["reply_to"] : null;
  if (replyTo) {
    const first = await getComment(c.env.DB, replyTo);
    if (!first || first.artifact_id !== id || first.reply_to) return c.text("That thread is not on this page.", 400);
  }
  const quote =
    !replyTo && typeof form["quote"] === "string" && form["quote"].trim()
      ? form["quote"].replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE_CHARS)
      : null;
  const cid = await addComment(c.env.DB, {
    artifact_id: id,
    version: artifact.current_version,
    reply_to: replyTo,
    author_user: viewer.userId,
    author_device: null,
    author_name: viewer.name,
    body,
    quote,
  });
  await audit(c.var.work, "comment.create", { type: "artifact", id }, { metadata: { comment: cid, reply: !!replyTo } });
  await attempt("activity", async () => {
    // Mentions come from the box's suggestions as user ids; only people still named in the text count.
    const named = typeof form["mentions"] === "string" ? form["mentions"].split(",").filter(Boolean).slice(0, 20) : [];
    const { results: people } = await c.env.DB.prepare(`select id, name from users where id in ${IDS}`)
      .bind(JSON.stringify(named))
      .all<{ id: string; name: string }>();
    const mentions = people.filter((u) => body.includes(`@${u.name}`)).map((u) => u.id);
    await record(c.env.DB, {
      artifactId: id,
      project: artifact.project,
      kind: replyTo ? "replied" : "commented",
      actor: { userId: viewer.userId, name: viewer.name },
      commentId: cid,
      mentions,
      thread: replyTo ? await threadPeople(c.env.DB, replyTo) : [],
    });
    await setWatch(c.env.DB, viewer.userId, pageTarget(id), true);
  });
  return c.redirect(`/a/${id}?comments=1#c-${replyTo ?? cid}`, 303);
});

/** The owner, the project's editors, and whoever started a thread may settle it. */
async function mayManage(
  c: Context<AppEnv>,
  artifact: ArtifactRow,
  comment: CommentRow,
  action: "settle" | "delete",
): Promise<boolean> {
  const viewer = c.get("viewer");
  if (viewer.role === "root" || comment.author_user === viewer.userId) return true;
  return action === "settle" && (await canEditPage(c.env.DB, viewer, artifact));
}

commentAnswers.post("/a/:id/comments/:cid/resolve", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  const comment = await getComment(c.env.DB, c.req.param("cid"));
  if (
    !artifact ||
    !comment ||
    comment.artifact_id !== id ||
    comment.reply_to ||
    !(await canSeePage(c.env.DB, c.get("viewer"), artifact))
  )
    return c.notFound();
  if (!(await mayManage(c, artifact, comment, "settle")))
    return c.text("Only the owner, the project's editors and the thread's author can settle it.", 403);
  const form = await c.req.parseBody();
  const resolved = form["resolved"] !== "0";
  await setResolved(c.env.DB, comment.id, resolved);
  if (resolved) {
    const viewer = c.get("viewer");
    await attempt("activity", async () =>
      record(c.env.DB, {
        artifactId: id,
        project: artifact.project,
        kind: "resolved",
        actor: { userId: viewer.userId, name: viewer.name },
        commentId: comment.id,
        thread: await threadPeople(c.env.DB, comment.id),
      }),
    );
  }
  return c.redirect(`/a/${id}?comments=1#c-${comment.id}`, 303);
});

commentAnswers.post("/a/:id/comments/:cid/delete", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  const comment = await getComment(c.env.DB, c.req.param("cid"));
  if (!artifact || !comment || comment.artifact_id !== id || !(await canSeePage(c.env.DB, c.get("viewer"), artifact)))
    return c.notFound();
  if (!(await mayManage(c, artifact, comment, "delete")))
    return c.text("Only the owner and the comment's author can delete it.", 403);
  await deleteComment(c.env.DB, comment.id);
  await audit(c.var.work, "comment.delete", { type: "artifact", id }, { metadata: { comment: comment.id } });
  return c.redirect(`/a/${id}?comments=1`, 303);
});
