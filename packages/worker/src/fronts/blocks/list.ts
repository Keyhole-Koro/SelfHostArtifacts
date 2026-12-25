import { FRONT_FIELDS, type FrontBlock, type FrontKind, type IssueState, PRIORITY_NAMES } from "@artifact/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { row as line, more, STATE_SIGNS, time, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { column, columns, KINDS, type Look, rowsOf } from "../kinds.ts";
import { type Draw, goneIn, listAddress, rowAddress, type Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { drawTree, type LeafRow, leavesQuery } from "./tree.ts";

export type ListBlock = Extract<FrontBlock, { show: "list" }>;

/** A row of a list. `id` is what opens it: the key of an issue, the id of a page. */
export interface ListRow {
  id: string;
  title: string;
  /** Of an issue. */
  state?: IssueState;
  waiting?: number;
  /** How many rows there are, of which the list shows the first. */
  total: number;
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

export const fieldsOf = ({ of, fields }: ListBlock): readonly string[] =>
  (fields ?? USUAL_FIELDS[of]).filter((field) => Object.hasOwn(FRONT_FIELDS[of], field));

/**
 * A block in a front has the first rows; of groups the first rows of each, so that a long one does not push the others
 * off the list. The full list of a kind goes through all of them in their order: `skip` is how many come before.
 */
export function listQuery(block: ListBlock, look: Look, skip?: number): Sql {
  const { of, where, group, sort } = block;
  if (block.as === "tree") return leavesQuery(look);

  const kind = KINDS[of];
  const field = sort?.replace(/^-/, "");
  const order = [
    ...(group && kind.rank[group] ? [kind.rank[group]] : []),
    ...(field && kind.rank[field] ? [sort === field ? kind.rank[field] : sql`${kind.rank[field]} desc`] : []),
    kind.usual,
  ];
  const wanted = [...new Set([...fieldsOf(block), ...(group ? [group] : []), "title"])];
  const shown = [
    column(of === "issues" ? KINDS.issues.value["key"]! : kind.id, "id"),
    ...(of === "issues" ? ["state", "waiting"].map((name) => column(kind.value[name]!, name)) : []),
    ...wanted
      .filter((name) => of === "pages" || !["state", "waiting"].includes(name))
      .map((name) => column(kind.value[name]!, name)),
  ];
  const by = group ? kind.value[group] : undefined;
  const from = sql`from ${kind.from} where ${rowsOf(of, look, where)}`;
  const limit = sql`limit ${block.limit ?? USUAL_LIMIT}`;
  const row = sql`${column(kind.id, "row")}, ${by ?? sql`null`} as "group"`;
  const chosen =
    by && skip === undefined
      ? sql`select "row", "group" from (select ${row}, ${kind.rank[group!] ?? sql`null`} as rank,
          row_number() over (partition by ${by} order by ${columns(order)}) as at ${from}) order by at, rank, "group" ${limit}`
      : sql`select ${row} ${from} order by ${columns(order)} ${limit} offset ${skip ?? 0}`;
  // First which rows, then what they show, so that nothing is looked up for a row that is left out. Counting apart from
  // that, instead of over a window, reads a fifth of the rows.
  return sql`select ${columns(shown)}, (select count(*) ${from}) as total, ${by ? sql`many.n` : sql`null`} as in_group
    from (${chosen}) one cross join ${kind.from}
    ${by ? sql`left join (select ${by} as "group", count(*) as n ${from} group by 1) many on many."group" is one."group"` : sql``}
    where ${kind.id} = one."row" order by ${columns(order)}`;
}

// --- Drawing ---

export const drawList: Draw<ListBlock, ListRow[] | LeafRow[]> = (block, rows, scene) => {
  if (block.as === "tree") return drawTree(rows as LeafRow[], scene);
  const t = FRONT_WORDS[scene.screen.lang];
  const gone = goneIn(scene, block.where).map((name) => html`<p class="empty">${t.goneMilestone(name)}</p>`);
  if (!rows.length) return gone.length ? gone : html`<p class="empty">${t.nothing[block.of]}</p>`;
  const those = rows as ListRow[];
  const all = those[0]!.total;
  return html`${gone}${drawGroups(block, those, scene)}${
    those.length < all && !block.group ? more(listAddress(scene.look, block.of, block.where), t.allOf(all)) : null
  }`;
};

export function drawGroups(block: ListBlock, rows: ListRow[], scene: Scene): Html[] {
  const draw = block.as === "table" ? drawTable : drawRows;
  return groupsOf(block, rows).map((group) => {
    const heading = group.name === undefined ? null : drawHeading(block, group, scene);
    return html`${heading}${draw(block, group.rows, scene)}`;
  });
}

interface Group {
  /** Undefined: the list has no groups. Null: these have nothing in the field. */
  name?: string | number | null;
  rows: ListRow[];
}

function groupsOf({ group: field }: ListBlock, rows: ListRow[]): Group[] {
  if (!field) return [{ rows }];
  const groups: Group[] = [];
  for (const row of rows) {
    const name = row[field] ?? null;
    if (groups.at(-1)?.name !== name || !groups.length) groups.push({ name, rows: [] });
    groups.at(-1)!.rows.push(row);
  }
  return groups;
}

/** What a group has in common, and how many there are; when not all of them are shown, it leads to them. */
function drawHeading({ of, group, where }: ListBlock, { name, rows }: Group, scene: Scene): Html {
  const [field, count] = [group!, rows[0]!.in_group ?? rows.length];
  const says = valueName(field, name ?? null, scene.screen);
  if (count === rows.length || name === null || name === undefined)
    return html`<h3 class="h">${says}<span class="n">${count}</span></h3>`;
  const value = field === "waiting" ? !!name : field === "priority" ? PRIORITY_NAMES[Number(name)]! : String(name);
  const all = listAddress(scene.look, of, { ...where, [field]: value });
  return html`<h3 class="h"><a href="${all}">${says}<span class="n">${count}</span>${icon("next", 16)}</a></h3>`;
}

const TIMES = ["updated", "opened", "created"];
/** These say what people have written, which may be long. All others stay on one line. */
const WORDS = ["milestone", "label", "by", "blocked", "pulls"];
/** One time stands at the end of the line, where all of them make a column. In the left pane it would take a third of it. */
const timeAtEnd = (fields: readonly string[], { region }: Scene) =>
  region === "left" ? undefined : fields.findLast((field) => TIMES.includes(field));

function drawRows(block: ListBlock, rows: ListRow[], scene: Scene): Html {
  const fields = fieldsOf(block).filter((field) => field !== "title");
  const last = timeAtEnd(fields, scene);
  const under = fields.filter((field) => field !== last);
  return html`<div class="rows">${rows.map((row) =>
    line({
      href: rowAddress(scene, block.of, row.id),
      title: row.title,
      sign: row.state ? STATE_SIGNS[row.state] : html`<span class="ic">${icon("page", 18)}</span>`,
      under: under.map((field) => (field === "priority" ? drawUrgency(row, scene) : drawValue(field, row, scene))),
      end: last && drawValue(last, row, scene),
      current: isChosen(block, row, scene),
      data: opens(block),
    }),
  )}</div>`;
}

/** Where there is no room for columns, the style makes such rows of it as above. */
function drawTable(block: ListBlock, rows: ListRow[], scene: Scene): Html {
  const t = FRONT_WORDS[scene.screen.lang];
  const fields = fieldsOf(block).filter((field) => field !== "title");
  const last = timeAtEnd(fields, scene);
  const kind = (field: string) =>
    [
      !WORDS.includes(field) && "short",
      (TIMES.includes(field) || field === "version" || field === "comments") && "r",
      field === last && "at",
    ]
      .filter(Boolean)
      .join(" ");
  return html`<div class="tablebox"><table><thead><tr><th>${t.fields["title"]}</th>${fields.map(
    (field) => html`<th class="${kind(field)}">${t.fields[field]}</th>`,
  )}</tr></thead><tbody>${rows.map(
    (row) =>
      html`<tr data-row aria-selected="${String(isChosen(block, row, scene))}"><td><div class="cell">${row.state ? STATE_SIGNS[row.state] : null}<a href="${rowAddress(scene, block.of, row.id)}"${opens(block)["data-open"] ? html` data-open` : null}>${title(row.title)}</a></div></td>${fields.map(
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
      return html`<span class="yours">${t.yourTurn}</span>`;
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
    case "pulls":
      return (JSON.parse(String(value)) as { url: string }[]).map(({ url }) => pullName(url)).join(", ") || null;
    case "version":
      return t.version(Number(value));
    case "comments":
      return t.comments(Number(value));
    default:
      return valueName(field, value, screen);
  }
}

/** In a row nothing says what "high" is about, and only what is above the ordinary is worth a word. */
const drawUrgency = (row: ListRow, { screen }: Scene): Piece =>
  FRONT_WORDS[screen.lang].urgent[PRIORITY_NAMES[Number(row["priority"])] ?? "none"];

/** "#12", or the whole address if it is no pull request of GitHub. */
const pullName = (url: string): string => /\/pull\/(\d+)/.exec(url)?.[1]?.replace(/^/, "#") ?? url;

/** What a value is called in the reader's language: our own words are, those of people stay as they are. */
export function valueName(field: string, value: string | number | null, { lang }: Pick<Screen, "lang">): string {
  const t = FRONT_WORDS[lang];
  const k = KIND_WORDS[lang];
  if (field === "state") return k.states[value as IssueState] ?? String(value);
  if (field === "priority") return k.priorities[PRIORITY_NAMES[Number(value)] ?? "none"];
  if (field === "waiting") return value ? t.yourTurn : t.notWaiting;
  if (field === "milestone" && value === null) return t.noMilestone;
  return String(value ?? "");
}
