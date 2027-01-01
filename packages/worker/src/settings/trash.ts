import { type Context, Hono } from "hono";
import { fromForm, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { safeNext } from "../core/internal-path.ts";
import { Refusal } from "../core/refusal.ts";
import { formFields } from "../core/request.ts";
import { type IssueRow, keyOf } from "../issues/rows.ts";
import { issueEvenDeleted } from "../issues/store.ts";
import { restoreIssue, trashedIssues } from "../issues/trash.ts";
import { restorePage } from "../pages/changes.ts";
import { listTrash } from "../pages/lists.ts";
import type { PageRecord } from "../pages/store.ts";
import { item, items } from "../ui/forms.ts";
import { type Html, html } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, time, title, toast } from "../ui/parts.ts";
import { justDone, type Screen } from "../ui/screen.ts";
import { backTo, settings } from "./frame.ts";
import { TRASH_WORDS } from "./words.ts";

/** The part of the settings with what was deleted and can be brought back, at /settings/trash. */
export const trashSettings = new Hono<AppEnv>();

const HERE = "/settings/trash";

trashSettings.get("/trash", onlyOwner, (c) =>
  settings(c, "trash", async (screen) => {
    const { DB: db } = c.env;
    const { trashDays } = c.var.config;
    const t = TRASH_WORDS[screen.lang];
    const [pages, issues] = await Promise.all([listTrash(db), trashedIssues(db)]);
    const deleted = [...pages.map(deletedPage), ...issues.map(deletedIssue)].sort((a, b) => (a.at < b.at ? 1 : -1));
    return {
      lead: title(t.about(trashDays)),
      body: html`<section>${items(
        deleted.map((one) => line(screen, one, trashDays)),
        t.none,
      )}</section>`,
      toast: broughtBack(screen),
    };
  }),
);

interface Deleted {
  what: "page" | "issue";
  id: string;
  called: string;
  project: string | null;
  at: string;
}

const deletedPage = ({ id, title: called, project, deleted_at }: PageRecord): Deleted => ({
  what: "page",
  id,
  called,
  project,
  at: deleted_at!,
});
const deletedIssue = (issue: IssueRow): Deleted => ({
  what: "issue",
  id: issue.id,
  called: `${keyOf(issue)} ${issue.title}`,
  project: issue.project,
  at: issue.deleted_at!,
});

function line(screen: Screen, { what, id, called, project, at }: Deleted, days: number): Html {
  const { lang, clock } = screen;
  const t = TRASH_WORDS[lang];
  const left = Math.ceil((Date.parse(at) + days * 864e5 - clock.now) / 864e5);
  const button = html`<button class="btn flat">${t.restore}<span class="unseen"> ${called}</span></button>`;
  return item({
    sign: icon(what === "page" ? "page" : "issues", 18),
    title: called,
    under: [project, html`${t.deleted} ${time(at, clock)}`, t.left(left)],
    acts: form(screen, `${HERE}/${what}s/${id}/restore`, {}, button),
  });
}

/** The line that says so, with the way to it. */
function broughtBack(screen: Screen) {
  const { what, about } = justDone(screen) ?? {};
  const t = TRASH_WORDS[screen.lang];
  if ((what !== "page" && what !== "issue") || !about) return null;
  const href = `${what === "page" ? "/a" : "/issues"}/${encodeURIComponent(about)}`;
  return toast(t.did[what], html`<a href="${href}">${t.open}</a>`);
}

trashSettings.post("/trash/pages/:id/restore", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await restorePage(c.var.work, id);
  const list = await itsList(c, `/a/${id}`);
  return list ? c.redirect(list, 303) : backTo(c, HERE, "page", id);
});

trashSettings.post("/trash/issues/:id/restore", onlyOwner, fromForm, async (c) => {
  const issue = await issueEvenDeleted(c.env.DB, c.req.param("id"));
  if (!issue) throw new Refusal(404, "not_found", "There is no such issue any more.");
  await restoreIssue(c.var.work, issue);
  const list = await itsList(c);
  return list ? c.redirect(list, 303) : backTo(c, HERE, "issue", keyOf(issue));
});

/**
 * The list from which it was just deleted, which has the way to undo that; or its `own` address, which says that it is
 * in the trash. That one is compared as it is: the id in it is whatever the address of the request has.
 */
async function itsList(c: Context<AppEnv>, own?: string): Promise<string | undefined> {
  const back = safeNext((await formFields(c)).one("back"), c.var.config.origin);
  const isOwn = own !== undefined && (back === own || back.startsWith(`${own}?`));
  return isOwn || /^\/(?:p\/|pages(?:$|\?))/.test(back) ? back : undefined;
}
