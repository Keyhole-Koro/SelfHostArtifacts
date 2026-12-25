import { Hono } from "hono";
import { projectChangeableBy } from "../../access/access.ts";
import { fromForm, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { formFields } from "../../core/request.ts";
import { sql } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { siteScreen } from "../../site/screen.ts";
import { field, select } from "../../ui/forms.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { form } from "../../ui/parts.ts";
import { type Screen, visitOf } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { notTheirs, startPage } from "../editing.ts";
import { type HomePage, homeQuery, type MarkdownPage, markdownPagesQuery } from "../lists.ts";
import { PAGE_WORDS } from "../page-words.ts";
import { pageToSee } from "../pages.ts";
import { START_WORDS } from "../start-words.ts";
import { BUILT_IN_TEMPLATES, TEMPLATE_LABEL } from "../templates.ts";
import { type TreeRow, treeQuery } from "../tree.ts";
import { parentChoices } from "./choices.ts";

export const newPageScreens = new Hono<AppEnv>();

type Rows = [{ may: number }, TreeRow, MarkdownPage, HomePage];
type Answers = [may: Rows[0][], tree: Rows[1][], own: Rows[2][], home: Rows[3][]];

/** Begins a page: what it is called, where it goes, and what stands in it at first. */
newPageScreens.get("/new", passkeyed, async (c) => {
  const { work } = c.var;
  const { actor } = work;
  const under = c.req.query("parent");
  // A page under one that is in no project is in none either.
  const project = c.req.query("project")?.trim() || (under && (await pageToSee(work, under)).project);
  if (project === undefined || project === "") return c.redirect("/pages", 302);
  const it = project === null ? undefined : await around(c, project);
  if (it instanceof Response) return it;

  const queries = [
    sql`select ${projectChangeableBy(actor, sql`${project}`)} as may`,
    treeQuery(actor, project),
    markdownPagesQuery({ actor }, project, TEMPLATE_LABEL),
    homeQuery(project),
  ] as const;
  const draw = (screen: Screen, [[may], tree, own, [home]]: Answers): Html => {
    if (!may?.may) throw notTheirs();
    const t = START_WORDS[screen.lang];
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
        options: [{ value: "-", says: project === null ? t.topOfNone : t.top(project) }, ...places],
        value: under ?? home?.id,
      }),
      select({ name: "template", label: t.from, options: templates }),
      html`<button class="btn go">${t.begin}</button>`,
    ];
    return html`<section class="block begin">${form(screen, "/new", project === null ? {} : { project }, fields)}</section>`;
  };
  if (it) {
    const { newPage } = START_WORDS[it.screen.lang];
    return c.html(
      await inside(it, {
        at: "pages",
        title: newPage,
        trail: [{ label: KIND_WORDS[it.screen.lang].pages, href: pagesAddress(it.project.name) }, { label: newPage }],
        tools: false,
        queries,
        draw: (answers) => ({ centre: draw(it.screen, answers as Answers) }),
      }),
    );
  }
  return siteScreen<Rows>(c, queries, (answers, screen) => {
    const { newPage } = START_WORDS[screen.lang];
    return {
      heading: PAGE_WORDS[screen.lang].noProject,
      headingTo: pagesAddress(null),
      title: newPage,
      trail: [{ label: newPage }],
      centre: draw(screen, answers),
    };
  });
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
