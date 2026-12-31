/**
 * The sprint that runs: how far it is, what waits for whoever looks, and what every other issue of it waits for. The owner
 * says here of what came up on the way whether it can wait. Once all of it is done, or for one that is over (`?n=`), it
 * tells what took the time. Which conversations work on it, and what is said there, only Agent Deck shows.
 */
import { type IssueState, isClosed, isToBegin } from "@codesk/shared";
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { first as firstRow, NOTHING, type Queries } from "../../core/sql.ts";
import { type Around, around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { placeAddress, reviewAddress } from "../../fronts/scene.ts";
import { drawAsked, type Question } from "../../issues/asked.ts";
import { drawPane, type PaneRow, paneQuery } from "../../issues/pane.ts";
import { urgency } from "../../issues/pieces.ts";
import { receives } from "../../issues/receive-part.ts";
import { ISSUE_SCRIPT } from "../../issues/screens/writer.ts";
import { workIn } from "../../issues/work.ts";
import { markPlace } from "../../issues/work-marks.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { count, form, more, row, stateSign, time, title } from "../../ui/parts.ts";
import { addressAfter, addressWith, type Screen } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { sprintAddress } from "../address.ts";
import {
  besidesQuery,
  type Candidate,
  cameUpQuery,
  type PastSprint,
  pastQuery,
  type Story,
  storiesOf,
} from "../rows.ts";
import { type SprintRow, sprintCalled, sprintsOf, stateOf } from "../store.ts";
import { type Moment, momentsQuery } from "../times.ts";
import { SPRINT_WORDS } from "../words.ts";
import { lookBack } from "./look-back.ts";
import { deed, goalOf, head, isAsked, questionsFor, saysSprint, who } from "./pieces.ts";

/** So much of what came up is shown at once, and so many earlier sprints. */
const CAME_UP = 8;
const PAST = 8;

export const runScreen = new Hono<AppEnv>();

runScreen.get("/p/:project/sprint", signedIn, async (c) => {
  const { work } = c.var;
  const name = c.req.param("project");
  const asked = c.req.query("n");
  const [it, { running }, named] = await Promise.all([
    around(c, name),
    sprintsOf(work, name),
    asked && /^\d{1,6}$/.test(asked) ? firstRow(work.db, sprintCalled(work, name, Number(asked))) : undefined,
  ]);
  if (it instanceof Response) return it;
  if (!it.keepsIssues) return c.notFound();
  const { screen, spot } = it;
  const sprint = asked ? named : running;
  // Until the first one is started there is only the plan.
  if (!sprint || stateOf(sprint) === "planned") return c.redirect(sprintAddress(name, "plan"), 302);
  if (asked && sprint.id === running?.id) return c.redirect(addressWith(screen.url, { n: null }), 302);

  const isOwner = screen.viewer.role === "root";
  const isOver = stateOf(sprint) === "ended";
  const queries: Queries<Rows> = [
    storiesOf(work, name, [sprint.id]),
    isOwner && !isOver ? cameUpQuery(work, name, sprint, CAME_UP) : NOTHING,
    isOver ? NOTHING : besidesQuery(work, name, sprint.id),
    pastQuery(work, name, PAST),
    momentsQuery(name, sprint.id),
    spot.open ? paneQuery(work, name, spot.open) : NOTHING,
  ];
  const drawn = await inside<Rows>(it, {
    at: "sprint",
    place: `sprint ${sprint.n}`,
    queries,
    draw([stories = [], cameUp = [], besides = [], past = [], moments = [], pane]) {
      const n = besides[0]?.n ?? 0;
      const run: Run = { it, sprint, stories, isOver: isOver || (stories.length > 0 && stories.every(isDone)) };
      return {
        centre: [
          about(run),
          run.isOver ? lookBack(run, moments) : waiting(run),
          rest(run),
          cameUp.length > 0 && onTheWay(run, cameUp),
          !isOver &&
            n > 0 &&
            html`<p class="besides">${more(inProgress(it), SPRINT_WORDS[screen.lang].besides(n))}</p>`,
          earlier(run, past),
          !isOver && foot(run),
        ],
        toast: saysSprint(screen),
        chosen: spot.open
          ? { label: spot.open, inner: drawPane(pane, screen), close: addressWith(screen.url, { open: null }) }
          : undefined,
      };
    },
    scripts: [ISSUE_SCRIPT],
  });
  return c.html(drawn);
});

type Rows = [Story, Candidate, { n: number }, PastSprint, Moment, PaneRow];

export interface Run {
  it: Around;
  sprint: SprintRow;
  /** All issues of it, in their order. */
  stories: readonly Story[];
  /** The next one has begun, or nothing is left to do. */
  isOver: boolean;
}

const isDone = ({ state }: Story): boolean => isClosed(state);

const inProgress = ({ look }: Around): string =>
  placeAddress(
    { project: look.project, picked: { issues: { state: ["in_progress", "in_review"] } }, text: undefined },
    "issues",
  );

// --- What an issue waits for ---

/** What it waits for of whoever looks: an answer, that they receive it, or that they read it again; or it is theirs to do. */
type Turn = "answer" | "receive" | "read" | "do";
function turnOf(screen: Screen, story: Story): Turn | undefined {
  const { state, accepted_at, doer, reviewed_at } = story;
  if (isClosed(state)) return undefined;
  if (isAsked(screen, story)) return "answer";
  if (state === "in_review") return !accepted_at && receives(screen, story) ? "receive" : undefined;
  if (doer !== null) return doer === screen.viewer.userId ? "do" : undefined;
  return isToBegin(state) && !reviewed_at && screen.viewer.role === "root" ? "read" : undefined;
}

/** What it waits for of anybody else, in a few words. Nothing: it is worked on. */
function waitsFor(screen: Screen, story: Story): string | undefined {
  const { waits } = SPRINT_WORDS[screen.lang];
  const { state, doer, receiver } = story;
  const receiving = who(screen, receiver, story.receiver_name, "owner");
  if (isClosed(state)) return undefined;
  if (state === "in_review") return story.accepted_at ? waits.merge : waits.review(receiving);
  if (story.since) {
    const [asked] = JSON.parse(story.questions) as Question[];
    return waits.answer(asked?.to ? receiving : who(screen, null, null, "owner"));
  }
  if (doer) return waits.person(who(screen, doer, story.doer_name, "agent"));
  if (!isToBegin(state)) return undefined;
  const blockers = JSON.parse(story.blockers) as string[];
  if (blockers.length) return waits.blockers(blockers.join(", "));
  if (story.parts) return waits.parts;
  return story.reviewed_at ? waits.turn : waits.reader;
}

// --- How far it is ---

/** What the line of all its issues tells apart. */
const STAGES = ["done", "yours", "going", "todo"] as const;
type Stage = (typeof STAGES)[number];
function stageOf(screen: Screen, story: Story): Stage {
  const { state } = story;
  if (isClosed(state) || story.accepted_at) return "done";
  const turn = turnOf(screen, story);
  if (turn && turn !== "do") return "yours";
  return isToBegin(state) ? "todo" : "going";
}

function about({ it, sprint, stories, isOver }: Run): Html {
  const { screen, project, mayChange } = it;
  const t = SPRINT_WORDS[screen.lang];
  const isEnded = !!sprint.ended_at;
  const says = html`${t.nth(sprint.n)}<span>${isEnded ? html`${time(sprint.started_at!, screen.clock)} – ${time(sprint.ended_at!, screen.clock)}` : t.since(time(sprint.started_at!, screen.clock))}</span>`;
  const stages = stories.filter(({ state }) => state !== "canceled").map((story) => stageOf(screen, story));
  const counted = STAGES.map((stage) => ({ stage, n: stages.filter((one) => one === stage).length })).filter(
    ({ n }) => n,
  );
  const legend = counted.map(
    ({ stage, n }) => html`<li class="${stage}"><i aria-hidden="true"></i>${t.legend[stage]} <b>${n}</b></li>`,
  );
  // What waits for nobody any more is no news: a sprint that is over has its look back.
  const far =
    !isOver &&
    stages.length > 0 &&
    html`<div class="far"><div class="stages" aria-hidden="true">${STAGES.flatMap((stage) => stages.filter((one) => one === stage)).map((stage) => html`<i class="${stage}"></i>`)}</div><ul>${legend}</ul></div>`;
  return html`<section class="block sprint" data-block="goal">${head(it, "sprint", true, says)}${goalOf(screen, project.name, sprint, mayChange && !isOver)}${far}</section>`;
}

// --- Its issues ---

/** The line of an issue, which opens it beside the sprint. */
function storyRow(
  { it: { screen, spot } }: Pick<Run, "it">,
  story: Story,
  { href, says }: { href?: string; says?: Piece } = {},
): Html {
  const { key, state, receiver } = story;
  const { states } = KIND_WORDS[screen.lang];
  const t = SPRINT_WORDS[screen.lang];
  const work = workIn(story.work);
  const waits = says ?? waitsFor(screen, story);
  return row({
    href: href ?? addressWith(screen.url, { open: key }),
    title: story.title,
    sign: stateSign(state, screen.lang),
    under: [
      key,
      // Where a conversation works on it, its mark says more than the state.
      waits ?? (!isClosed(state) && !work.length && states[state]),
      urgency(story, screen.lang),
      // Whoever receives it is named where that is not said already.
      receiver !== null &&
        !isClosed(state) &&
        state !== "in_review" &&
        t.receiver(who(screen, receiver, story.receiver_name, "owner")),
    ],
    mark: markPlace(key, state, work, screen),
    current: !href && spot.open === key,
    data: { "data-open": !href || undefined },
  });
}

/** What waits for whoever looks: first what others wait for, then what is made, and what is theirs to do. */
function waiting(run: Run): Piece {
  const { it, stories } = run;
  const { screen, mayChange, project } = it;
  const t = SPRINT_WORDS[screen.lang];
  const of = (turn: Turn) => stories.filter((story) => turnOf(screen, story) === turn);
  const [answer, receive, read, doing] = [of("answer"), of("receive"), of("read"), of("do")];
  const n = answer.length + receive.length + read.length;
  const mayWrite = screen.viewer.sessionKind === "full";
  const asked = drawAsked(
    answer.map((story) => ({
      ...story,
      since: story.since!,
      questions: JSON.stringify(questionsFor(screen, story)),
    })),
    screen,
    { mayAnswer: mayWrite, leadsTo: (key) => addressWith(screen.url, { open: key }) },
  );
  const again = (story: Story) =>
    html`<div class="held">${storyRow(run, story, { says: html`<span class="yours">${t.toRead}</span>` })}${
      mayChange &&
      html`<div class="acts">${form(screen, `/issues/${story.key}/reviewed`, { version: story.version, back: addressAfter(screen, "reviewed", story.key) }, html`<button class="btn">${t.letBegin}</button>`)}</div>`
    }</div>`;
  return [
    n > 0 &&
      html`<section class="block" data-block="yours"><h2>${t.yours}${count(n)}</h2>${answer.length > 0 && asked}${
        receive.length + read.length > 0 &&
        html`<div class="rows">${receive.map((story) => storyRow(run, story, { href: reviewAddress(project.name, story.key), says: html`<span class="yours">${t.toReceive}</span>` }))}${read.map(again)}</div>`
      }</section>`,
    doing.length > 0 &&
      html`<section class="block" data-block="doing"><h2>${t.doing}<span class="n">${doing.length}</span></h2><div class="rows">${doing.map((story) => storyRow(run, story, { says: KIND_WORDS[screen.lang].states[story.state] }))}</div></section>`,
  ];
}

/** Those that wait for somebody else, or are worked on: what is on its way before what is to come, and what is done at a press. */
function rest(run: Run): Piece {
  const { it, stories, isOver } = run;
  const { screen } = it;
  const t = SPRINT_WORDS[screen.lang];
  if (!stories.length) return html`<section class="block"><p class="empty">${title(t.nothingIn)}</p></section>`;
  const others = stories.filter((story) => !isDone(story) && !turnOf(screen, story));
  const rank = (state: IssueState) => (state === "in_progress" ? 0 : state === "in_review" ? 1 : 2);
  others.sort((a, b) => rank(a.state) - rank(b.state));
  const done = stories.filter(isDone);
  const rows = (those: readonly Story[]) => html`<div class="rows">${those.map((story) => storyRow(run, story))}</div>`;
  if (isOver)
    return html`<section class="block" data-block="done"><h2>${t.received}<span class="n">${done.length}</span></h2>${rows(done)}</section>`;
  const isAlone = others.length + done.length === stories.length;
  return (
    others.length + done.length > 0 &&
    html`<section class="block" data-block="rest">${others.length > 0 && html`<h2>${isAlone ? KIND_WORDS[screen.lang].issues : t.rest}<span class="n">${others.length}</span></h2>${rows(others)}`}${
      done.length > 0 &&
      html`<details class="fold" data-key="done"><summary>${t.over(done.length)}${icon("down", 16)}</summary>${rows(done)}</details>`
    }</section>`
  );
}

/** What has come up since it began: the owner says of each whether it is for later or for now. */
function onTheWay(run: Run, cameUp: readonly Candidate[]): Html {
  const { screen, mayChange } = run.it;
  const t = SPRINT_WORDS[screen.lang];
  const total = cameUp[0]?.total ?? 0;
  const line = (story: Candidate) =>
    html`<div class="held wide">${storyRow(run, story, { says: time(story.created_at, screen.clock) })}${
      mayChange &&
      html`<div class="acts">${deed(screen, story.key, "by", {}, html`<button class="btn">${t.later}</button>`, "by")}${deed(screen, story.key, "now", { version: story.version }, html`<button class="btn">${t.doNow}</button>`, "now")}</div>`
    }</div>`;
  return html`<section class="block" data-block="came-up"><h2>${t.cameUp}<span class="n">${total}</span></h2><p class="soft">${title(t.notIn)}</p><div class="rows">${cameUp.map(line)}</div></section>`;
}

function earlier({ it, sprint }: Run, past: readonly PastSprint[]): Piece {
  const { screen, project } = it;
  const t = SPRINT_WORDS[screen.lang];
  const those = past.filter(({ n }) => n !== sprint.n);
  const line = ({ n, goal, ended_at, done }: PastSprint) =>
    row({
      href: sprintAddress(project.name, "sprint", n),
      title: goal || t.nth(n),
      under: [goal && t.nth(n), t.nDone(done)],
      end: time(ended_at!, screen.clock),
    });
  return (
    those.length > 0 &&
    html`<section class="block" data-block="past"><h2>${t.past}</h2><div class="rows">${those.map(line)}</div></section>`
  );
}

/** Where to go on: to what is made, or once all is done to the next plan. */
function foot({ it, stories, isOver }: Run): Piece {
  const { screen, project } = it;
  const t = SPRINT_WORDS[screen.lang];
  const made = stories.filter((story) => turnOf(screen, story) === "receive");
  const drawn = (says: string, href: string, does: string) =>
    html`<section class="decide" data-key="on"><p>${title(says)}</p><a class="btn go" href="${href}">${does}</a></section>`;
  if (isOver) return screen.viewer.role === "root" && drawn(t.allOver, sprintAddress(project.name, "plan"), t.toNext);
  const [first] = made;
  return first && drawn(t.waitToReceive(made.length), reviewAddress(project.name, first.key), t.lookAt(made.length));
}
