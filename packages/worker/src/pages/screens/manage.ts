import { labelsSchema, MAX_PROJECT_NAME, projectSchema } from "@rolltop/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { type Fields, formFields } from "../../core/request.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { inTheirWords } from "../../ui/refused.ts";
import {
  listPerson,
  moveOnePlace,
  moveToProject,
  moveUnder,
  relabel,
  restrictPage,
  trashPage,
  unlistPerson,
} from "../changes.ts";
import { bringBack } from "../editing.ts";
import { PAGE_REFUSED } from "../page-words.ts";
import { pageToChange, pageToSee } from "../pages.ts";
import { closeLink, openLink } from "../share.ts";

/** What the forms beside a page change about it (page-about.ts, page-versions.ts). */
export const manageAnswers = new Hono<AppEnv>();
manageAnswers.onError(inTheirWords(PAGE_REFUSED));

/**
 * Where a form leads back to: the address that it was sent from, which says what was done (`back`), if that is one of the
 * page's own; or else to the page with a part of its panel open.
 */
export function backTo(fields: Fields, id: string, open: string): string {
  const back = fields.one("back") ?? "";
  const [path = ""] = back.split(/[?#]/, 1);
  return path === `/a/${id}` || path.startsWith(`/a/${id}/v/`) ? back : `/a/${id}?${open}=1`;
}

// Middleware per route, not `use` on a sub-app: mounted at "/", that would guard every address after it.

// --- Where it is ---

manageAnswers.post("/a/:id/project", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  const fields = await formFields(c);
  const name = fields.one("project")?.trim() || null;
  if (name && !projectSchema.safeParse(name).success)
    throw new Refusal(
      400,
      "bad_project",
      `A project name is one line of at most ${MAX_PROJECT_NAME} characters, without slashes.`,
    );
  await moveToProject(c.var.work, id, name);
  return c.redirect(backTo(fields, id, "move"), 303);
});

manageAnswers.post("/a/:id/parent", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  await moveUnder(c.var.work, page, fields.one("parent") || null);
  return c.redirect(backTo(fields, page.id, "move"), 303);
});

manageAnswers.post("/a/:id/order", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  await moveOnePlace(c.var.work, page, fields.one("dir") === "up" ? "up" : "down");
  return c.redirect(backTo(fields, page.id, "move"), 303);
});

/** To the bin, and to the list that it was in, which has the way to bring it back. */
manageAnswers.post("/a/:id/trash", onlyOwner, fromForm, async (c) => {
  const { id, project } = await pageToSee(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  const back = fields.one("back") ?? "";
  // The editor of a page that was just begun takes it away only as it began (../editor/begun.browser.ts).
  await trashPage(c.var.work, id, Number(fields.one("if_version")) || undefined);
  const list = pagesAddress(project);
  return c.redirect(back.startsWith(list) ? back : list, 303);
});

// --- Who may see and change it ---

manageAnswers.post("/a/:id/access", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  const asked = fields.one("restriction");
  await restrictPage(c.var.work, page, asked === "edit" || asked === "view" ? asked : null);
  return c.redirect(backTo(fields, page.id, "access"), 303);
});

manageAnswers.post("/a/:id/access/people", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  await listPerson(c.var.work, page, fields.one("user") ?? "", fields.one("can") === "view" ? "view" : "edit");
  return c.redirect(backTo(fields, page.id, "access"), 303);
});

manageAnswers.post("/a/:id/access/remove", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  const user = fields.one("user");
  if (!user) throw new Refusal(400, "bad_request", "Whom to take off?");
  await unlistPerson(c.var.work, page, user);
  return c.redirect(backTo(fields, page.id, "access"), 303);
});

// --- Its public link ---

manageAnswers.post("/a/:id/share", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await openLink(c.var.work, id);
  return c.redirect(backTo(await formFields(c), id, "share"), 303);
});

manageAnswers.post("/a/:id/share/reset", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await openLink(c.var.work, id, { anew: true });
  return c.redirect(backTo(await formFields(c), id, "share"), 303);
});

manageAnswers.post("/a/:id/share/off", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await closeLink(c.var.work, id);
  return c.redirect(backTo(await formFields(c), id, "share"), 303);
});

// --- What it says ---

/** The labels as they are from now on: `labels`, of which each can be several words, where the form began with `had`. */
manageAnswers.post("/a/:id/labels", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  const words = fields.all("labels").flatMap((some) => some.split(/[,、\s]+/).filter(Boolean));
  const labels = labelsSchema.safeParse(words);
  if (!labels.success) throw new Refusal(400, "bad_label", "A label is one word of letters, digits, - and _.");
  const had = fields.all("had");
  await relabel(c.var.work, page, {
    add: labels.data.filter((label) => !had.includes(label)),
    remove: had.filter((label) => !labels.data.includes(label)),
  });
  return c.redirect(backTo(fields, page.id, "about"), 303);
});

/** Makes an older version the latest again. */
manageAnswers.post("/a/:id/versions", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const fields = await formFields(c);
  await bringBack(c.var.work, page, Number(fields.one("version")));
  return c.redirect(backTo(fields, page.id, "versions"), 303);
});
