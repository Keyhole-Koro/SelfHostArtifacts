import { type IssueState, isClosed } from "@codesk/shared";
import { projectChangeableBy, projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { renderMarkdown } from "../render/markdown.ts";
import { isPlanned } from "../sprints/store.ts";
import { comment } from "../ui/comment.ts";
import { projectAddress } from "../ui/frame.ts";
import { attributes, type Html, html, type Piece, raw } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { hueOf, type KnownProject } from "../ui/looks.ts";
import { title as called, form, row, stateSign, time } from "../ui/parts.ts";
import { part, props, toPage } from "../ui/pieces.ts";
import { addressAfter, addressWith, type Screen } from "../ui/screen.ts";
import { type AskedIssue, answers, folded, type Question, questionsOf } from "./asked.ts";
import { toDiff } from "./diff-part.ts";
import type { PullRef } from "./diffs.ts";
import type { AgentOf } from "./history.ts";
import { blockersOfRow } from "./links.ts";
import { headOf, linkRow, pullRow, type Said, stands, whoWrote } from "./pieces.ts";
import { isAskedHere, receivePart, receives } from "./receive-part.ts";
import { reviewPart } from "./review-part.ts";
import { takersIn, takersOfRow } from "./reviewed.ts";
import { OPEN_QUESTION } from "./rows.ts";
import { ISSUE_WORDS } from "./screens/issue-words.ts";
import { decksIn, decksOfRow, workIn, workOfRow } from "./work.ts";
import { workPart, workPlace } from "./work-marks.ts";

// An issue as it opens beside a list: enough to know it, to answer it and to look at what was made. All about it is on
// its own screen.

/** One row, or none: there is no such issue. Columns that hold several things have them as JSON. */
export interface PaneRow extends AskedIssue, AgentOf {
  state: IssueState;
  priority: number;
  milestone: string | null;
  labels: string;
  author_name: string;
  author_user: string | null;
  created_at: string;
  /** Pull requests, pages that the reader sees, and other addresses: `Ref`. */
  refs: string;
  /** The issue that it is a part of, and those that are parts of it: `{ key, title, state }`. */
  above: string;
  parts: string;
  /** The last comments, the newest first (Said), and how many there are. */
  talk: string;
  talks: number;
  /** The reader may change it. */
  changeable: number;
  /** For its review (review-part.ts): the keys of the issues that have to be done first, and who takes it up then. */
  version: number;
  reviewed_at: string | null;
  planned: number;
  blockers: string;
  takers: string | null;
  /** Who receives what was made, and since when they have (receiving.ts). */
  receiver: string | null;
  receiver_name: string | null;
  accepted_at: string | null;
  /** The conversations that work on it, and for the owner the computers in whose Deck one can begin (work.ts). */
  work: string;
  decks: string | null;
}

const LAST_COMMENTS = 3;
/** What was said about the issue `i`. While it waits, its open questions stand above that, with their answers. */
const SAID = sql`c.issue_id = i.id and not (i.decision_at is not null and ${OPEN_QUESTION})`;

/** An issue of this project, or of any that they see. */
export function paneQuery({ actor }: Reader, project: string | undefined, key: string): Sql<PaneRow> {
  const [, tracker = "", number = ""] = /^([A-Za-z][A-Za-z0-9]*)-(\d{1,7})$/.exec(key) ?? [];
  // With the "+" SQLite finds the parts by their index on parent, and not by reading the whole project.
  const other = (which: Sql) => sql`(select json_group_array(json_object('key', key, 'title', title, 'state', state))
    from (select t.key || '-' || o.number as key, o.title, o.state from issues o where ${which} and +o.project = i.project and o.deleted_at is null
      order by o.number))`;
  return sql`select t.key || '-' || i.number as key, i.project, i.title, i.body, i.state, i.priority, i.created_at, i.author_name,
      i.author_user, u.name as agent_of, u.id as agent_of_id, i.decision_at as since, ${questionsOf()} as questions,
      (select name from issue_milestones where id = i.milestone) as milestone,
      (select json_group_array(label) from (select label from issue_labels where issue_id = i.id order by label)) as labels,
      (select json_group_array(json_object('kind', kind, 'url', url, 'title', title, 'state', state, 'page', page,
          'head', head, 'files', files, 'additions', additions, 'deletions', deletions))
        from (select r.kind, r.url, coalesce(a.title, r.title) as title, r.state, a.id as page, r.head, r.files, r.additions,
            r.deletions from issue_refs r
          left join artifacts a on a.id = r.page_id and a.deleted_at is null and ${visibleTo(actor)}
          where r.issue_id = i.id and r.unlinked = 0 and r.kind <> 'commit' and (r.page_id is null or a.id is not null)
          order by r.created_at, r.url)) as refs,
      ${other(sql`o.id = i.parent`)} as above,
      ${other(sql`o.parent = i.id`)} as parts,
      ${workOfRow({ actor })} as work, ${decksOfRow({ actor })} as decks,
      i.receiver, (select name from users where id = i.receiver) as receiver_name, i.accepted_at,
      i.version, i.reviewed_at, ${isPlanned} as planned, ${takersOfRow({ actor })} as takers,
      ${blockersOfRow({ actor })} as blockers,
      ${projectChangeableBy(actor, sql`i.project`)} as changeable, (select count(*) from issue_comments c where ${SAID}) as talks,
      (select json_group_array(json_object('id', id, 'author_name', author_name, 'author_user', author_user, 'agent_of', agent_of,
          'agent_of_id', agent_of_id, 'created_at', created_at, 'body', body, 'asks', asks, 'answers', answers, 'reports', reports))
        from (select c.*, u.name as agent_of, u.id as agent_of_id from issue_comments c left join devices d on d.id = c.author_device
          left join users u on u.id = d.user_id where ${SAID} order by c.created_at desc, c.n desc limit ${LAST_COMMENTS})) as talk
    from issue_trackers t join issues i on i.project = t.project and i.number = ${Number(number)}
      left join devices d on d.id = i.author_device left join users u on u.id = d.user_id
    where ${project === undefined ? projectVisibleTo(actor, sql`t.project`) : sql`t.project = ${project}`}
      and t.key = ${tracker.toUpperCase()} and i.deleted_at is null`;
}

interface Ref extends PullRef {
  kind: "pull" | "page" | "link";
  page: string | null;
}
interface Other {
  key: string;
  title: string;
  state: IssueState;
}

interface PaneWays {
  /** It opens beside issues of all these projects, and says of which one it is. */
  projects?: readonly KnownProject[] | undefined;
}

/** `rows` are the answer to paneQuery; undefined: the database gave none. */
export function drawPane(rows: PaneRow[] | undefined, screen: Screen, { projects }: PaneWays = {}): Html {
  const [issue] = rows ?? [];
  const t = ISSUE_WORDS[screen.lang];
  const close = html`<a class="tool" href="${addressWith(screen.url, { open: null })}" data-close aria-label="${t.close}">${icon("close", 20)}</a>`;
  if (!issue)
    return html`<section class="block detail"><div class="over">${close}</div><p class="empty">${rows ? t.gone : t.unread}</p></section>`;

  const { key } = issue;
  const refs = JSON.parse(issue.refs) as Ref[];
  const pulls = refs.filter(({ kind }) => kind === "pull");
  const talk = JSON.parse(issue.talk) as Said[];
  const render = (markdown: string) => raw(renderMarkdown(markdown, { origins: screen.origins }));
  const project = projects && (projects.find(({ name }) => name === issue.project) ?? { name: issue.project });
  const mayWrite = screen.viewer.sessionKind === "full";
  const mayChange = mayWrite && !!issue.changeable;
  const questions = JSON.parse(issue.questions) as Question[];
  const isAsked = mayWrite && isAskedHere(screen, { ...issue, decision_at: issue.since }, questions);

  return html`<section class="block detail" data-key="${key}"${attributes({ style: project && `--h:${hueOf(project)}` })}><div class="over">${stands(screen, issue, mayChange)}${close}</div>
<h2>${called(issue.title)}</h2><p class="made"><span>${key}</span>${time(issue.created_at, screen.clock)}<span>${t.madeBy(whoWrote(issue, screen))}</span></p>${
    isAsked && html`<div class="now">${answers(key, questions, screen, { mayAnswer: mayWrite, render })}</div>`
  }${issue.state === "in_review" && review()}${issue.body.trim() && html`<div class="md say">${render(issue.body)}</div>`}${reviewed()}${props(
    [
      [t.project, project && html`<a href="${projectAddress(project.name)}">${project.name}</a>`],
      [t.milestone, issue.milestone],
      [t.labels, (JSON.parse(issue.labels) as string[]).join(", ")],
    ],
  )}${workPlace(key, workPart(key, issue.state, workIn(issue.work), decksIn(issue.decks), screen))}${part(
    t.pulls,
    pulls.map((pull) => pullRow(pull, screen.lang, toDiff(pull, screen, `/issues/${key}`))),
  )}${others(t.partOf, issue.above)}${others(t.parts, issue.parts)}${part(
    t.pages,
    refs.flatMap(({ page, title }) => (page ? [toPage(page, title ?? "")] : [])),
  )}${part(t.links, refs.filter(({ kind }) => kind === "link").map(linkRow))}${part(
    issue.talks > talk.length ? html`${t.comments}<span class="n">${issue.talks}</span>` : t.comments,
    [],
    talk.length > 0 && html`<div class="talk">${talk.map(said)}</div>`,
  )}<a class="more" href="/issues/${key}">${t.whole}${icon("next", 16)}</a>${mayWrite && !isClosed(issue.state) && tell()}</section>`;

  /** What is to be done with it: to look at what was made, and for who receives it to say that it is good. A question comes first. */
  function review(): Piece {
    const pull = pulls.find(({ state }) => state === "open") ?? pulls.at(-1);
    const isTheirs = receives(screen, issue!) && !issue!.accepted_at;
    const look =
      pull &&
      html`<a class="btn${isAsked || isTheirs ? "" : " go"}" href="${pull.url}" target="_blank" rel="noopener noreferrer">${t.seePull}${icon("out", 18)}</a>`;
    const receive = receivePart(issue!, screen, { first: !isAsked });
    return isTheirs
      ? html`<div class="review">${receive}${look}</div>`
      : html`${receive}${look && html`<div class="review">${look}</div>`}`;
  }

  function reviewed(): Piece {
    const parts = (JSON.parse(issue!.parts) as Other[]).filter(({ state }) => state !== "canceled");
    return reviewPart(
      {
        ...issue!,
        decision_since: issue!.since,
        blocked_by: JSON.parse(issue!.blockers) as string[],
        isPlanned: !!issue!.planned,
        parts: parts.length
          ? { done: parts.filter(({ state }) => state === "done").length, total: parts.length }
          : null,
        takers: takersIn(issue!.takers),
      },
      screen,
    );
  }

  /** The field for a comment. An agent that works on the issue reads those; on one that is closed none works. */
  function tell(): Html {
    const back = addressAfter(screen, "told", key);
    const field = html`<div class="write"><textarea name="body" rows="1" required data-draft="comment:${key}" aria-label="${t.tell}" placeholder="${t.tell}"></textarea><button class="tool" aria-label="${t.send}">${icon("send", 20)}</button></div>`;
    return html`<div class="tell">${form(screen, `/issues/${key}/comments`, { back }, field)}</div>`;
  }

  function others(heading: string, json: string): Piece {
    return part(
      heading,
      (JSON.parse(json) as Other[]).map(({ key, title, state }) =>
        row({
          href: addressWith(screen.url, { open: key }),
          title,
          sign: stateSign(state, screen.lang),
          under: [key],
          data: { "data-open": true },
        }),
      ),
    );
  }

  function said(one: Said): Html {
    return comment(screen, {
      ...headOf(one, screen),
      page: `/issues/${key}`,
      text: folded(one.body, render(one.body), screen.lang),
    });
  }
}
