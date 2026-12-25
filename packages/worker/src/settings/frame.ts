import type { Context } from "hono";
import { isOwner } from "../access/access.ts";
import type { AppEnv } from "../core/app.ts";
import { all } from "../core/sql.ts";
import { type RailRow, railProjects, railQuery } from "../projects/rail.ts";
import { type Frame, frame, panes, type RailProject, settingsAddress } from "../ui/frame.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { type Icon, icon } from "../ui/icons.ts";
import { hueOf, tile } from "../ui/looks.ts";
import { row, title, toast } from "../ui/parts.ts";
import { addressAfter, justDone, type Screen, screenOf } from "../ui/screen.ts";
import { SETTINGS_WORDS } from "./words.ts";

/** The parts of the settings that are about the site. Whoever is not its owner has only an account. */
const PARTS = {
  account: { href: "/account", sign: "person" },
  people: { href: "/settings/people", sign: "people" },
  devices: { href: "/settings/devices", sign: "computer" },
  design: { href: "/settings/design", sign: "write" },
  secrets: { href: "/settings/secrets", sign: "key" },
  external: { href: "/settings/external", sign: "globe" },
  search: { href: "/settings/search", sign: "find" },
  trash: { href: "/settings/trash", sign: "bin" },
  log: { href: "/settings/log", sign: "log" },
} as const satisfies Record<string, { href: string; sign: Icon }>;

export type SettingsPart = keyof typeof PARTS;

export interface Settings extends Pick<Frame, "toast" | "scripts"> {
  /** What it is called, if it is not one of the parts. */
  title?: string;
  /** Under that: what one has to know, in a sentence or two. */
  lead?: Piece;
  /** A <section> for each thing that can be set. */
  body: Piece;
}

/**
 * A part of the settings, or of those of a project, with the list of all of them at its side. A phone shows one of both:
 * `list`, or the part with the way back to it.
 */
export async function settings(
  c: Context<AppEnv>,
  at: SettingsPart | { project: string },
  draw: (screen: Screen) => Settings | Promise<Settings>,
  { list = false }: { list?: boolean } = {},
): Promise<Response> {
  const screen = screenOf(c);
  const [rows, part] = await Promise.all([all<RailRow>(c.env.DB, railQuery(c.var.work)), draw(screen)]);
  const projects = railProjects(rows);
  const t = SETTINGS_WORDS[screen.lang];
  const heading = part.title ?? (typeof at === "string" ? t.parts[at] : at.project);
  const owner = isOwner(c.var.work.actor);
  const project = typeof at === "object" && projects.find(({ name }) => name === at.project);
  const hue = project && hueOf(project);
  return c.html(
    frame(screen, {
      title: `${heading} – ${t.settings} – ${screen.url.host}`,
      at: "settings",
      projects,
      body: panes(screen, {
        heading: owner ? html`<a href="/settings">${icon("back", 24)}${t.settings}</a>` : t.settings,
        place: heading,
        ...(owner && { left: listOf(screen, at, projects), parts: list ? "list" : "part" }),
        centre: html`<div class="settings"${hue && html` style="--h:${hue}"`}><header><h2>${title(heading)}</h2>${part.lead && html`<p>${part.lead}</p>`}</header>${part.body}</div>`,
      }),
      toast: part.toast,
      scripts: part.scripts,
    }),
  );
}

function listOf({ lang }: Screen, at: SettingsPart | { project: string }, projects: readonly RailProject[]): Html {
  const t = SETTINGS_WORDS[lang];
  const line = (href: string, called: string, sign: Piece, current: boolean) =>
    row({ href, title: called, sign, current, end: icon("next", 16) });
  const parts = Object.entries(PARTS) as [SettingsPart, (typeof PARTS)[SettingsPart]][];
  return html`<nav class="rows" aria-label="${t.settings}">${parts.map(([name, { href, sign }]) =>
    line(href, t.parts[name], icon(sign, 18), name === at),
  )}</nav>${
    projects.length > 0 &&
    html`<nav class="rows" aria-labelledby="settings-projects"><h2 id="settings-projects">${t.projects}</h2>${projects.map(
      (project) =>
        line(
          settingsAddress(project.name),
          project.name,
          tile(project, 14),
          typeof at === "object" && at.project === project.name,
        ),
    )}</nav>`
  }`;
}

/** The address of a part that says what was `done`, and to what. */
export const addressIn = (c: Context<AppEnv>, path: string, done: string, about?: string): string =>
  addressAfter({ url: new URL(path, c.var.config.origin), viewer: c.var.viewer }, done, about);

export const backTo = (c: Context<AppEnv>, path: string, done: string, about?: string): Response =>
  c.redirect(addressIn(c, path, done, about), 303);

/** The line about that, in the words that the part has for it. */
export function saysDone(screen: Screen, did: Readonly<Record<string, string | ((about: string) => string)>>): Piece {
  const { what = "", about = "" } = justDone(screen) ?? {};
  const says = Object.hasOwn(did, what) && did[what];
  return says && toast(typeof says === "string" ? says : says(about));
}
