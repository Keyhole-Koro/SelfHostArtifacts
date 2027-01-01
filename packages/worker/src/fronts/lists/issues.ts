import type { IssueState, Where } from "@codesk/shared";
import { isOwner, projectChangeableBy } from "../../access/access.ts";
import { NOTHING, type Sql, sql } from "../../core/sql.ts";
import type { AskedRow } from "../../issues/asked.ts";
import { issuesCookie } from "../../ui/cookies.ts";
import { settingsAddress } from "../../ui/frame.ts";
import { html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { more } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import type { ListRow } from "../blocks/list.ts";
import { type PickBlock, type PickRow, pickQuery } from "../blocks/pick.ts";
import type { WideLook } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { issueBoard } from "./board.ts";
import type { FullList, ListPlace } from "./index.ts";
import { issueRows } from "./issue-rows.ts";
import { drawHead, drawMenu, drawSwitch, listAs } from "./parts.ts";
import { LIST_WORDS } from "./words.ts";

/** A way to show all issues. */
export interface IssueWay<Row extends ListRow | AskedRow = ListRow | AskedRow>
  extends Pick<FullList, "size" | "total" | "scripts"> {
  query: Sql<Row>;
  /** The issues that it shows. By what one can narrow them is counted among these. */
  shown: WideLook;
  /** What stands under the head of the list. `add`: where a new issue begins that is in a state; undefined: they may add none. */
  draw(rows: Row[] | undefined, scene: Scene, add: ((state?: IssueState) => string) | undefined): Piece;
}

type Rows = [ListRow | AskedRow, milestones: PickRow, labels: PickRow, reviewed: PickRow, may: { changeable: number }];

const pick = (field: string): PickBlock => ({ id: field, show: "pick", of: "issues", field });

/** All issues of a project, or of all projects: by state under each other, or on a board. */
export function issueList(it: ListPlace): FullList<Rows> {
  const { look, spot, screen, counted } = it;
  const { size, total, scripts, query, shown, draw } = spot.as === "board" ? issueBoard(it) : issueRows(it);
  return {
    size,
    total,
    scripts,
    queries: [
      query,
      // Two projects can have a milestone of the same name, which are not one.
      look.project ? pickQuery(pick("milestone"), shown) : NOTHING,
      pickQuery(pick("label"), shown),
      isOwner(look.reader.actor) ? pickQuery(pick("reviewed"), shown) : NOTHING,
      sql`select exists (select 1 from issue_trackers k where ${look.project ? sql`k.project = ${look.project}` : sql`true`}
        and ${projectChangeableBy(look.reader.actor, sql`k.project`)}) as changeable`,
    ],
    draw([rows, milestones, labels, reviewed, may], scene) {
      const t = LIST_WORDS[screen.lang];
      const menu = drawMenu(
        { ...scene, region: "right" },
        [
          { block: pick("milestone"), rows: milestones },
          { block: pick("label"), rows: labels },
          // Most lists have none that is reviewed: nobody misses it when the database has given out.
          { block: pick("reviewed"), rows: reviewed ?? [] },
        ],
        it.mayChange && look.project && more(`${settingsAddress(look.project)}#issues`, t.settings),
      );
      const add = may?.[0]?.changeable && screen.viewer.sessionKind === "full" ? newIssue : undefined;
      const addButton =
        add &&
        html`<a class="btn" href="${add()}" aria-keyshortcuts="c">${icon("plus", 18)}<span>${t.newIssue}</span></a>`;
      const isEmpty = !look.text && !look.picked.issues && !counted.some(({ n }) => n);
      return html`${drawHead(it, "issues", [menu, !isEmpty && drawWays(), addButton])}${draw(rows, scene, add)}`;
    },
  };

  /**
   * A list or a board. What is picked goes along, but for the states: a board has all of them. The browser keeps which one
   * was chosen (ui/frame/ways.browser.ts), and the issues of this project are shown like that until the other one is.
   */
  function drawWays(): Piece {
    const t = LIST_WORDS[screen.lang];
    const to = (changes: Record<string, string | null>) => addressWith(screen.url, { ...changes, page: null });
    const kept = issuesCookie(look.project ?? "");
    return drawSwitch(t.view, [
      { name: t.asList, href: to({ as: listAs(screen) }), current: spot.as !== "board", remember: `${kept}=list` },
      {
        name: t.asBoard,
        href: to({ as: "board", "issues.state": null, "issues.waiting": null }),
        current: spot.as === "board",
        remember: `${kept}=board`,
      },
    ]);
  }

  /** The screen for a new issue begins with what the list is narrowed to. */
  function newIssue(state?: IssueState): string {
    const picked: Where = { ...look.picked.issues, ...(state && { state }) };
    const query = new URLSearchParams(look.project ? { project: look.project } : {});
    for (const field of ["milestone", "label", "state"])
      if (typeof picked[field] === "string") query.set(field, picked[field]);
    return query.size ? `/issues/new?${query}` : "/issues/new";
  }
}
