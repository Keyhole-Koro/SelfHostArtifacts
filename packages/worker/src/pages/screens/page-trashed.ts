import type { Context } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { first, sql } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { TRASH_WORDS } from "../../settings/words.ts";
import { siteScreen } from "../../site/screen.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { form, time } from "../../ui/parts.ts";
import { addressAfter, type Screen } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { PageRecord } from "../store.ts";

type Trashed = PageRecord & { deleted_at: string };

/**
 * The page at this address, if it is in the trash and whoever asks can bring it back: the owner, signed in with a
 * passkey, as in the settings. Everybody else hears of it what they hear of a page that never was.
 */
export async function trashedHere(c: Context<AppEnv>): Promise<Trashed | undefined> {
  const { role, sessionKind } = c.var.viewer;
  if (role !== "root" || sessionKind !== "full") return undefined;
  return first<Trashed>(
    c.var.work.db,
    sql`select * from artifacts where id = ${c.req.param("id")!} and deleted_at is not null`,
  );
}

/**
 * Says that the page is in the trash, with the way to bring it back, in the project that it was in. Who comes here has
 * pressed Back after deleting it, or followed a link to it: the address is still that of nothing (404).
 */
export async function trashedScreen(c: Context<AppEnv>, page: Trashed): Promise<Response> {
  const { project, title } = page;
  const it = project === null ? undefined : await around(c, project);
  c.status(404);
  // A project in which it was the last thing is not there any more: its name leads nowhere, and is still where the
  // page comes back to. "No project" is said only of a page that was in none.
  if (!it || it instanceof Response)
    return siteScreen(c, [], (_, screen) => ({
      title,
      ...(project === null
        ? { heading: PAGE_WORDS[screen.lang].noProject, headingTo: pagesAddress(null) }
        : { heading: project }),
      trail: [{ label: title }],
      centre: inTrash(screen, page, c.var.config.trashDays),
    }));
  const { screen } = it;
  const pages = { label: KIND_WORDS[screen.lang].pages, href: pagesAddress(it.project.name) };
  return c.html(
    await inside(it, {
      at: "pages",
      title,
      draw: () => ({ trail: [pages, { label: title }], centre: inTrash(screen, page, c.var.config.trashDays) }),
    }),
  );
}

function inTrash(screen: Screen, { id, title, deleted_at }: Trashed, days: number): Html {
  const { lang, clock, url } = screen;
  const [t, trash] = [PAGE_WORDS[lang], TRASH_WORDS[lang]];
  const left = Math.ceil((Date.parse(deleted_at) + days * 864e5 - clock.now) / 864e5);
  // It comes back to where one is: the page stands here again.
  const back = addressAfter({ ...screen, url: new URL(`/a/${id}`, url) }, "back");
  return html`<section class="block begins"><h2>${t.inTrash(title)}</h2><p class="soft">${trash.deleted} ${time(deleted_at, clock)} · ${trash.left(left)}</p>${form(
    screen,
    `/settings/trash/pages/${id}/restore`,
    { back },
    html`<button class="btn go">${t.fromTrash}</button>`,
  )}</section>`;
}
