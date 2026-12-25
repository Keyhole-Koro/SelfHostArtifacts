import { type IssueState, PRIORITY_NAMES } from "@artifact/shared";
import { projectChangeableBy, projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { firstLine, renderMarkdown } from "../render/markdown.ts";
import { projectAddress } from "../ui/frame.ts";
import { attributes, type Html, html, type Piece, raw } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages } from "../ui/lang.ts";
import { hueOf, type KnownProject } from "../ui/looks.ts";
import { title as called, form, row, STATE_SIGNS, time } from "../ui/parts.ts";
import { addressAfter, addressWith, type Screen } from "../ui/screen.ts";
import { KIND_WORDS } from "../ui/words.ts";
import { type AskedIssue, answers, QUESTIONS } from "./asked.ts";

// An issue as it opens beside a list: enough to know it and to answer it. All about it is on its own page.

/** One row, or none: there is no such issue. Columns that hold several things have them as JSON. */
export interface PaneRow extends AskedIssue {
  project: string;
  body: string;
  state: IssueState;
  priority: number;
  milestone: string | null;
  labels: string;
  branch: string | null;
  opened: string;
  updated: string;
  by: string;
  /** Pull requests, pages that the reader sees, and other addresses: `{ kind, url, title, state, page }`. */
  refs: string;
  /** The issue that it is a part of, and those that are parts of it: `{ key, title, state }`. */
  above: string;
  parts: string;
  /** The last ones, the newest first: `{ by, at, body }`. */
  talk: string;
  talks: number;
  /** The reader may change it. */
  changeable: number;
}

const LAST_COMMENTS = 3;
/** What was said about the issue `i`. The questions that are open stand above it, with their answers. */
const SAID = sql`issue_comments where issue_id = i.id and not (asks = 1 and settled_at is null)`;

/** An issue of this project, or of any that they see. */
export function paneQuery({ actor }: Reader, project: string | undefined, key: string): Sql {
  const [, tracker = "", number = ""] = /^([A-Za-z][A-Za-z0-9]*)-(\d{1,7})$/.exec(key) ?? [];
  // With the "+" SQLite finds the parts by their index on parent, and not by reading the whole project.
  const other = (which: Sql) => sql`(select json_group_array(json_object('key', key, 'title', title, 'state', state))
    from (select t.key || '-' || o.number as key, o.title, o.state from issues o where ${which} and +o.project = i.project and o.deleted_at is null
      order by o.number))`;
  return sql`select t.key || '-' || i.number as key, i.project, i.title, i.body, i.state, i.priority, i.branch, i.created_at as opened,
      i.updated_at as updated, i.author_name as by, i.decision_at as since, ${QUESTIONS} as questions,
      (select name from issue_milestones where id = i.milestone) as milestone,
      (select json_group_array(label) from (select label from issue_labels where issue_id = i.id order by label)) as labels,
      (select json_group_array(json_object('kind', kind, 'url', url, 'title', title, 'state', state, 'page', page))
        from (select r.kind, r.url, coalesce(a.title, r.title) as title, r.state, a.id as page from issue_refs r
          left join artifacts a on a.id = r.page_id and a.deleted_at is null and ${visibleTo(actor)}
          where r.issue_id = i.id and r.unlinked = 0 and r.kind <> 'commit' and (r.page_id is null or a.id is not null)
          order by r.created_at, r.url)) as refs,
      ${other(sql`o.id = i.parent`)} as above,
      ${other(sql`o.parent = i.id`)} as parts,
      ${projectChangeableBy(actor, sql`i.project`)} as changeable, (select count(*) from ${SAID}) as talks,
      (select json_group_array(json_object('by', author_name, 'at', created_at, 'body', substr(body, 1, 600)))
        from (select author_name, created_at, body from ${SAID} order by created_at desc, n desc limit ${LAST_COMMENTS})) as talk
    from issue_trackers t join issues i on i.project = t.project and i.number = ${Number(number)}
    where ${project === undefined ? projectVisibleTo(actor, sql`t.project`) : sql`t.project = ${project}`}
      and t.key = ${tracker.toUpperCase()} and i.deleted_at is null`;
}

const WORDS = inLanguages({
  en: {
    close: "Close",
    whole: "Open the issue",
    project: "Project",
    state: "State",
    milestone: "Milestone",
    priority: "Priority",
    labels: "Labels",
    branch: "Branch",
    opened: "Opened",
    pulls: "Pull requests",
    pages: "Pages",
    links: "Links",
    parts: "Parts",
    partOf: "Part of",
    talk: "Comments",
    gone: "This issue is not here any more.",
    unread: "This issue could not be loaded.",
    pull: { draft: "Draft", open: "Open", merged: "Merged", closed: "Closed" } as Record<string, string>,
  },
  ja: {
    close: "閉じる",
    whole: "課題を開く",
    project: "プロジェクト",
    state: "状態",
    milestone: "マイルストーン",
    priority: "優先度",
    labels: "ラベル",
    branch: "ブランチ",
    opened: "作成",
    pulls: "PR",
    pages: "ページ",
    links: "リンク",
    parts: "内訳",
    partOf: "上位の課題",
    talk: "コメント",
    gone: "この課題は、もうここにありません。",
    unread: "この課題を読み込めませんでした。",
    pull: { draft: "下書き", open: "未マージ", merged: "マージ済み", closed: "取り下げ" } as Record<string, string>,
  },
});

interface Ref {
  kind: "pull" | "page" | "link";
  url: string;
  title: string | null;
  state: string | null;
  page: string | null;
}
interface Other {
  key: string;
  title: string;
  state: IssueState;
}

interface PaneWays {
  mayAnswer: boolean;
  /** It opens beside issues of all these projects, and says of which one it is. */
  projects?: readonly KnownProject[] | undefined;
}

/** `rows` are the answer to paneQuery; undefined: the database gave none. */
export function drawPane(rows: PaneRow[] | undefined, screen: Screen, { mayAnswer, projects }: PaneWays): Html {
  const [issue] = rows ?? [];
  const t = WORDS[screen.lang];
  const k = KIND_WORDS[screen.lang];
  const close = html`<a class="tool" href="${addressWith(screen.url, { open: null })}" data-close aria-label="${t.close}">${icon("close", 20)}</a>`;
  if (!issue)
    return html`<section class="block detail"><div class="over"><span class="k"></span>${close}</div><p class="empty">${rows ? t.gone : t.unread}</p></section>`;

  const refs = JSON.parse(issue.refs) as Ref[];
  const labels = JSON.parse(issue.labels) as string[];
  const talk = JSON.parse(issue.talk) as { by: string; at: string; body: string }[];
  const texts = { origin: screen.url.origin };
  const project = projects && (projects.find(({ name }) => name === issue.project) ?? { name: issue.project });

  return html`<section class="block detail" data-key="${issue.key}"${attributes({ style: project && `--h:${hueOf(project)}` })}><div class="over">${stands(issue)}<span class="k">${issue.key}</span>${close}</div>
<h2>${called(issue.title)}</h2>${
    issue.since && mayAnswer ? html`<div class="now">${answers(issue, screen, { mayAnswer })}</div>` : null
  }${pulls(refs.filter(({ kind }) => kind === "pull"))}${
    issue.body.trim() ? html`<div class="md say">${raw(renderMarkdown(issue.body, texts))}</div>` : null
  }${props([
    [t.project, project && html`<a href="${projectAddress(project.name)}">${project.name}</a>`],
    [t.milestone, issue.milestone],
    [t.priority, issue.priority ? k.priorities[PRIORITY_NAMES[issue.priority]!] : null],
    [t.labels, labels.join(", ")],
    [t.branch, issue.branch && html`<code>${issue.branch}</code>`],
    [t.opened, html`${time(issue.opened, screen.clock)} ${issue.by}`],
  ])}${others(t.partOf, issue.above)}${others(t.parts, issue.parts)}${part(
    t.pages,
    refs
      .filter(({ page }) => page)
      .map(({ page, title }) =>
        row({
          href: `/a/${page}`,
          title: title ?? "",
          sign: html`<span class="ic">${icon("page", 18)}</span>`,
        }),
      ),
  )}${part(
    t.links,
    refs
      .filter(({ kind }) => kind === "link")
      // A title is only what somebody wrote, so where the link leads stands under it.
      .map(({ url, title }) =>
        title ? out(url, title, [URL.parse(url)?.host ?? url]) : out(url, url.replace(/^https?:\/\//, "")),
      ),
  )}${part(
    issue.talks > talk.length ? html`${t.talk}<span class="n">${issue.talks}</span>` : t.talk,
    talk.map(
      ({ by, at, body }) =>
        html`<p class="said"><small>${by}<span>${time(at, screen.clock)}</span></small>${firstLine(body)}</p>`,
    ),
  )}<a class="more" href="/issues/${issue.key}">${t.whole}${icon("next", 16)}</a></section>`;

  /** Its state, and for whoever may change it all others to choose from. */
  function stands({ key, state: now, changeable }: PaneRow): Html {
    const says = html`${STATE_SIGNS[now]}<span>${k.states[now]}</span>`;
    if (!changeable || screen.viewer.sessionKind !== "full") return says;
    const back = addressAfter(screen, "moved", `${key}.${now}`);
    const states = Object.entries(STATE_SIGNS).map(([state, sign]) => {
      const isNow = state === now;
      return html`<button class="row" name="state" value="${state}"${attributes({
        type: isNow && "button", // which changes nothing
        "aria-current": isNow && "true",
      })}>${sign}<span class="t">${k.states[state as IssueState]}</span></button>`;
    });
    return html`<details class="menu stands" data-menu><summary aria-label="${t.state}: ${k.states[now]}">${says}${icon("down", 16)}</summary><div class="pop">${form(screen, `/issues/${key}`, { back }, states)}</div></details>`;
  }
  function pulls(all: Ref[]): Piece {
    return part(
      t.pulls,
      all.map(({ url, title, state }) => {
        const number = /\/pull\/(\d+)/.exec(url)?.[1];
        return out(url, title ?? url, [number && `#${number}`, state && (t.pull[state] ?? state)]);
      }),
    );
  }
  function others(heading: string, json: string): Piece {
    return part(
      heading,
      (JSON.parse(json) as Other[]).map(({ key, title, state }) =>
        row({
          href: addressWith(screen.url, { open: key }),
          title,
          sign: STATE_SIGNS[state],
          under: [key],
          data: { "data-open": true },
        }),
      ),
    );
  }
}

const part = (heading: Piece, rows: Html[]): Piece =>
  rows.length > 0 && html`<div class="part"><h3>${heading}</h3><div class="rows">${rows}</div></div>`;

const props = (all: [label: string, value: Piece][]): Html =>
  html`<dl class="props">${all.map(([label, value]) => (value ? html`<div><dt>${label}</dt><dd>${value}</dd></div>` : null))}</dl>`;

const out = (url: string, title: string, under: readonly Piece[] = []): Html =>
  html`<a class="row" href="${url}" target="_blank" rel="noopener noreferrer"><span class="ic">${icon("out", 18)}</span><span class="t">${called(title)}${
    under.some(Boolean) ? html`<small>${under.map((one) => (one ? html`<span>${one}</span>` : null))}</small>` : null
  }</span></a>`;
