import type { Shape } from "@codesk/shared";
import { Hono } from "hono";
import { isOwner, projectVisibleTo } from "../access/access.ts";
import { signedIn } from "../accounts/session.ts";
import { noteSeen } from "../alarms/alarms.ts";
import { band } from "../alarms/band.ts";
import { alarmsQuery } from "../alarms/store.ts";
import type { AppEnv } from "../core/app.ts";
import { attempt } from "../core/attempt.ts";
import { allOf, NOTHING, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import type { FactsRow } from "../fronts/blocks/facts.ts";
import { thingLine } from "../fronts/done.ts";
import { faceOf } from "../fronts/face.ts";
import { marksOf, pulseOf, sitePulseQuery } from "../fronts/pulse.ts";
import { reviewAddress, tryAddress } from "../fronts/scene.ts";
import { tidy } from "../fronts/shape.ts";
import { STANDARD_SHAPES, type Standard } from "../fronts/standard.ts";
import { shapeFor } from "../fronts/waiting.ts";
import { FRONT_WORDS } from "../fronts/words.ts";
import { type AskedRow, askedQuery, drawAsked, justSaidQuery } from "../issues/asked.ts";
import { OPEN } from "../issues/rows.ts";
import { toTryByProject } from "../issues/tries.ts";
import { toReceiveByProject } from "../issues/whose.ts";
import { NEWS_LABEL } from "../pages/lists.ts";
import { railProjects, railQuery } from "../projects/rail.ts";
import { addressNow } from "../site/before.ts";
import { frame, pagesAddress, projectAddress, type RailProject } from "../ui/frame.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { hueOf, projectSign, tile } from "../ui/looks.ts";
import { count, dayHeading, HERE, more, row, stateSign, time, title } from "../ui/parts.ts";
import { type Screen, screenOf } from "../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../ui/words.ts";
import {
  type Edition,
  type LatestPage,
  lastIn,
  latestQuery,
  looseQuery,
  newsQuery,
  type ProjectRow,
  projectsQuery,
} from "./store.ts";
import { HOME_WORDS } from "./words.ts";

/** The first screen of the site: the news, what waits for whoever opens it, the projects, and the pages that changed last. */
export const homeScreens = new Hono<AppEnv>();

const ALARMS = 5;
const QUESTIONS = 4;
const PAGES = 8;
/** So long an edition stays, where no other comes after it. */
const NEWS_FOR = 24 * 3_600_000;

homeScreens.get("/", signedIn, async (c) => {
  const now = addressNow(new URL(c.req.url));
  if (now) return c.redirect(now, 302);
  const { work } = c.var;
  const owner = isOwner(work.actor);
  const screen = screenOf(c);
  const [[pulse], rail, rows, latest, [loose], asked, review, toTry, [said], alarms, [news]] = await allOf(work.db, [
    // First: what changes from here on is noticed the next time.
    sitePulseQuery(work),
    railQuery(work),
    projectsQuery(work),
    latestQuery(work, PAGES),
    looseQuery(work),
    askedQuery(
      work,
      sql`i.decision_at is not null and i.deleted_at is null and i.state in ${OPEN} and ${projectVisibleTo(work.actor, sql`i.project`)}`,
      { limit: QUESTIONS },
    ),
    toReceiveByProject(work),
    toTryByProject(work),
    justSaidQuery(screen),
    screen.viewer.alarms.length ? alarmsQuery(ALARMS) : NOTHING,
    newsQuery(work, new Date(Date.now() - NEWS_FOR).toISOString()),
  ]);
  noteSeen(work, screen);
  const projects = railProjects(rail);
  const isEmpty = !projects.length && !latest.length && !news;
  const works = owner && rows.some(({ issue }) => issue);
  const body = isEmpty
    ? nothing(screen, owner, c.var.config.host)
    : [
        band(alarms, screen),
        news && edition(news, screen),
        waiting(asked, screen, works, owner),
        byProject(review, projects, {
          is: "to-review",
          says: HOME_WORDS[screen.lang].toReview,
          leadsTo: reviewAddress,
          end: KIND_WORDS[screen.lang].nIssues,
        }),
        byProject(toTry, projects, {
          is: "to-try",
          says: HOME_WORDS[screen.lang].toTry,
          leadsTo: tryAddress,
          end: HOME_WORDS[screen.lang].nToTry,
        }),
        await cards(work, screen, projects, rows, loose!.n),
        latestPages(latest, screen, projects),
      ];
  return c.html(
    frame(screen, {
      title: `${FRAME_WORDS[screen.lang].home} – ${screen.url.host}`,
      at: "home",
      projects,
      body: html`<main class="home" aria-labelledby="${HERE}"><header class="head"><div class="line">${dayHeading(screen.clock)}</div></header>${body}</main>`,
      pulse: { now: pulseOf(pulse), at: "/pulse", marks: marksOf(pulse) },
      toast: thingLine(screen, said),
    }),
  );
});

/**
 * The last edition of the news, by its headlines: they are its description, the first one large. The day in its name says
 * how old it is.
 */
function edition({ id, title: name, description }: Edition, screen: Screen): Html {
  const [first, ...others] = (description ?? "").split(" · ").filter(Boolean);
  return html`<section class="paper news"><a href="/a/${id}">${first && html`<small>${title(name)}</small>`}<h2>${title(first ?? name)}</h2>${
    others.length > 0 && html`<p>${others.map((headline, i) => html`${i > 0 && " · "}${title(headline)}`)}</p>`
  }</a>${more(`/pages?pages.label=${NEWS_LABEL}`, HOME_WORDS[screen.lang].editions)}</section>`;
}

/** What they are asked, in all projects. While that is nothing, a line tells the owner so where issues are kept. */
function waiting(asked: AskedRow[], screen: Screen, works: boolean, owner: boolean): Piece {
  const t = HOME_WORDS[screen.lang];
  const none = FRONT_WORDS[screen.lang].nothing.waiting;
  if (!asked.length) return works && html`<section class="paper waiting"><p class="empty">${none}</p></section>`;
  const { total } = asked[0]!;
  const mayAnswer = screen.viewer.sessionKind === "full";
  return html`<section class="paper waiting"><h2>${t.waiting}${count(total)}</h2>${drawAsked(asked, screen, {
    mayAnswer,
    leadsTo: (key) => `/issues/${key}`, // Nothing opens beside what stands here.
    named: true,
  })}${total > asked.length && (owner ? more("/issues?issues.waiting=true", t.moreWait(total - asked.length)) : html`<p class="soft">${t.moreWait(total - asked.length)}</p>`)}</section>`;
}

/** Where something was made that they are to receive, or to try, with how much. */
function byProject(
  those: readonly { project: string; n: number }[],
  projects: readonly RailProject[],
  { is, says, leadsTo, end }: { is: string; says: string; leadsTo(project: string): string; end(n: number): string },
): Piece {
  if (!those.length) return null;
  const all = those.reduce((sum, { n }) => sum + n, 0);
  return html`<section class="paper ${is}"><h2>${says}${count(all)}</h2><div class="rows">${those.map(
    ({ project, n }) =>
      row({ href: leadsTo(project), title: project, sign: projectSign(projects, project), end: end(n) }),
  )}</div></section>`;
}

/** A card for each project, the one in which something happened last first. */
async function cards(
  work: Work,
  screen: Screen,
  projects: readonly RailProject[],
  rows: readonly ProjectRow[],
  loose: number,
): Promise<Html> {
  const known = new Map(rows.map((one) => [one.name, one]));
  const all = projects
    .map((project) => ({ project, row: known.get(project.name)!, last: lastIn(known.get(project.name)!) }))
    .sort((a, b) => ((a.last?.at ?? "") < (b.last?.at ?? "") ? 1 : -1));

  const faces = all.map(({ project, row }) =>
    faceOf(shapeFor(work.actor, shapeOf(row)), { reader: work, project: project.name, picked: {} }),
  );
  let numbers: (FactsRow[] | undefined)[] = [];
  await attempt("the numbers of the projects at home", async () => {
    numbers = await allOf(
      work.db,
      faces.map(({ query }) => query),
    );
  });

  const t = HOME_WORDS[screen.lang];
  return html`<nav class="cards" aria-label="${t.projects}">${all.map(
    ({ project, last }, i) =>
      html`<a class="card" href="${projectAddress(project.name)}" style="--h:${hueOf(project)}">${tile(project)}${count(project.waiting)}<span class="what"><b><span>${project.name}</span>${last && time(last.at, screen.clock)}</b>${
        last
          ? html`<span class="last">${last.state && stateSign(last.state, screen.lang)}${title(last.title)}</span>`
          : html`<span class="last">${t.emptyTitle}</span>`
      }</span>${numbers[i] && faces[i]!.draw(numbers[i][0], screen)}</a>`,
  )}${loose > 0 && html`<a class="card loose" href="${pagesAddress(null)}"><span class="what">${t.noProject}</span><span class="face">${KIND_WORDS[screen.lang].nPages(loose)}</span></a>`}</nav>`;
}

/** The front of a project as far as a card needs it: the stored one, or the standard one that it has or would get. */
const shapeOf = ({ shape, standard, issue }: ProjectRow): Shape =>
  shape ? tidy(JSON.parse(shape)) : STANDARD_SHAPES[(standard as Standard | null) ?? (issue ? "work" : "read")];

function latestPages(pages: readonly LatestPage[], screen: Screen, projects: readonly RailProject[]): Piece {
  const t = HOME_WORDS[screen.lang];
  if (!pages.length) return null;
  return html`<section class="paper latest"><h2>${t.latest}</h2><div class="rows">${pages.map(
    ({ id, title, project, updated_at }) =>
      row({
        href: `/a/${id}`,
        title,
        sign: projectSign(projects, project),
        under: [project ?? t.noProject],
        end: time(updated_at, screen.clock),
      }),
  )}</div><p class="ways">${more("/pages", t.allPages)}${more("/activity", t.activity)}</p></section>`;
}

/** A site in which there is nothing for them. The owner reads how the first thing comes here. */
function nothing(screen: Screen, owner: boolean, host: string): Html {
  const t = HOME_WORDS[screen.lang];
  if (!owner) return html`<section class="paper first"><h2>${t.emptyTitle}</h2><p>${t.emptyOthers}</p></section>`;
  return html`<section class="paper first"><h2>${t.emptyTitle}</h2><p>${t.emptyOwner}</p><pre>npm i -g @keyhole-koro/codesk
codesk setup --host ${host}</pre><p>${t.emptyAsk}</p></section>`;
}
