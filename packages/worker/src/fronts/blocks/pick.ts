import type { FrontBlock, FrontKind } from "@codesk/shared";
import { projectVisibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { HOME_LABEL } from "../../pages/lists.ts";
import { attributes, type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { addressWith } from "../../ui/screen.ts";
import { KINDS, rowsOf, type WideLook, wordOf } from "../kinds.ts";
import { nameOfRows, nameOfValue } from "../row-names.ts";
import type { Draw, Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type PickBlock = Extract<FrontBlock, { show: "pick" }>;

/** A value of the field, with how many rows have it. Of issues those that are open, unless a state is picked. */
export interface PickRow {
  value: string | number;
  count: number;
}

/** So many values stand in a pane, and the others open under them. */
const FIRST = 30;
/** Nobody looks through more than that. */
const MOST = 200;

/** The values that lead to something come first. */
export function pickQuery({ of, field }: PickBlock, look: WideLook): Sql<PickRow> {
  const { from, value, rank } = KINDS[of];
  const rows = rowsOf(of, look, {}, { but: field });
  // A goal that nobody works on any more is still a goal, so that one can be picked as well.
  if (field === "milestone" && look.project)
    return sql`select m.name as value, coalesce(n.count, 0) as count from issue_milestones m
      left join (select i.milestone, count(*) as count from ${from} where ${rows} group by i.milestone) n on n.milestone = m.id
      where m.project = ${look.project} and m.closed_at is null
      order by n.count is null, m.due is null, m.due, m.created_at limit ${MOST}`;
  if (field === "label") {
    const labels =
      of === "issues"
        ? sql`issue_labels l on l.issue_id = i.id`
        : sql`labels l on l.artifact_id = a.id and l.label <> ${HOME_LABEL}`;
    return sql`select l.label as value, count(*) as count from ${from} join ${labels} where ${rows}
      group by l.label order by count desc, l.label limit ${MOST}`;
  }
  return sql`select ${value(look.reader)[field] ?? sql`null`} as value, count(*) as count
    from ${field === "reviewed" ? sql`${aReviewedOne(look)} cross join ${from}` : from} where ${rows} group by 1
    having value is not null order by min(${rank(look.reader)[field] ?? sql`0`}) limit ${MOST}`;
}

/**
 * One row when there is a reviewed issue, else none, and then SQLite reads none of the others either: while nothing is
 * reviewed, it says nothing that they are not. With the "+" it looks at the few that are reviewed, and not at the project.
 */
const aReviewedOne = ({ project, reader }: WideLook): Sql =>
  sql`(select 1 from issues r where r.reviewed_at is not null and r.deleted_at is null
    and ${project === undefined ? projectVisibleTo(reader.actor, sql`+r.project`) : sql`+r.project = ${project}`} limit 1)`;

// --- Drawing ---

interface Choice {
  name: string;
  href: string;
  /** Nothing for "all": the numbers of the others need not add up to it, as a page can have several labels. */
  count?: number | string | undefined;
  current: boolean;
}

/**
 * "All", then each value; nothing where there are no values. Picking another one closes what is open beside, as that may
 * not be among them.
 */
function choicesOf({ of, field }: PickBlock, rows: PickRow[], { screen, look }: Scene): Choice[] {
  const name = `${of}.${field}`;
  const picked = [look.picked[of]?.[field] ?? []].flat();
  const to = (value: string | null) => addressWith(screen.url, { [name]: value, open: null, page: null });
  const counts = new Map<string | boolean, number | undefined>(
    rows.map((row) => [wordOf(field, row.value), row.count]),
  );
  // What is picked stays in sight, even when nothing has it any more.
  for (const word of picked) if (!counts.has(word)) counts.set(word, undefined);
  if (!counts.size) return [];
  return [
    { name: FRONT_WORDS[screen.lang].all, href: to(null), current: !picked.length },
    ...[...counts].map(([word, count]) => ({
      name: nameOfValue(screen.lang, field, word),
      href: to(String(word)),
      count,
      current: picked.includes(word),
    })),
  ];
}

/** Rows in a pane, one switch in the header. A line goes on to the side, so all values are in it. */
export const drawPick: Draw<PickBlock, PickRow[]> = (block, rows, scene) => {
  const t = FRONT_WORDS[scene.screen.lang];
  const choices = choicesOf(block, rows, scene);
  if (!choices.length) return html`<p class="empty">${t.nothing.values}</p>`;
  if (scene.region === "header")
    return html`<span class="seg" role="group" aria-label="${t.fields[block.field]}">${choices.map(
      (choice) => html`<a href="${choice.href}"${now(choice)}>${choice.name}</a>`,
    )}</span>`;
  const [first, others] = [choices.slice(0, 1 + FIRST), choices.slice(1 + FIRST)];
  if (!others.length) return drawRows(first);
  const open = others.some(({ current }) => current);
  return html`${drawRows(first)}<details class="others"${attributes({ open })}><summary class="more">${t.others(others.length)}${icon("down", 16)}</summary>${drawRows(others)}</details>`;
};

const drawRows = (choices: Choice[]): Html =>
  html`<div class="rows">${choices.map(
    (choice) =>
      html`<a class="row" href="${choice.href}"${now(choice)}><span class="t w">${choice.name}</span>${choice.count === undefined ? null : html`<span class="m">${choice.count}</span>`}</a>`,
  )}</div>`;

const now = ({ current }: Choice) => attributes({ "aria-current": current && "true" });

/** The same as a line of chips above the lists, for when the pane at the left is not there. */
export function drawChips(block: PickBlock, rows: PickRow[], scene: Scene): Html | null {
  const choices = choicesOf(block, rows, scene);
  if (!choices.length) return null;
  const label = FRONT_WORDS[scene.screen.lang].fields[block.field];
  return html`<div class="chips picks" role="group" aria-label="${label}">${choices.map(chip)}</div>`;
}

export const chip = (choice: Choice): Html =>
  html`<a class="chip" href="${choice.href}"${now(choice)}>${choice.name}${choice.count === undefined ? null : html`<span class="m">${choice.count}</span>`}</a>`;

/** A chip for what narrows a list, which leads to where it does not. `beside`: a block in the left pane shows it too, if that is there. */
export const chipOff = (lang: Lang, says: string, href: string, beside = false): Html =>
  html`<a class="chip${beside ? " picks" : ""}" aria-current="true" href="${href}" aria-label="${FRONT_WORDS[lang].takeOff(says)}">${says}${icon("close", 14)}</a>`;

/** The same for what is picked in a field. */
export function takeOff(of: FrontKind, field: string, { screen, look }: Scene, beside = false): Html {
  const says = nameOfRows(screen.lang, of, { [field]: look.picked[of]![field]! });
  return chipOff(
    screen.lang,
    says,
    addressWith(screen.url, { [`${of}.${field}`]: null, open: null, page: null }),
    beside,
  );
}
