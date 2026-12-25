import { Hono } from "hono";
import { projectChangeableBy } from "../../access/access.ts";
import { fromForm, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { sql } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { field, select } from "../../ui/forms.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { form } from "../../ui/parts.ts";
import { visitOf } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { notTheirs, startPage } from "../editing.ts";
import { type HomePage, homeQuery, type MarkdownPage, markdownPagesQuery } from "../lists.ts";
import { START_WORDS } from "../start-words.ts";
import { BUILT_IN_TEMPLATES, TEMPLATE_LABEL } from "../templates.ts";
import { type TreeRow, treeQuery } from "../tree.ts";
import { parentChoices } from "./choices.tsx";

export const newPageScreens = new Hono<AppEnv>();

type Answers = [may?: { may: number }[], tree?: TreeRow[], own?: MarkdownPage[], home?: HomePage[]];

/** Begins a page of a project: what it is called, where it goes, and what stands in it at first. */
newPageScreens.get("/new", passkeyed, async (c) => {
  const { actor } = c.var.work;
  const project = c.req.query("project")?.trim();
  if (!project) return c.redirect("/pages", 302);
  const it = await around(c, project);
  if (it instanceof Response) return it;

  const { screen } = it;
  const t = START_WORDS[screen.lang];
  const draw = ([may, tree = [], own = [], home = []]: Answers): Html => {
    if (!may?.[0]?.may) throw notTheirs();
    const places = parentChoices(tree).map(({ id, label }) => ({ value: id, says: label }));
    const templates = [
      ...BUILT_IN_TEMPLATES[screen.lang].map(({ id, name }) => ({ value: id, says: name })),
      ...own.map(({ id, title }) => ({ value: `page:${id}`, says: title })),
    ];
    const fields = [
      field({
        name: "title",
        label: t.called,
        more: { required: true, maxlength: 200, autocomplete: "off", autofocus: true },
      }),
      select({
        name: "parent",
        label: t.under,
        options: [{ value: "-", says: t.top(project) }, ...places],
        value: c.req.query("parent") ?? home[0]?.id,
      }),
      select({ name: "template", label: t.from, options: templates }),
      html`<button class="btn go">${t.begin}</button>`,
    ];
    return html`<section class="block begin">${form(screen, "/new", { project }, fields)}</section>`;
  };
  return c.html(
    await inside(it, {
      at: "pages",
      view: "new",
      title: t.newPage,
      trail: [{ label: KIND_WORDS[screen.lang].pages, href: pagesAddress(project) }, { label: t.newPage }],
      tools: false,
      queries: [
        sql`select ${projectChangeableBy(actor, sql`${project}`)} as may`,
        treeQuery(actor, project),
        markdownPagesQuery({ actor }, project, TEMPLATE_LABEL),
        homeQuery(project),
      ],
      draw: (answers) => ({ centre: draw(answers as Answers) }),
    }),
  );
});

newPageScreens.post("/new", passkeyed, fromForm, async (c) => {
  const fields = await formFields(c);
  const asked = {
    title: fields.one("title") ?? "",
    project: fields.one("project")?.trim(),
    parent: fields.one("parent"),
    template: fields.one("template"),
  };
  const { id } = await startPage(c.var.work, asked, visitOf(c).clock);
  return c.redirect(`/a/${id}/edit`, 303);
});
