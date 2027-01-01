import {
  FRONT_FIELDS,
  type FrontBlock,
  type FrontField,
  type FrontKind,
  type IssueState,
  type Where,
} from "@codesk/shared";
import { type Sql, sql } from "../../core/sql.ts";
import type { Reader } from "../../core/work.ts";
import { urgency } from "../../issues/pieces.ts";
import { workIn } from "../../issues/work.ts";
import { markPlace } from "../../issues/work-marks.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { type Row as Line, row as line, more, stateSign, time, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { monthName } from "../../ui/when.ts";
import { column, columns, countOf, KINDS, type Look, rowsOf, type WideLook, wordOf } from "../kinds.ts";
import { nameOfRows, nameOfValue } from "../row-names.ts";
import { type Draw, goneIn, hueIn, listAddress, rowAddress, type Scene, signOf } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { drawTree, type LeafRow, routeQuery } from "./tree.ts";

export type ListBlock = Extract<FrontBlock, { show: "list" }>;

/** A row of a list. `id` is what opens it: the key of an issue, the id of a page. */
export interface ListRow {
  id: string;
  title: string;
  /** Of an issue: its state, and the conversations that work on it, as workIn() reads them (issues/work.ts). */
  state?: IssueState;
  work?: string;
  /** How many rows there are, of which the list shows the first. */
  total: number;
  /** How many stand before the first of these. */
  skipped?: number;
  /** How many of them are in the group of this one. */
  in_group: number | null;
  /** The other fields that the list shows, as KINDS has them. */
  [field: string]: string | number | null | undefined;
}

const USUAL_FIELDS: Record<FrontKind, readonly string[]> = {
  issues: ["title", "key", "updated"],
  pages: ["title", "updated"],
};
const USUAL_LIMIT = 20;
/** A list by months begins so many before the page that is read, when that is too old for the first rows. */
const BEFORE = 4;

export const fieldsOf = ({ of, fields }: ListBlock): readonly string[] =>
  (fields ?? USUAL_FIELDS[of]).filter((field) => Object.hasOwn(FRONT_FIELDS[of], field));

const isTime = (of: FrontKind, field: string): boolean =>
  !!(FRONT_FIELDS[of] as Record<string, FrontField>)[field]?.time;

/**
 * The first rows, and how many there are; of groups the first rows of each, so that a long one does not push the others off
 * the list. Only of months it is the latest that count.
 */
export function listQuery(block: ListBlock, look: Look): Sql<ListRow | LeafRow> {
  const { of, where, group } = block;
  if (block.as === "tree") return routeQuery(look, where);
  const { from, id, row, rank, value } = KINDS[of];
  const those = sql`from ${from} where ${rowsOf(of, look, where)}`;
  const most = block.limit ?? USUAL_LIMIT;
  const limit = sql`limit ${most}`;
  if (!group || isTime(of, group)) {
    const first = sql`select ${column(row, "row")} ${those} order by ${orderOf(block, look.reader)} ${limit}`;
    const counts = sql`${countOf(of, look, where)} as total, null as in_group`;
    if (!group || !look.page) return shownOf(block, look, first, counts);
    const places = sql`select ${column(id, "id")}, row_number() over (order by ${orderOf(block, look.reader)}) as at ${those}`;
    const skipped = sql`(select n from before)`;
    return sql`with before as materialized (select coalesce(max(at) - ${BEFORE + 1}, 0) as n from (${places})
        where id = ${look.page} and at > ${most})
      ${shownOf(block, look, sql`${first} offset ${skipped}`, counts, sql`${skipped} as skipped`)}`;
  }
  const by = value(look.reader)[group]!;
  const chosen = sql`select "row", "group" from (select ${column(row, "row")}, ${column(by, "group")}, ${rank(look.reader)[group] ?? sql`null`} as rank,
    row_number() over (partition by ${by} order by ${orderOf(block, look.reader)}) as at ${those}) order by at, rank, "group" ${limit}`;
  return sql`with many as materialized (select ${column(by, "group")}, count(*) as n ${those} group by 1)
    ${shownOf(block, look, chosen, sql`(select sum(n) from many) as total, (select n from many where "group" is one."group") as in_group`)}`;
}

/** Some of all rows in their order, for the full list of a kind, which knows already how many there are. */
export const partQuery = (block: ListBlock, look: WideLook, skip: number): Sql<ListRow> =>
  shownOf(
    block,
    look,
    sql`select ${column(KINDS[block.of].row, "row")} from ${KINDS[block.of].from} where ${rowsOf(block.of, look, block.where)}
      order by ${orderOf(block, look.reader)} limit ${block.limit ?? USUAL_LIMIT} offset ${skip}`,
  );

/** What the list shows of the rows that are `chosen`. So nothing is looked up for a row that is left out. */
export function shownOf<Row extends ListRow = ListRow>(
  block: ListBlock,
  { reader, project }: WideLook,
  chosen: Sql,
  ...more: Sql[]
): Sql<Row> {
  const { id, row, from, value } = KINDS[block.of];
  const values = value(reader);
  const wanted = new Set([...fieldsOf(block), "title"]);
  if (block.of === "issues") for (const always of ["state", "work"]) wanted.add(always);
  if (project === undefined) wanted.add("project");
  if (block.group) wanted.add(block.group);
  const shown = [column(id, "id"), ...[...wanted].map((name) => column(values[name]!, name)), ...more];
  return sql`select ${columns(shown)} from (${chosen}) one cross join ${from} where ${row} = one."row" order by ${orderOf(block, reader)}`;
}

function orderOf({ of, group, sort: asked }: ListBlock, reader: Reader): Sql {
  const { usual } = KINDS[of];
  const rank = KINDS[of].rank(reader);
  const byMonth = !!group && isTime(of, group);
  const sort = asked ?? (byMonth ? `-${group}` : undefined);
  const field = sort?.replace(/^-/, "");
  return columns([
    ...(group && !byMonth && rank[group] ? [rank[group]] : []),
    ...(field && rank[field] ? [sort === field ? rank[field] : sql`${rank[field]} desc`] : []),
    usual,
  ]);
}

// --- Drawing ---

export const drawList: Draw<ListBlock, ListRow[] | LeafRow[]> = (block, rows, scene) => {
  if (block.as === "tree") return drawTree(block.where, rows as LeafRow[], scene);
  const t = FRONT_WORDS[scene.screen.lang];
  const gone = goneIn(scene, block.where).map((name) => html`<p class="empty">${t.goneMilestone(name)}</p>`);
  if (!rows.length) return gone.length ? gone : html`<p class="empty">${t.nothing[block.of]}</p>`;
  const those = rows as ListRow[];
  const { total, skipped = 0 } = those[0]!;
  const all = more(listAddress(scene.look, block.of, block.where), t.allOf(total));
  return html`${gone}${skipped > 0 && all}${drawGroups(block, those, scene)}${skipped + those.length < total && all}`;
};

export function drawGroups(block: ListBlock, rows: ListRow[], scene: Scene): Html[] {
  const draw = block.as === "table" ? drawTable : drawRows;
  return groupsOf(block, rows, scene.screen).map((group) => {
    const heading = group.name === undefined ? null : drawHeading(block, group, scene);
    return html`${heading}${draw(block, group.rows, scene)}`;
  });
}

interface Group {
  /** Undefined: the list has no groups. Null: these have nothing in the field. Of a time, the name of the month. */
  name?: string | number | null;
  rows: ListRow[];
}

function groupsOf({ of, group: field }: ListBlock, rows: ListRow[], { clock }: Screen): Group[] {
  if (!field) return [{ rows }];
  const groups: Group[] = [];
  for (const row of rows) {
    const name = isTime(of, field) ? monthName(String(row[field]), clock) : (row[field] ?? null);
    if (groups.at(-1)?.name !== name || !groups.length) groups.push({ name, rows: [] });
    groups.at(-1)!.rows.push(row);
  }
  return groups;
}

/** What a group has in common, and how many there are; when not all of them are shown, it leads to them. */
function drawHeading({ of, group, where }: ListBlock, { name, rows }: Group, scene: Scene): Html {
  const { lang } = scene.screen;
  // The browser asks for it once more, if its months begin at another time (frame.browser.ts).
  if (isTime(of, group!)) return html`<h3 class="h" data-days>${name}</h3>`;
  const count = rows[0]!.in_group ?? rows.length;
  const those: Where | null = name === null || name === undefined ? null : { [group!]: wordOf(group!, name) };
  const says = html`${those ? nameOfRows(lang, of, those) : FRONT_WORDS[lang].noMilestone}<span class="n">${count}</span>`;
  if (count === rows.length || !those) return html`<h3 class="h">${says}</h3>`;
  const all = listAddress(scene.look, of, { ...where, ...those });
  return html`<h3 class="h"><a href="${all}">${says}${icon("next", 16)}</a></h3>`;
}

/** These say what people have written, which may be long. All others stay on one line. */
const WORDS = ["milestone", "label", "by", "blocked", "pulls"];
/** One time stands at the end of the line, where all of them make a column. In the left pane it would take a third of it. */
const timeAtEnd = (of: FrontKind, fields: readonly string[], { region }: Scene) =>
  region === "left" ? undefined : fields.findLast((field) => isTime(of, field));

const drawRows = (block: ListBlock, rows: ListRow[], scene: Scene): Html =>
  html`<div class="rows">${rows.map((row) => line(lineOf(block, row, scene)))}</div>`;

/** What a line says of one of the rows. */
export function lineOf(block: ListBlock, row: ListRow, scene: Scene): Line {
  const fields = fieldsOf(block).filter((field) => field !== "title");
  const last = timeAtEnd(block.of, fields, scene);
  const under = fields.filter((field) => field !== last);
  return {
    href: rowAddress(scene, block.of, row.id),
    title: row.title,
    // Of which project it is counts more there than its state, which the heading above it says.
    sign:
      signOf(scene, row["project"] as string | null) ??
      (row.state ? stateSign(row.state, scene.screen.lang) : html`<span class="ic">${icon("page", 18)}</span>`),
    under: [
      scene.projects && row["project"],
      ...under.map((field) => (field === "priority" ? drawUrgency(row, scene) : drawValue(field, row, scene))),
    ],
    mark: drawMark(row, scene),
    end: last && drawValue(last, row, scene),
    current: isChosen(block, row, scene),
    data: opens(block),
  };
}

/** Where there is no room for columns, the style makes such rows of it as above. */
function drawTable(block: ListBlock, rows: ListRow[], scene: Scene): Html {
  const t = FRONT_WORDS[scene.screen.lang];
  const fields = fieldsOf(block).filter((field) => field !== "title");
  const last = timeAtEnd(block.of, fields, scene);
  const kind = (field: string) =>
    [
      !WORDS.includes(field) && "short",
      (isTime(block.of, field) || field === "version" || field === "comments") && "r",
      field === last && "at",
    ]
      .filter(Boolean)
      .join(" ");
  return html`<div class="tablebox"><table><thead><tr><th>${t.fields["title"]}</th>${fields.map(
    (field) => html`<th class="${kind(field)}">${t.fields[field]}</th>`,
  )}</tr></thead><tbody>${rows.map(
    (row) =>
      html`<tr data-row aria-selected="${String(isChosen(block, row, scene))}"><td><div class="cell">${row.state ? stateSign(row.state, scene.screen.lang) : null}<a href="${rowAddress(scene, block.of, row.id)}"${opens(block)["data-open"] ? html` data-open` : null}>${title(row.title)}</a>${drawMark(row, scene)}</div></td>${fields.map(
        (field) => html`<td class="${kind(field)}">${drawValue(field, row, scene)}</td>`,
      )}</tr>`,
  )}</tbody></table></div>`;
}

const isChosen = ({ of }: ListBlock, { id }: ListRow, { open, page }: Scene): boolean =>
  id === (of === "pages" ? page : open);

/** An issue opens beside the list, so that the script keeps the list where it is. */
const opens = ({ of }: ListBlock): { "data-open"?: true } => (of === "issues" ? { "data-open": true } : {});

/** The value of a field as a row shows it; nothing where there is none. */
function drawValue(field: string, row: ListRow, { screen }: Scene): Piece {
  if (field === "key") return row.id;
  const value = row[field] ?? null;
  if (value === null || value === "" || value === 0) return null;
  const t = FRONT_WORDS[screen.lang];
  switch (field) {
    case "opened":
    case "created":
    case "updated":
      return time(String(value), screen.clock);
    case "waiting":
      return html`<span class="yours">${t.waiting}</span>`;
    case "blocked": {
      const keys = (JSON.parse(String(value)) as string[]).join(", ");
      return keys && t.after(keys);
    }
    case "label":
      return (JSON.parse(String(value)) as string[]).join(", ") || null;
    case "boxes": {
      const [done, all] = JSON.parse(String(value)) as [number, number];
      return html`<span class="boxes">${icon("check", 14)}${t.doneOf(done, all)}</span>`;
    }
    case "pulls": {
      const pulls = (JSON.parse(String(value)) as { url: string }[]).map(({ url }) => pullName(url));
      const more = pulls.length - PULLS;
      return pulls.length ? `${pulls.slice(0, PULLS).join(", ")}${more > 0 ? ` +${more}` : ""}` : null;
    }
    case "version":
      return t.version(Number(value));
    case "comments":
      return t.comments(Number(value));
    default:
      return nameOfValue(screen.lang, field, wordOf(field, value));
  }
}

/**
 * Where an issue is worked on just now: every row of an open issue has the place for it. Among the rows of other
 * projects it has the colour of its own, which only the tile before the row has there.
 */
const drawMark = ({ id, state, work, project }: ListRow, scene: Scene): Piece =>
  state && markPlace(id, state, workIn(work), scene.screen, hueIn(scene, project as string | null | undefined));

/** A row has room for so many pull requests of an issue. The issue itself shows them all. */
const PULLS = 3;

/** Only what is above the ordinary is worth a word in a row. */
const drawUrgency = ({ state, priority }: ListRow, { screen }: Scene): Piece =>
  state && urgency({ state, priority: Number(priority) }, screen.lang);

/** "#12", or the whole address if it is no pull request of GitHub. */
const pullName = (url: string): string => /\/pull\/(\d+)/.exec(url)?.[1]?.replace(/^/, "#") ?? url;
