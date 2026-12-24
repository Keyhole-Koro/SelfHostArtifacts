import { type FrontBlock, PRIORITY_NAMES } from "@artifact/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { attributes, type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { addressWith } from "../../ui/screen.ts";
import { KINDS, type Look, rowsOf } from "../kinds.ts";
import type { Draw, Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { valueName } from "./list.ts";

export type PickBlock = Extract<FrontBlock, { show: "pick" }>;

/** A value of the field, with how many rows have it: of issues the open ones, and how many of all that there were are done. */
export interface PickRow {
  value: string | number;
  count: number;
  done: number | null;
  all: number | null;
}

const MOST = 30;

export function pickQuery({ of, field }: PickBlock, look: Look): Sql {
  const { from, value, rank } = KINDS[of];
  if (of === "issues") {
    const rows = rowsOf("issues", look, {}, { but: field, closed: true });
    const counts = sql`count(*) filter (where i.state not in ('done', 'canceled')) as count,
      count(*) filter (where i.state = 'done') as done, count(*) filter (where i.state <> 'canceled') as "all"`;
    if (field === "milestone")
      return sql`select m.name as value, coalesce(n.count, 0) as count, coalesce(n.done, 0) as done, coalesce(n."all", 0) as "all"
        from issue_milestones m left join (select i.milestone, ${counts} from ${from} where ${rows} group by i.milestone) n on n.milestone = m.id
        where m.project = ${look.project} and m.closed_at is null order by m.due is null, m.due, m.created_at limit ${MOST}`;
    if (field === "label")
      return sql`select l.label as value, ${counts} from ${from} join issue_labels l on l.issue_id = i.id
        where ${rows} group by l.label having count > 0 order by count desc, l.label limit ${MOST}`;
    return sql`select ${value[field] ?? sql`null`} as value, ${counts} from ${from} where ${rows} group by 1
      having count > 0 order by min(${rank[field] ?? sql`0`}) limit ${MOST}`;
  }
  return sql`select l.label as value, count(*) as count, null as done, null as "all" from ${from} join labels l on l.artifact_id = a.id
    where ${rowsOf(of, look, {}, { but: field })} group by l.label order by count desc, l.label limit ${MOST}`;
}

// --- Drawing ---

interface Choice {
  name: string;
  href: string;
  /** Nothing for "all": the numbers of the others need not add up to it, as a page can have several labels. */
  count?: number;
  current: boolean;
}

/** "All", then each value. Picking another one closes what is open beside, as that may not be among them. */
function choicesOf({ of, field }: PickBlock, rows: PickRow[], { screen, look }: Scene): Choice[] {
  const name = `${of}.${field}`;
  const picked = look.picked[of]?.[field];
  const to = (value: string | null) => addressWith(screen.url, { [name]: value, open: null });
  const plain = (value: string | number) =>
    field === "priority" ? PRIORITY_NAMES[Number(value)]! : field === "waiting" ? String(!!value) : String(value);
  return [
    { name: FRONT_WORDS[screen.lang].all, href: to(null), current: picked === undefined },
    ...rows.map(({ value, count }) => ({
      name: valueName(field, value, screen),
      href: to(plain(value)),
      count,
      current: String(picked) === plain(value),
    })),
  ];
}

/** Rows in a pane, one switch in the header. */
export const drawPick: Draw<PickBlock, PickRow[]> = (block, rows, scene) => {
  const t = FRONT_WORDS[scene.screen.lang];
  if (!rows.length) return html`<p class="empty">${t.nothing.values}</p>`;
  const choices = choicesOf(block, rows, scene);
  const now = ({ current }: Choice) => attributes({ "aria-current": current && "true" });
  if (scene.region === "header")
    return html`<span class="seg" role="group" aria-label="${t.fields[block.field]}">${choices.map(
      (choice) => html`<a href="${choice.href}"${now(choice)}>${choice.name}</a>`,
    )}</span>`;
  return html`<div class="rows">${choices.map(
    (choice) =>
      html`<a class="row" href="${choice.href}"${now(choice)}><span class="t w">${choice.name}</span>${choice.count === undefined ? null : html`<span class="m">${choice.count}</span>`}</a>`,
  )}</div>`;
};

/** The same as a line of chips above the lists, for when the pane at the left is not there. */
export function drawChips(block: PickBlock, rows: PickRow[], scene: Scene): Html | null {
  if (!rows.length) return null;
  const label = FRONT_WORDS[scene.screen.lang].fields[block.field];
  return html`<div class="chips picks" role="group" aria-label="${label}">${choicesOf(block, rows, scene).map(chip)}</div>`;
}

export const chip = ({ name, href, count, current }: Choice): Html =>
  html`<a class="chip" href="${href}"${attributes({ "aria-current": current && "true" })}>${name}${count === undefined ? null : html`<span class="m">${count}</span>`}</a>`;

/** What is picked in a field that no block on the screen shows, as a chip that takes it off. */
export function takeOff({ of, field }: Pick<PickBlock, "of" | "field">, value: string, { screen }: Scene): Html {
  const href = addressWith(screen.url, { [`${of}.${field}`]: null, open: null });
  return html`<a class="chip" aria-current="true" href="${href}" aria-label="${FRONT_WORDS[screen.lang].takeOff(value)}">${value}${icon("close", 14)}</a>`;
}
