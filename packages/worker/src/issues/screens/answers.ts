import { issueCommentBody, issueUpdateSchema } from "@artifact/shared";
import { Hono } from "hono";
import { accessFor } from "../../access/lists.ts";
import { fromForm, onlyOwner, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { safeNext } from "../../core/internal-path.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import {
  addIssueComment,
  deleteIssueComment,
  editIssueComment,
  getIssueComment,
  nothingToDecide,
  setBoxAt,
  trashIssue,
  updateIssue,
} from "../changes.ts";
import { type IssueRow, keyOf } from "../store.ts";
import { ISSUES } from "../words.tsx";
import { query } from "./page.tsx";
import { type C, canChange, KEY, me, origin, theIssue } from "./request.ts";

export const issueAnswers = new Hono<AppEnv>();

const t = ISSUES;

/** The issue a form is about; `change`: the reader may change it, not only comment. */
async function issueToChange(c: C, change = true): Promise<IssueRow> {
  const row = await theIssue(c, await accessFor(c.env.DB, c.get("viewer")));
  if (!row) throw new Refusal(404, "not_found", "There is no such issue (any more).");
  if (change && !(await canChange(c, row.project))) throw new Refusal(403, "read_only", t.readOnly);
  return row;
}

/** Changes made beside an issue or in its text: whatever fields the form has. What was only shown in it, and left as it was, is no change. */
issueAnswers.post(KEY, passkeyed, fromForm, async (c) => {
  const issue = await issueToChange(c);
  const f = await formFields(c);
  const other = f.one("other")?.trim().split(/\s/)[0];
  const kind = f.one("link_kind");
  const link = f.one("link")?.trim();
  const had = f.all("had");
  const labels = f.one("set_labels") ? f.all("labels").filter((l) => l.trim()) : undefined;
  const change: Record<string, unknown> = {
    title: f.one("title") === f.one("title_was") ? undefined : f.one("title"),
    body: f.one("body"),
    base: f.one("base"),
    state: f.one("state"),
    priority: f.one("priority"),
    milestone: f.one("milestone") === undefined ? undefined : f.one("milestone") || null,
    add_labels: labels?.filter((l) => !had.includes(l)),
    remove_labels: labels && had.filter((l) => !labels.includes(l)),
    unlink: f.one("unlink") ? [f.one("unlink")] : undefined,
    links: link ? [{ url: link, title: f.one("link_title") || undefined }] : undefined,
    remove_links: f.one("remove_link") ? [f.one("remove_link")] : undefined,
    waiting: f.one("waiting") ? true : undefined,
  };
  if (other && kind && kind in t.linkKinds)
    change[kind] = kind === "parent" || kind === "duplicate_of" ? other : [other];
  if (change["waiting"] && c.get("viewer").role !== "root")
    throw new Refusal(403, "not_owner", "Only the owner decides.");
  const { row } = await updateIssue(c.env.DB, origin(c), issue, checked(issueUpdateSchema, change), await me(c));
  return c.redirect(back(c, f.one("back"), keyOf(row)), 303);
});

/** Where a form goes back to that was sent from another screen: one of the issues, or one of a project. */
function back(c: C, wanted: string | undefined, key: string): string {
  const next = wanted ? safeNext(wanted, origin(c)) : "";
  return /^\/(?:issues|p\/)/.test(next) ? next : `/issues/${key}`;
}

issueAnswers.post(`${KEY}/box`, passkeyed, fromForm, async (c) => {
  const issue = await issueToChange(c);
  const f = await formFields(c);
  if (
    !(await setBoxAt(
      c.env.DB,
      issue,
      { line: Number(f.one("line")), text: f.one("text") ?? "", done: f.one("done") === "1" },
      await me(c),
    ))
  ) {
    throw new Refusal(409, "no_box", "The description changed meanwhile. The page shows it as it is now.");
  }
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});

issueAnswers.post(`${KEY}/comments`, passkeyed, fromForm, async (c) => {
  const issue = await issueToChange(c, false);
  const f = await formFields(c);
  const decides = f.one("decides") === "1";
  if (decides && c.get("viewer").role !== "root") throw new Refusal(403, "not_owner", "Only the owner decides.");
  const key = keyOf(issue);
  const [replyTo, asOf] = [f.one("reply_to") || undefined, f.one("as_of") || undefined];
  if (decides && f.one("settle")) {
    await nothingToDecide(c.env.DB, issue, replyTo, asOf, await me(c));
    return c.redirect(back(c, f.one("back"), key), 303);
  }
  const text = [decides ? f.one("choice")?.trim() : "", f.one("body")?.trim()].filter(Boolean).join("\n\n");
  if (!text && decides) throw new Refusal(400, "empty", "Pick a choice or write what you decided.");
  const id = await addIssueComment(
    c.env.DB,
    origin(c),
    issue,
    { body: checked(issueCommentBody, text), replyTo, settles: decides ? "decided" : undefined, asOf },
    await me(c),
  );
  return c.redirect(f.one("back") ? back(c, f.one("back"), key) : `/issues/${key}#c-${id}`, 303);
});

/** The comment a form is about, for who wrote it (and, to delete it, the owner). */
async function commentToChange(c: C, owner: boolean): Promise<{ issue: IssueRow; id: string }> {
  const issue = await issueToChange(c, false);
  const comment = await getIssueComment(c.env.DB, issue.id, c.req.param("id")!);
  const viewer = c.get("viewer");
  if (!comment) throw new Refusal(404, "not_found", "There is no such comment (any more).");
  if (comment.author_user !== viewer.userId && !(owner && viewer.role === "root"))
    throw new Refusal(403, "not_yours", "Only who wrote a comment can change it.");
  return { issue, id: comment.id };
}

issueAnswers.post(`${KEY}/comments/:id`, passkeyed, fromForm, async (c) => {
  const { issue, id } = await commentToChange(c, false);
  await editIssueComment(c.env.DB, origin(c), issue, id, checked(issueCommentBody, (await formFields(c)).one("body")));
  return c.redirect(`/issues/${keyOf(issue)}#c-${id}`, 303);
});

issueAnswers.post(`${KEY}/comments/:id/delete`, passkeyed, fromForm, async (c) => {
  const { issue, id } = await commentToChange(c, true);
  await deleteIssueComment(c.env.DB, origin(c), issue, id, await me(c));
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});

issueAnswers.post(`${KEY}/delete`, onlyOwner, fromForm, async (c) => {
  const issue = await issueToChange(c);
  await trashIssue(c.env.DB, issue.id);
  await audit(c.var.work, "issue.trash", { type: "issue", id: keyOf(issue) });
  return c.redirect(`/issues${query({ project: issue.project })}`, 303);
});
