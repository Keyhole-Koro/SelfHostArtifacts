import { labelSchema, labelsSchema, MAX_LABELS, MAX_PROJECT_NAME, projectSchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { formFields } from "../../core/request.ts";
import { listPerson, moveOnePlace, moveToProject, moveUnder, relabel, restrictPage, unlistPerson } from "../changes.ts";
import { pageToChange } from "../pages.ts";

export const manageAnswers = new Hono<AppEnv>();

// Middleware per route, not `use` on a sub-app: mounted at "/", that would guard every address after it.

manageAnswers.post("/a/:id/project", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  const name = (await formFields(c)).one("project")?.trim() || null;
  if (name && !projectSchema.safeParse(name).success)
    throw new Refusal(
      400,
      "bad_project",
      `A project name is one line of at most ${MAX_PROJECT_NAME} characters, without slashes.`,
    );
  await moveToProject(c.var.work, id, name);
  return c.redirect(`/a/${id}?move=1`, 303);
});

manageAnswers.post("/a/:id/parent", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  await moveUnder(c.var.work, page, (await formFields(c)).one("parent") || null);
  return c.redirect(`/a/${page.id}?move=1`, 303);
});

manageAnswers.post("/a/:id/order", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  await moveOnePlace(c.var.work, page, (await formFields(c)).one("dir") === "up" ? "up" : "down");
  return c.redirect(`/a/${page.id}?move=1`, 303);
});

manageAnswers.post("/a/:id/access", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const asked = (await formFields(c)).one("restriction");
  await restrictPage(c.var.work, page, asked === "edit" || asked === "view" ? asked : null, c.var.viewer);
  return c.redirect(`/a/${page.id}?access=1`, 303);
});

manageAnswers.post("/a/:id/access/people", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const form = await formFields(c);
  await listPerson(c.var.work, page, form.one("user") ?? "", form.one("can") === "view" ? "view" : "edit");
  return c.redirect(`/a/${page.id}?access=1`, 303);
});

manageAnswers.post("/a/:id/access/remove", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const user = (await formFields(c)).one("user");
  if (!user) throw new Refusal(400, "bad_request", "Whom to take off?");
  await unlistPerson(c.var.work, page, user);
  return c.redirect(`/a/${page.id}?access=1`, 303);
});

/** Adds labels to a page: words separated by commas (or spaces). */
manageAnswers.post("/a/:id/labels", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const words = ((await formFields(c)).one("add") ?? "").split(/[,\s]+/).filter(Boolean);
  const labels = labelsSchema.safeParse(words);
  if (!labels.success || labels.data.length === 0)
    throw new Refusal(
      400,
      "bad_label",
      `Not a label: a label is one word of letters, digits, - and _ (at most 30 characters, ${MAX_LABELS} per page).`,
    );
  await relabel(c.var.work, page, { add: labels.data });
  return c.redirect(`/a/${page.id}?labels=1`, 303);
});

manageAnswers.post("/a/:id/labels/remove", passkeyed, fromForm, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const label = labelSchema.safeParse((await formFields(c)).one("label") ?? "");
  if (!label.success) throw new Refusal(400, "bad_label", "No such label.");
  await relabel(c.var.work, page, { remove: [label.data] });
  return c.redirect(`/a/${page.id}?labels=1`, 303);
});
