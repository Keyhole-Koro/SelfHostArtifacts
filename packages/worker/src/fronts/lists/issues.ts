import { CLOSED_STATES, type IssueState, isClosed, OPEN_STATES } from "@artifact/shared";
import { projectChangeableBy } from "../../access/access.ts";
import { sql } from "../../core/sql.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { more } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import type { Around } from "../around.ts";
import { type AskRow, askQuery, drawAskedIn } from "../blocks/ask.ts";
import { drawGroups, type ListBlock, type ListRow, partQuery } from "../blocks/list.ts";
import { chip, type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import type { Look } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { blockFor } from "../waiting.ts";
import { FRONT_WORDS } from "../words.ts";
import { foundIn, MANY } from "./counts.ts";
import type { FullList } from "./index.ts";
import { drawHead, drawMenu, drawNothing, drawPart, drawTakeOffs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 50;
const QUESTIONS = 20;
/** The states in the order in which the list has them. */
const STATES = ["in_review", "in_progress", "todo", "backlog", "done", "canceled"] as const;

type Rows = (ListRow | AskRow)[];
type Answers = [rows?: Rows, milestones?: PickRow[], labels?: PickRow[], may?: { changeable: number }[]];

const pick = (field: string): PickBlock => ({ id: field, show: "pick", of: "issues", field });

/**
 * All issues of a project: the open ones by state, or those that are picked; closed ones too, when somebody looks for words
 * that only these have. Those that wait for the owner stand there with their questions.
 */
export function issueList(it: Around): FullList {
  const { look, spot, counted } = it;
  const picked = look.picked.issues ?? {};
  const asks = picked["waiting"] === true;
  /** How many issues in a state the list has. */
  const inState = (state: IssueState): number => {
    const { n, waits } = counted.find((row) => row.state === state) ?? { n: 0, waits: 0 };
    return picked["waiting"] === undefined ? n : picked["waiting"] ? waits : n - waits;
  };

  const named = [picked["state"] ?? []].flat() as IssueState[];
  // Whoever looks for words is often after something that is done already. So these are shown even where "Filter" says 0,
  // which is how many are open.
  const closed = look.text && !OPEN_STATES.some(inState) ? CLOSED_STATES.filter(inState) : [];
  /** The states that it shows, when these are not simply all open ones. */
  const only = named.length ? named : closed;
  const states = only.length ? only : OPEN_STATES;
  const total = sum(states.map(inState));
  const shown: Look = {
    ...look,
    picked: { ...look.picked, issues: { ...picked, state: states } },
    found: look.text ? foundIn(counted.filter(({ state }) => states.includes(state!))) : undefined,
  };
  const size = asks ? QUESTIONS : ROWS;
  const skip = (spot.part - 1) * size;
  // What all of them have in common need not stand in every row.
  const milestone = picked["milestone"] ? [] : ["milestone"];
  const block = blockFor(look.reader.actor, {
    id: "all",
    show: "list",
    of: "issues",
    fields: ["title", "key", "waiting", "priority", ...milestone, "label", "blocked", "boxes", "pulls", "updated"],
    limit: size,
    ...(named.length !== 1 && { group: "state" }),
  }) as ListBlock;

  return {
    total,
    size,
    queries: [
      asks ? askQuery({ limit: size }, shown, skip) : partQuery(block, shown, skip),
      pickQuery(pick("milestone"), shown),
      pickQuery(pick("label"), shown),
      sql`select ${projectChangeableBy(look.reader.actor, sql`${look.project}`)} as changeable`,
    ],
    draw: (answers, scene) => draw(answers as Answers, scene),
  };

  function draw([rows, milestones, labels, may]: Answers, scene: Scene): Piece {
    const t = LIST_WORDS[scene.screen.lang];
    if (!it.keepsIssues) return drawBeginning(it);
    const menu = drawMenu(
      { ...scene, region: "right" },
      [
        { block: pick("milestone"), rows: milestones },
        { block: pick("label"), rows: labels },
      ],
      it.mayChange && more(`/issues/settings?project=${encodeURIComponent(look.project)}`, t.settings),
    );
    const mayAdd = !!may?.[0]?.changeable && it.screen.viewer.sessionKind === "full";
    return html`${drawHead(it, "issues", [menu, mayAdd && addButton()])}${drawChips(scene)}${drawPart(it, { size, total }, rows, (some) => drawRows(some, scene))}`;
  }

  function drawRows(rows: Rows, scene: Scene): Piece {
    const inTheWay = counted.some(({ n }) => n) ? ["state", "waiting"].filter((field) => field in picked) : [];
    if (!rows.length) return drawNothing(it, "issues", inTheWay);
    if (asks) return drawAskedIn(rows as AskRow[], scene);
    return drawGroups(
      block,
      (rows as ListRow[]).map((row) => ({ ...row, in_group: inState(row.state!) })),
      scene,
    );
  }

  /** All open ones, those that wait for the owner, and each state that has some, with how many there are. */
  function drawChips(scene: Scene): Piece {
    const { lang, url } = scene.screen;
    const t = LIST_WORDS[lang];
    const open = counted.filter(({ state }) => !isClosed(state!));
    const waits = sum(open.map((row) => row.waits));
    const to = (state: string | null, waiting: string | null) =>
      addressWith(url, { "issues.state": state, "issues.waiting": waiting, open: null, page: null });
    const there = STATES.map((state) => ({ state, n: counted.find((row) => row.state === state)?.n ?? 0 }));
    // The other chips show a state, and those that wait.
    const others = ["milestone", "label", "priority", ...(asks ? [] : ["waiting"])];
    return html`<div class="chips" role="group" aria-label="${t.states}">${[
      ...drawTakeOffs(it, "issues", others, scene),
      // Where the closed ones stand in for them, it would lead to these again.
      !closed.length &&
        chip({
          name: t.open,
          href: to(null, null),
          count: sum(open.map(({ n }) => n)),
          current: !only.length && !asks,
        }),
      (waits > 0 || asks) &&
        chip({ name: FRONT_WORDS[lang].waiting, href: to(null, "true"), count: waits, current: asks }),
      ...there
        .filter(({ state, n }) => n || only.includes(state))
        .map(({ state, n }) =>
          chip({
            name: KIND_WORDS[lang].states[state],
            href: to(state, null),
            count: isClosed(state) && n >= MANY ? `${MANY}+` : n,
            current: only.includes(state),
          }),
        ),
    ]}</div>`;
  }

  /** The screen for a new issue begins with what the list is narrowed to. */
  function addButton(): Piece {
    const query = new URLSearchParams({ project: look.project });
    for (const field of ["milestone", "label", "state"])
      if (typeof picked[field] === "string") query.set(field, picked[field]);
    return html`<a class="btn" href="/issues/new?${String(query)}">${icon("plus", 18)}<span>${LIST_WORDS[it.screen.lang].newIssue}</span></a>`;
  }
}

const sum = (numbers: number[]): number => numbers.reduce((all, n) => all + n, 0);

/** The project keeps no issues. The owner can begin with them. */
function drawBeginning({ screen, mayChange, project }: Around): Piece {
  const t = LIST_WORDS[screen.lang];
  const start = html`<p><a class="btn go" href="/issues/settings?project=${encodeURIComponent(project.name)}">${t.begin}</a></p>`;
  return html`<section class="block"><h2>${KIND_WORDS[screen.lang].issues}</h2><p class="empty">${t.notUsed}</p>${mayChange && start}</section>`;
}
