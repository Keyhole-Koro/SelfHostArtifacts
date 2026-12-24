import { DESIGN_LABEL, labelSchema, labelsSchema, MAX_LABELS, projectSchema } from "@artifact/shared";
import { Hono } from "hono";
import { canEditPage, setAccess, setRestriction } from "../../access/access.ts";
import { fromForm, onlyOwner, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { peopleWhoCanSee, projectNamed, spellingStays } from "../../projects/spaces.ts";
import { changeLabels } from "../labels.ts";
import {
  getArtifact,
  listProjectPages,
  placeAmongSiblings,
  setParent,
  setProject,
  siblingsOf,
  subtreeOf,
} from "../store.ts";
import { editable } from "./allowed.ts";

export const manageAnswers = new Hono<AppEnv>();

// Middleware per route, not `use` on a sub-app: mounted at "/", that would guard every address after it.

manageAnswers.post("/a/:id/project", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  const form = await c.req.parseBody();
  const name = typeof form["project"] === "string" ? form["project"].trim() : "";
  const parsed = name === "" ? { success: true as const, data: null } : projectSchema.safeParse(name);
  if (!parsed.success) return c.text("A project name is one line of at most 60 characters, without slashes.", 400);
  const project = await projectNamed(c.env.DB, parsed.data);
  if (project && project !== parsed.data && project === (await getArtifact(c.env.DB, id))?.project)
    return c.text(spellingStays(project), 409);
  if (!(await setProject(c.env.DB, id, project))) return c.notFound();
  await audit(c.var.work, "artifact.move", { type: "artifact", id }, { metadata: { project } });
  return c.redirect(`/a/${id}?move=1`, 303);
});

/** Who may see and change a page: open, only some edit, or only some view (the pages under it too). */
manageAnswers.post("/a/:id/access", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const value = (await c.req.parseBody())["restriction"];
  const restriction = value === "edit" || value === "view" ? value : null;
  await setRestriction(c.env.DB, id, restriction, c.get("viewer"));
  await audit(c.var.work, "artifact.restrict", { type: "artifact", id }, { metadata: { restriction } });
  return c.redirect(`/a/${id}?access=1`, 303);
});

manageAnswers.post("/a/:id/access/people", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const form = await c.req.parseBody();
  const user = typeof form["user"] === "string" ? form["user"] : "";
  const can = form["can"] === "view" ? "view" : "edit";
  // A restriction only narrows the project's rules: only people who may see the project count.
  if (!(await peopleWhoCanSee(c.env.DB, artifact.project)).some((p) => p.id === user))
    return c.text("That person cannot see this project.", 400);
  await setAccess(c.env.DB, id, user, can);
  await audit(c.var.work, "artifact.access", { type: "artifact", id }, { metadata: { user, can } });
  return c.redirect(`/a/${id}?access=1`, 303);
});

manageAnswers.post("/a/:id/access/remove", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const viewer = c.get("viewer");
  const user = (await c.req.parseBody())["user"];
  if (typeof user !== "string" || !user) return c.text("Whom to take off?", 400);
  if (user === viewer.userId && viewer.role !== "root")
    return c.text("You cannot take yourself off. Open the page to everyone, or ask the owner.", 400);
  await setAccess(c.env.DB, id, user, null);
  await audit(c.var.work, "artifact.access", { type: "artifact", id }, { metadata: { user, can: null } });
  return c.redirect(`/a/${id}?access=1`, 303);
});

/** Adds labels to a page: words separated by commas (or spaces). */
manageAnswers.post("/a/:id/labels", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const form = await c.req.parseBody();
  const words = (typeof form["add"] === "string" ? form["add"] : "").split(/[,\s]+/).filter(Boolean);
  const parsed = labelsSchema.safeParse(words);
  if (!parsed.success || parsed.data.length === 0)
    return c.text(
      `Not a label: a label is one word of letters, digits, - and _ (at most 30 characters, ${MAX_LABELS} per page).`,
      400,
    );
  if (parsed.data.includes(DESIGN_LABEL) && c.get("viewer").role !== "root")
    return c.text(`Agents follow pages labeled ${DESIGN_LABEL}, so only the owner adds that label.`, 403);
  const labels = await changeLabels(c.env.DB, id, { add: parsed.data });
  await audit(c.var.work, "artifact.labels", { type: "artifact", id }, { metadata: { labels: labels.length } });
  return c.redirect(`/a/${id}?labels=1`, 303);
});

manageAnswers.post("/a/:id/labels/remove", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const form = await c.req.parseBody();
  const label = labelSchema.safeParse(typeof form["label"] === "string" ? form["label"] : "");
  if (!label.success) return c.text("No such label.", 400);
  const labels = await changeLabels(c.env.DB, id, { remove: [label.data] });
  await audit(c.var.work, "artifact.labels", { type: "artifact", id }, { metadata: { labels: labels.length } });
  return c.redirect(`/a/${id}?labels=1`, 303);
});

/** Puts a page under another page of its project (empty: at the top). */
manageAnswers.post("/a/:id/parent", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const form = await c.req.parseBody();
  const parent = typeof form["parent"] === "string" && form["parent"] !== "" ? form["parent"] : null;
  const tree = await listProjectPages(c.env.DB, artifact.project);
  if (parent && (!tree.some((r) => r.id === parent) || subtreeOf(tree, id).has(parent))) {
    return c.text(
      "That page cannot hold this one: it is not in the same project, or it is this page or below it.",
      400,
    );
  }
  if (parent && !(await canEditPage(c.env.DB, c.get("viewer"), { id: parent, project: artifact.project }))) {
    return c.text("Only the people who may change that page can put pages under it.", 403);
  }
  if (parent !== artifact.parent) await setParent(c.env.DB, id, parent);
  await audit(c.var.work, "artifact.move", { type: "artifact", id }, { metadata: { parent } });
  return c.redirect(`/a/${id}?move=1`, 303);
});

/** Moves a page one place earlier or later among the pages with the same parent. */
manageAnswers.post("/a/:id/order", passkeyed, fromForm, async (c) => {
  const id = c.req.param("id");
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const form = await c.req.parseBody();
  const tree = await listProjectPages(c.env.DB, artifact.project);
  const at = siblingsOf(tree, id).findIndex((r) => r.id === id);
  await placeAmongSiblings(c.env.DB, tree, id, at + 1 + (form["dir"] === "up" ? -1 : 1));
  return c.redirect(`/a/${id}?move=1`, 303);
});
