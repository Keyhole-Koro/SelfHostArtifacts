import { projectChangeableBy } from "../access/access.ts";
import { first, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { START_WORDS } from "../pages/start-words.ts";
import { copyLine } from "../ui/forms.ts";
import { type Html, html } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { title } from "../ui/parts.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import { LIST_WORDS } from "./lists/words.ts";
import { projectScreen } from "./screen.ts";
import { NO_BLOCKS } from "./standard.ts";
import { FRONT_WORDS } from "./words.ts";

/** A project in which there is nothing yet: what it is for, and how the first thing comes there. */
export async function emptyScreen(work: Work, it: Around): Promise<Html> {
  const { lang, viewer } = it.screen;
  const { name } = it.project;
  const row = (await first<{ description: string | null; changeable: number }>(
    work.db,
    sql`select description, ${projectChangeableBy(work.actor, sql`name`)} as changeable from spaces where name = ${name}`,
  ))!;
  const t = FRONT_WORDS[lang].empty;
  const begin = (at: string, says: string) =>
    html`<a class="btn" href="${at}?${String(new URLSearchParams({ project: name }))}">${icon("plus", 18)}<span>${says}</span></a>`;
  const centre = html`<section class="block begins">${row.description && html`<p class="about">${title(row.description)}</p>`}<h2>${t.title}</h2><p class="soft">${title(t.say)}</p>${
    // Agents work for the owner.
    it.mayChange &&
    html`<h3>${title(t.ask)}</h3>${t.sentences(name).map((says) => copyLine(says, FRAME_WORDS[lang], says))}`
  }${
    !!row.changeable &&
    viewer.sessionKind === "full" &&
    html`<p class="acts">${begin("/issues/new", LIST_WORDS[lang].newIssue)}${begin("/new", START_WORDS[lang].newPage)}</p>`
  }</section>`;
  return projectScreen(it, { at: "top", shape: NO_BLOCKS, regions: { centre } });
}
