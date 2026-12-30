import { CLOSED_STATES, type IssueState, isClosed, OPEN_STATES } from "@codesk/shared";
import type { AskedRow } from "../../issues/asked.ts";
import { html, type Piece } from "../../ui/html.ts";
import { addressWith } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { askQuery, drawAskedIn } from "../blocks/ask.ts";
import { drawGroups, type ListBlock, type ListRow, partQuery } from "../blocks/list.ts";
import { chip } from "../blocks/pick.ts";
import type { WideLook } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { blockFor } from "../waiting.ts";
import { FRONT_WORDS } from "../words.ts";
import { foundIn, isNarrowed, MANY } from "./counts.ts";
import type { ListPlace } from "./index.ts";
import type { IssueWay } from "./issues.ts";
import { drawNothing, drawPart, drawTakeOffs, listAs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

const ROWS = 50;
const QUESTIONS = 20;
/** The states in the order in which the list has them. */
const STATES = ["in_review", "in_progress", "todo", "backlog", "done", "canceled"] as const;

/**
 * Issues under each other: the open ones by state, or those that are picked; the closed ones, when only these have what
 * somebody looks for. Those that wait for the owner stand there with their questions.
 */
export function issueRows(it: ListPlace): IssueWay {
  const { look, spot, counted } = it;
  const picked = look.picked.issues ?? {};
  const asks = picked["waiting"] === true;
  /** How many issues in a state the list has. */
  const inState = (state: IssueState): number => {
    const { n, waits } = counted.find((row) => row.state === state) ?? { n: 0, waits: 0 };
    return picked["waiting"] === undefined ? n : picked["waiting"] ? waits : n - waits;
  };

  const named = [picked["state"] ?? []].flat() as IssueState[];
  // They are shown even where "Filter" says 0, which is how many are open.
  const closed = isNarrowed(look) && !OPEN_STATES.some(inState) ? CLOSED_STATES.filter(inState) : [];
  /** The states that it shows, when these are not simply all open ones. */
  const only = named.length ? named : closed;
  const states = only.length ? only : OPEN_STATES;
  const total = sum(states.map(inState));
  const shown: WideLook = {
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
    fields: [
      ...["title", "key", "waiting", "reviewed", "priority", ...milestone],
      ...["label", "blocked", "boxes", "pulls", "updated"],
    ],
    limit: size,
    ...(named.length !== 1 && { group: "state" }),
  }) as ListBlock;

  return {
    size,
    total,
    shown,
    query: asks ? askQuery({ limit: size }, shown, skip) : partQuery(block, shown, skip),
    draw: (rows, scene) =>
      html`${drawChips(scene)}${drawPart(it, { size, total }, rows, (some) => drawRows(some, scene))}`,
  };

  function drawRows(rows: (ListRow | AskedRow)[], scene: Scene): Piece {
    const inTheWay = counted.some(({ n }) => n) ? ["state", "waiting"].filter((field) => field in picked) : [];
    if (!rows.length) return drawNothing(it, "issues", inTheWay);
    if (asks) return drawAskedIn(rows as AskedRow[], scene);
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
    // Whoever looks at the list stays in it, also where the board would come by itself.
    const to = (state: string | null, waiting: string | null) =>
      addressWith(url, {
        "issues.state": state,
        "issues.waiting": waiting,
        open: null,
        page: null,
        as: listAs(scene.screen),
      });
    const there = STATES.map((state) => ({ state, n: counted.find((row) => row.state === state)?.n ?? 0 }));
    // The other chips show a state, and those that wait.
    const others = ["milestone", "label", "priority", "reviewed", ...(asks ? [] : ["waiting"])];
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
}

const sum = (numbers: number[]): number => numbers.reduce((all, n) => all + n, 0);
