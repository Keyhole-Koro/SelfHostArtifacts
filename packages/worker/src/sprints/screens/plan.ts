/**
 * Where the owner plans the next sprint: its goal, the issues in their order, who does each and who receives it, and what
 * else there is to choose from. At the lower edge it is started. Agents fill it with issues and goals, and everybody who
 * sees the project may look.
 */
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { NOTHING, type Queries } from "../../core/sql.ts";
import { type Around, around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { placeAddress } from "../../fronts/scene.ts";
import { answers } from "../../issues/asked.ts";
import { drawPane, type PaneRow, paneQuery } from "../../issues/pane.ts";
import { urgency } from "../../issues/pieces.ts";
import { type Person, receiversQuery } from "../../issues/receiving.ts";
import { type Taker, takersQuery } from "../../issues/reviewed.ts";
import { ISSUE_SCRIPT } from "../../issues/screens/writer.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { findField, form, more, row, stateSign, title } from "../../ui/parts.ts";
import { valueMenu } from "../../ui/pieces.ts";
import { addressAfter, addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { sprintAddress } from "../address.ts";
import { type Candidate, candidatesQuery, type Story, storiesOf } from "../rows.ts";
import { ideasOf, type Sprints, sprintsOf } from "../store.ts";
import { SPRINT_WORDS } from "../words.ts";
import { deed, goalOf, head, isAsked, questionsFor, saysSprint, signButton, who } from "./pieces.ts";

/** So many are there to choose from at once. */
const CANDIDATES = 30;

export const planScreen = new Hono<AppEnv>();

planScreen.get("/p/:project/plan", signedIn, async (c) => {
  const { work } = c.var;
  const name = c.req.param("project");
  const [it, sprints] = await Promise.all([around(c, name), sprintsOf(work, name)]);
  if (it instanceof Response) return it;
  if (!it.keepsIssues) return c.notFound();
  const { screen, spot } = it;
  const { planned, running } = sprints;
  const queries: Queries<Rows> = [
    storiesOf(work, name, [running?.id, planned?.id], { open: true }),
    screen.viewer.role === "root" ? candidatesQuery(work, name, spot.text, CANDIDATES) : NOTHING,
    receiversQuery(work, name),
    takersQuery(work, name),
    spot.open ? paneQuery(work, name, spot.open) : NOTHING,
  ];
  const drawn = await inside<Rows>(it, {
    at: "sprint",
    place: "plan",
    queries,
    draw([stories = [], candidates = [], people = [], takers = [], pane]) {
      const plan: Plan = {
        ...{ it, sprints, people, takers },
        goesOn: stories.filter(({ sprint }) => sprint === running?.id),
        isNew: stories.filter(({ sprint }) => sprint === planned?.id),
      };
      return {
        centre: [about(plan), order(plan), screen.viewer.role === "root" && toChoose(plan, candidates), foot(plan)],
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

type Rows = [Story, Candidate, Person, Taker, PaneRow];

interface Plan {
  it: Around;
  sprints: Sprints;
  /** What is still open in the sprint that runs, and what comes after it. */
  goesOn: readonly Story[];
  isNew: readonly Story[];
  /** For the owner: who can do and receive something here, and the computers that take up what is started. */
  people: readonly Person[];
  takers: readonly Taker[];
}

/** Which one of the project it is, or will be. */
const nextOf = ({ planned, running }: Sprints): number => planned?.n ?? (running?.n ?? 0) + 1;

/** What it is to be about: the goal, and those that agents propose. */
function about({ it, sprints }: Plan): Html {
  const { screen, mayChange, project } = it;
  const t = SPRINT_WORDS[screen.lang];
  const { planned, running } = sprints;
  const n = nextOf(sprints);
  const goal = planned?.goal ?? "";
  const ideas = mayChange && planned ? ideasOf(planned).filter((idea) => idea !== goal) : [];
  const proposed = html`<div class="choices">${ideas.map(
    (idea, i) =>
      html`<button class="choice" name="goal" value="${idea}"><span class="n">${i + 1}</span>${title(idea)}</button>`,
  )}</div>`;
  return html`<section class="block sprint" data-block="goal">${head(it, "plan", !!running, t.nth(n))}${goalOf(screen, project.name, { n, goal }, mayChange)}${
    ideas.length > 0 &&
    html`<div class="part"><h3>${t.ideas}</h3>${form(screen, `${sprintAddress(project.name, "plan")}/goal`, { n, back: addressAfter(screen, "goal") }, proposed)}</div>`
  }</section>`;
}

/** What goes in, in the order in which it is taken up: first what goes on from the sprint that runs. */
function order(plan: Plan): Html {
  const { it, goesOn, isNew } = plan;
  const { screen, mayChange } = it;
  const t = SPRINT_WORDS[screen.lang];
  const goingOn =
    goesOn.length > 0 &&
    html`<details class="fold" data-key="goes-on"><summary>${t.goesOn(goesOn.length)}${icon("down", 16)}</summary><p>${title(t.goesOnFirst)}</p><div class="rows">${goesOn.map((story) => storyRow(plan, story, stateSign(story.state, screen.lang)))}</div></details>`;
  const planned = isNew.length
    ? html`<ol class="plan">${isNew.map((story, i) => inPlan(plan, story, i))}</ol>`
    : html`<p class="empty">${title(mayChange ? t.empty : t.ownerStarts)}</p>`;
  return html`<section class="block" data-block="order"><h2>${t.order}${isNew.length > 0 && html`<span class="n">${isNew.length}</span>`}</h2>${goingOn}${planned}</section>`;
}

/** Its line, which opens it beside the plan. */
function storyRow({ it: { screen, spot } }: Pick<Plan, "it">, story: Story, sign: Piece): Html {
  const { key, state } = story;
  const { states } = KIND_WORDS[screen.lang];
  return row({
    href: addressWith(screen.url, { open: key }),
    title: story.title,
    sign,
    under: [
      key,
      urgency(story, screen.lang),
      // Whatever has not begun is what one expects here.
      (state === "in_progress" || state === "in_review") && states[state],
      story.why && title(story.why),
    ],
    current: spot.open === key,
    data: { "data-open": true },
  });
}

/** One of the plan: what it is and why, who does it, and what has to be decided before it is begun. */
function inPlan(plan: Plan, story: Story, i: number): Html {
  const { screen, mayChange: may } = plan.it;
  const { key } = story;
  const t = SPRINT_WORDS[screen.lang];
  const move = (what: "up" | "down", disabled: boolean) =>
    deed(screen, key, what, {}, signButton(what, t[what](key), disabled));
  const acts =
    may &&
    html`<div class="acts">${move("up", i === 0)}${move("down", i === plan.isNew.length - 1)}${deed(screen, key, "out", {}, signButton("minus", t.out(key)), "out")}</div>`;
  const asks =
    isAsked(screen, story) &&
    html`<div class="now"><h3>${t.decideFirst}</h3>${answers(key, questionsFor(screen, story), screen, { mayAnswer: may, body: story.body })}</div>`;
  return html`<li data-key="${key}"><div class="held">${storyRow(plan, story, html`<span class="n">${i + 1}</span>`)}${acts}</div>${people(plan, story)}${asks}</li>`;
}

/** Who does it, and who receives it. As long as there is nobody but the owner, only they or an agent do anything. */
function people({ it, people }: Plan, story: Story): Piece {
  const { screen, mayChange } = it;
  const t = SPRINT_WORDS[screen.lang];
  const { key, doer, receiver } = story;
  const does = who(screen, doer, story.doer_name, "agent");
  const receives = who(screen, receiver, story.receiver_name, "owner");
  const others = people.filter(({ owns }) => !owns);
  const hasOthers = others.length > 0 || !!receiver;
  if (!mayChange)
    return (
      (doer || receiver) &&
      html`<dl class="who"><div><dt>${t.does}</dt><dd>${title(does)}</dd></div><div><dt>${t.receives}</dt><dd>${title(receives)}</dd></div></dl>`
    );
  const menu = (
    name: "doer" | "receiver",
    label: string,
    says: string,
    now: string | null,
    all: { value: string; says: string }[],
  ) =>
    html`<div><dt>${label}</dt><dd>${valueMenu(screen, {
      ...{ name, label, says, shows: html`<span>${title(says)}</span>` },
      action: `/issues/${key}/${name}`,
      back: addressWith(screen.url, {}),
      options: all.map(({ value, says }) => {
        const isNow = value === (now ?? "");
        return { value, shows: html`<span class="t">${title(says)}</span>${isNow && icon("check", 18)}`, isNow };
      }),
    })}</dd></div>`;
  const named = others.map(({ id, name }) => ({ value: id, says: name }));
  const self = people.filter(({ owns }) => owns).map(({ id }) => ({ value: id, says: t.you }));
  return html`<dl class="who">${menu("doer", t.does, does, doer, [{ value: "", says: t.agent }, ...self, ...named])}${
    hasOthers && menu("receiver", t.receives, receives, receiver, [{ value: "", says: t.you }, ...named])
  }</dl>`;
}

/** What else could go in, with a field to find it. */
function toChoose({ it }: Plan, candidates: readonly Candidate[]): Html {
  const { screen, spot, mayChange: may, look } = it;
  const t = SPRINT_WORDS[screen.lang];
  const total = candidates[0]?.total ?? 0;
  const find = (total > 5 || spot.text) && findField({ to: screen.url.pathname, says: t.find, value: spot.text });
  const all = placeAddress(
    { project: look.project, picked: { issues: { state: ["todo", "backlog"] } }, text: spot.text },
    "issues",
  );
  const line = (story: Candidate) =>
    html`<div class="held">${row({
      href: addressWith(screen.url, { open: story.key }),
      title: story.title,
      sign: stateSign(story.state, screen.lang),
      under: [
        story.key,
        story.candidate_at && html`<b>${t.putBy}</b>`,
        urgency(story, screen.lang),
        isAsked(screen, story) && html`<span class="yours">${t.decideFirst}</span>`,
      ],
      current: spot.open === story.key,
      data: { "data-open": true },
    })}${may && html`<div class="acts">${deed(screen, story.key, "in", {}, signButton("plus", t.add(story.key)), "in")}</div>`}</div>`;
  return html`<section class="block" data-block="candidates"><h2>${t.candidates}${total > 0 && html`<span class="n">${total}</span>`}</h2>${find}${
    candidates.length
      ? html`<div class="rows">${candidates.map(line)}</div>${total > candidates.length && more(all, t.all(total))}`
      : html`<p class="empty">${title(spot.text ? t.noneFits : t.noCandidates)}</p>`
  }</section>`;
}

/** What comes of it when they start, and the button that does. It names every issue as they have it before them. */
function foot({ it, sprints, goesOn, isNew, takers }: Plan): Piece {
  const { screen, mayChange, project } = it;
  if (!mayChange) return null;
  const t = SPRINT_WORDS[screen.lang];
  const all = [...goesOn, ...isNew];
  const asks = isNew.filter(({ since }) => since).length;
  const says = !all.length
    ? [t.toStart]
    : [asks ? t.open(asks) : takers.length ? t.begins : t.noTakers, sprints.running && t.endsNow];
  const seen = all.map(({ key, version }) => html`<input type="hidden" name="seen" value="${key}.${version}">`);
  const back = addressAfter(
    { ...screen, url: new URL(sprintAddress(project.name), screen.url) },
    "started",
    nextOf(sprints),
  );
  const button = html`<button class="btn go"${all.length ? null : html` disabled`}>${all.length ? t.start(all.length) : t.startNone}</button>`;
  return html`<section class="decide" data-key="start"><p>${title(says.filter(Boolean).join(screen.lang === "ja" ? "" : " "))}</p>${form(screen, `${sprintAddress(project.name, "plan")}/start`, { back }, [seen, button])}</section>`;
}
