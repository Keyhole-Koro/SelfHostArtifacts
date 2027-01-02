/** What the forms on the page of an issue do. */
import { issueCommentBody, issueUpdateSchema } from "@codesk/shared";
import { Hono } from "hono";
import { fromForm, once, onlyOwner, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { safeNext } from "../../core/internal-path.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { projectAddress } from "../../ui/frame.ts";
import { addressAfter } from "../../ui/screen.ts";
import { setBoxAt } from "../boxes.ts";
import { updateIssue } from "../changes.ts";
import { addComment, answer, checkWriter, deleteComment, editComment } from "../comments.ts";
import { checkOwner, leaveToOwner, nothingToDecide } from "../questions.ts";
import { accept, giveBack, nameReceiver, takeBack } from "../receiving.ts";
import { review, unreview } from "../reviewed.ts";
import { type CommentRow, type IssueRow, keyOf } from "../rows.ts";
import { findComment } from "../store.ts";
import { trashIssue } from "../trash.ts";
import { tried, untried } from "../tries.ts";
import { isLinkKind } from "./facts.ts";
import { type C, canChange, KEY, origin, theIssue } from "./request.ts";

export const issueForms = new Hono<AppEnv>();

/** The issue that a form is about. */
async function itsIssue(c: C): Promise<IssueRow> {
  const issue = await theIssue(c);
  if (issue) return issue;
  throw new Refusal(404, "not_found", "There is no such issue (any more).");
}

/** The same, for a form that changes it and does not only add a comment. */
async function issueToChange(c: C): Promise<IssueRow> {
  const issue = await itsIssue(c);
  if (await canChange(c, issue.project)) return issue;
  throw new Refusal(403, "read_only", "Only who can edit a project changes its issues.");
}

async function itsComment(c: C): Promise<{ issue: IssueRow; comment: CommentRow }> {
  const issue = await itsIssue(c);
  const comment = await findComment(c.var.work.db, issue.id, c.req.param("id")!);
  if (comment) return { issue, comment };
  throw new Refusal(404, "not_found", "There is no such comment (any more).");
}

/**
 * A form says in `back` what the screen is to say when it is done (addressAfter), but not yet what has come of it. That
 * is put behind it here: "moved.HAR-3.todo" was in "todo", and "moved.HAR-3.todo.done" is in "done" now;
 * "answered.HAR-3.<its id>" names the comment with the answer, and so does "wrong.HAR-3.<what they tried>.<its id>".
 */
const withResult = (back: string | undefined, result: string): string | undefined =>
  back?.replace(/(\.(?:moved|answered|told|wrong|returned)\.[\w.-]+)$/, `$1.${result}`);
const settledInstead = (back: string | undefined): string | undefined => back?.replace(/\.answered\./, ".settled.");

/**
 * Where a form goes back to: the screen it was sent from (`back`): home, a page, one of the issues or of a project. Else
 * the issue.
 */
function backTo(c: C, back = "", key: string): string {
  const next = safeNext(back, origin(c));
  const isHome = /^\/(?:$|\?)/.test(back); // `next` is that for everything that leads elsewhere, too.
  return isHome || /^\/(?:issues|[ap]\/)/.test(next) ? next : `/issues/${key}`;
}

/** Changes beside an issue or in its text: those fields that the form has. What was only shown in it, and left as it was, is no change. */
issueForms.post(KEY, passkeyed, fromForm, async (c) => {
  const issue = await issueToChange(c);
  const f = await formFields(c);
  const other = f.one("other")?.trim().split(/\s/)[0];
  const kind = f.one("link_kind");
  const link = f.one("link")?.trim();
  const had = f.all("had");
  const labels = f.one("set_labels") ? f.all("labels").filter((label) => label.trim()) : undefined;
  const change: Record<string, unknown> = {
    title: f.one("title") === f.one("title_was") ? undefined : f.one("title"),
    body: f.one("body"),
    base: f.one("base"),
    state: f.one("state"),
    priority: f.one("priority"),
    milestone: f.one("milestone") === undefined ? undefined : f.one("milestone") || null,
    add_labels: labels?.filter((label) => !had.includes(label)),
    remove_labels: labels && had.filter((label) => !labels.includes(label)),
    // An empty field takes it out of what it is a part of.
    parent: f.one("parent") === "" ? null : undefined,
    unlink: f.one("unlink") ? [f.one("unlink")] : undefined,
    links: link ? [{ url: link, title: f.one("link_title") || undefined }] : undefined,
    remove_links: f.one("remove_link") ? [f.one("remove_link")] : undefined,
    waiting: f.one("waiting") ? true : undefined,
  };
  if (other && isLinkKind(kind)) change[kind] = kind === "parent" || kind === "duplicate_of" ? other : [other];
  if (change["waiting"]) checkOwner(c.var.viewer.role);
  const { row } = await updateIssue(c.var.work, issue, checked(issueUpdateSchema, change));
  const key = keyOf(row);
  return c.redirect(backTo(c, withResult(f.one("back"), row.state), key), 303);
});

issueForms.post(`${KEY}/box`, passkeyed, fromForm, async (c) => {
  const issue = await issueToChange(c);
  const f = await formFields(c);
  const box = { line: Number(f.one("line")), text: f.one("text") ?? "", done: f.one("done") === "1" };
  await setBoxAt(c.var.work, issue, box);
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});

/** The owner has reviewed it, as it was when they read it (`version`), or takes that back. */
issueForms.post(`${KEY}/reviewed`, onlyOwner, fromForm, async (c) => {
  const issue = await itsIssue(c);
  const f = await formFields(c);
  if (f.one("take_back")) await unreview(c.var.work, issue);
  else await review(c.var.work, issue, Number(f.one("version")));
  return c.redirect(backTo(c, f.one("back"), keyOf(issue)), 303);
});

/** Whoever receives it has looked at what was made: it is good, as they saw it (`version`); or they take that back. */
issueForms.post(`${KEY}/accept`, passkeyed, fromForm, async (c) => {
  const { work } = c.var;
  const issue = await itsIssue(c);
  const f = await formFields(c);
  if (f.one("take_back")) await takeBack(work, issue);
  else await accept(work, issue, Number(f.one("version")));
  return c.redirect(backTo(c, f.one("back"), keyOf(issue)), 303);
});

/** Or something is to be different, which they write, if they have not when they tried it. */
issueForms.post(`${KEY}/return`, passkeyed, fromForm, once, async (c) => {
  const issue = await itsIssue(c);
  const f = await formFields(c);
  const body = f.one("body");
  await giveBack(c.var.work, issue, body === undefined ? undefined : written(body));
  return c.redirect(backTo(c, f.one("back"), keyOf(issue)), 303);
});

/**
 * They have tried something of it: it is right (`good`), or they write what is not; or they take that back. Whether the
 * issue goes back with what is not right shows only now: it may have been merged since the screen was drawn. That one then
 * goes on at `returned`.
 */
issueForms.post(`${KEY}/tries/:id`, passkeyed, fromForm, once, async (c) => {
  const { work } = c.var;
  const [issue, id] = [await itsIssue(c), c.req.param("id")];
  const f = await formFields(c);
  const back = f.one("back");
  if (f.one("take_back")) {
    await untried(work, issue, id, f.one("comment"));
    return c.redirect(backTo(c, back, keyOf(issue)), 303);
  }
  const { is, comment } = await tried(work, issue, id, f.one("good") ? undefined : written(f.one("body")));
  const next = (is === "returned" && f.one("returned")) || back;
  return c.redirect(backTo(c, comment ? withResult(next, comment) : next, keyOf(issue)), 303);
});

/** The owner says who that is; nobody: they do so themselves. */
issueForms.post(`${KEY}/receiver`, onlyOwner, fromForm, async (c) => {
  const issue = await itsIssue(c);
  const f = await formFields(c);
  await nameReceiver(c.var.work, issue, f.one("receiver") || null);
  return c.redirect(backTo(c, f.one("back"), keyOf(issue)), 303);
});

/** Leads to the list that it was in, which has the way to bring it back. */
issueForms.post(`${KEY}/delete`, onlyOwner, fromForm, async (c) => {
  const issue = await issueToChange(c);
  await trashIssue(c.var.work, issue);
  const list = new URL(`${projectAddress(issue.project)}/issues`, c.req.url);
  return c.redirect(addressAfter({ url: list, viewer: c.var.viewer }, "deleted", `${keyOf(issue)}.${issue.id}`), 303);
});

/** What stands in the field for a comment. */
function written(text = ""): string {
  if (!text.trim()) throw new Refusal(400, "nothing_written", "Write something first.");
  return checked(issueCommentBody, text, "too_long");
}

/** A comment, or (`decides`) an answer: a choice, a word of their own, or that there is nothing to decide. */
issueForms.post(`${KEY}/comments`, passkeyed, fromForm, once, async (c) => {
  const { work } = c.var;
  const issue = await itsIssue(c);
  const f = await formFields(c);
  const decides = f.one("decides") === "1";
  const [replyTo, asOf] = [f.one("reply_to") || undefined, f.one("as_of") || undefined];
  const back = f.one("back");
  if (decides && f.one("settle")) {
    await nothingToDecide(work, issue, { replyTo, asOf });
    return c.redirect(backTo(c, settledInstead(back), keyOf(issue)), 303);
  }
  const text = [decides ? f.one("choice")?.trim() : "", f.one("body")?.trim()].filter(Boolean).join("\n\n");
  if (!text && decides) throw new Refusal(400, "empty", "Pick a choice or write what you decided.");
  const body = written(text);
  const id = decides
    ? await answer(work, issue, { body, replyTo, asOf })
    : await addComment(work, issue, { body, replyTo });
  const to = back ? backTo(c, withResult(back, id), keyOf(issue)) : `/issues/${keyOf(issue)}#c-${id}`;
  return c.redirect(to, 303);
});

issueForms.post(`${KEY}/comments/:id`, passkeyed, fromForm, async (c) => {
  const { issue, comment } = await itsComment(c);
  checkWriter(c.var.work, comment);
  await editComment(c.var.work, issue, comment.id, { body: written((await formFields(c)).one("body")) });
  return c.redirect(`/issues/${keyOf(issue)}#c-${comment.id}`, 303);
});

/** Whoever receives the issue leaves a question to the owner. */
issueForms.post(`${KEY}/comments/:id/leave`, passkeyed, fromForm, async (c) => {
  const { issue, comment } = await itsComment(c);
  await leaveToOwner(c.var.work, issue, comment.id);
  return c.redirect(backTo(c, (await formFields(c)).one("back"), keyOf(issue)), 303);
});

/** `if_last`: in the line that says what was just written, which takes nothing back from which somebody has gone on. */
issueForms.post(`${KEY}/comments/:id/delete`, passkeyed, fromForm, async (c) => {
  const { issue, comment } = await itsComment(c);
  const f = await formFields(c);
  if (c.var.viewer.role !== "root") checkWriter(c.var.work, comment);
  await deleteComment(c.var.work, issue, comment.id, { ifLast: f.one("if_last") === "1" });
  return c.redirect(backTo(c, f.one("back"), keyOf(issue)), 303);
});
