import { type IssueState, isClosed } from "@artifact/shared";
import { isOwner, projectChangeableBy } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { more } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import type { Around } from "../around.ts";
import { type AskRow, askQuery, drawAskedIn } from "../blocks/ask.ts";
import { drawGroups, type ListBlock, type ListRow, listQuery } from "../blocks/list.ts";
import { chip, type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import { KINDS, type Look, rowsOf } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import type { FullList } from "./index.ts";
import { drawHead, drawMenu, drawNothing, drawParts, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 50;
const QUESTIONS = 20;
/** The states in the order in which the list has them. */
const STATES = ["in_review", "in_progress", "todo", "backlog", "done", "canceled"] as const;

interface CountRow {
  state: IssueState;
  n: number;
  waits: number;
}
interface AboutRow {
  /** The project keeps issues. */
  tracked: number;
  /** Whoever looks may add some. */
  changeable: number;
}
type Answers = [ListRow[] | AskRow[], CountRow[], PickRow[], PickRow[], AboutRow[]];

const pick = (field: string): PickBlock => ({ id: field, show: "pick", of: "issues", field });

/** All issues of a project: the open ones by state, or those that are picked. Those that wait for the owner with their questions. */
export function issueList(it: Around): FullList {
  const { look, spot } = it;
  const picked = look.picked.issues ?? {};
  const states = [picked["state"] ?? []].flat() as IssueState[];
  const forOwner = isOwner(look.reader.actor);
  const asks = forOwner && picked["waiting"] === true;
  const [size, skip] = asks ? [QUESTIONS, (spot.part - 1) * QUESTIONS] : [ROWS, (spot.part - 1) * ROWS];
  // What all of them have in common need not stand in every row.
  const fields = ["title", "key", forOwner && "waiting", "priority", !picked["milestone"] && "milestone", "label"];
  const block: ListBlock = {
    id: "all",
    show: "list",
    of: "issues",
    fields: [...fields.filter((field) => field !== false), "blocked", "boxes", "pulls", "updated"],
    limit: size,
    ...(states.length === 1 ? {} : { group: "state" }),
  };

  return {
    queries: [
      asks ? askQuery({ limit: size }, look, skip) : listQuery(block, look, skip),
      countQuery(look),
      pickQuery(pick("milestone"), look),
      pickQuery(pick("label"), look),
      sql`select exists (select 1 from issue_trackers where project = ${look.project}) as tracked,
        ${projectChangeableBy(look.reader.actor, sql`${look.project}`)} as changeable`,
    ],
    isBeyond: ([rows]) => spot.part > 1 && !rows!.length,
    draw: (answers, scene) => draw(answers as Answers, scene),
  };

  function draw([rows, counts, milestones, labels, [about]]: Answers, scene: Scene): Piece {
    const t = LIST_WORDS[scene.screen.lang];
    if (!about!.tracked) return drawBeginning(it);
    const menu = drawMenu(
      { ...scene, region: "right" },
      [
        { block: pick("milestone"), rows: milestones },
        { block: pick("label"), rows: labels },
      ],
      it.mayChange && more(`${settingsAddress(look.project)}#issues`, t.settings),
    );
    const first = rows[0]?.total ?? 0;
    const list = asks ? drawAskedIn(rows as AskRow[], scene) : drawGroups(block, rows as ListRow[], scene);
    const isNarrowed = Object.keys(picked).length > 0;
    return html`${drawHead(it, "issues", [menu, mayAdd(about!) && addButton()])}${drawChips(counts, scene)}<section class="block is-list" data-block="all">${
      rows.length ? list : drawNothing(it, "issues", isNarrowed)
    }${drawParts(it, size, rows.length, first)}</section>`;
  }

  /** All open ones, those that wait for the owner, and each state that has some, with how many there are. */
  function drawChips(counts: CountRow[], scene: Scene): Piece {
    const { lang, url } = scene.screen;
    const t = LIST_WORDS[lang];
    const open = counts.filter(({ state }) => !isClosed(state));
    const waits = forOwner ? sum(open.map((row) => row.waits)) : 0;
    const to = (state: string | null, waiting: string | null) =>
      addressWith(url, { "issues.state": state, "issues.waiting": waiting, open: null, page: null });
    const there = STATES.map((state) => ({ state, count: counts.find((row) => row.state === state)?.n ?? 0 }));
    return html`<div class="chips" role="group" aria-label="${t.states}">${[
      ...drawTakeOffs(it, "issues", ["milestone", "label", "priority"], scene),
      chip({
        name: t.open,
        href: to(null, null),
        count: sum(open.map(({ n }) => n)),
        current: !states.length && !asks,
      }),
      (waits > 0 || asks) &&
        chip({ name: FRONT_WORDS[lang].waiting, href: to(null, "true"), count: waits, current: asks }),
      ...there
        .filter(({ state, count }) => count || states.includes(state))
        .map(({ state, count }) =>
          chip({
            name: KIND_WORDS[lang].states[state],
            href: to(state, null),
            count,
            current: states.includes(state),
          }),
        ),
    ]}</div>`;
  }

  /** The screen for a new issue begins with what the list is narrowed to. */
  function addButton(): Piece {
    const of = { milestone: "milestone", label: "label", state: "state" };
    const query = new URLSearchParams({ project: look.project });
    for (const [field, name] of Object.entries(of))
      if (typeof picked[field] === "string") query.set(name, String(picked[field]));
    return html`<a class="btn" href="/issues/new?${String(query)}">${icon("plus", 18)}<span>${LIST_WORDS[it.screen.lang].newIssue}</span></a>`;
  }

  function mayAdd({ changeable }: AboutRow): boolean {
    return !!changeable && it.screen.viewer.sessionKind === "full";
  }
}

const sum = (numbers: number[]): number => numbers.reduce((all, n) => all + n, 0);

/** How many there are in each state, whichever state is picked, and how many of them wait for the owner. */
function countQuery(look: Look): Sql {
  const { state: _state, waiting: _waiting, ...others } = look.picked.issues ?? {};
  const all = rowsOf("issues", { ...look, picked: { issues: others } }, {}, { closed: true });
  return sql`select i.state, count(*) as n, count(i.decision_at) as waits from ${KINDS.issues.from} where ${all} group by i.state`;
}

/** The project keeps no issues. The owner can begin with them. */
function drawBeginning({ screen, mayChange, project }: Around): Piece {
  const t = LIST_WORDS[screen.lang];
  const start = html`<p><a class="btn go" href="${settingsAddress(project.name)}#issues">${t.begin}</a></p>`;
  return html`<section class="block"><h2>${KIND_WORDS[screen.lang].issues}</h2><p class="empty">${t.notUsed}</p>${mayChange && start}</section>`;
}
