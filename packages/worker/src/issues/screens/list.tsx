import { ISSUE_STATES, type IssueState, type IssueSummary, isClosed, STATE_NAMES } from "@artifact/shared";
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { firstLine } from "../../render/markdown.ts";
import { Time } from "../../ui/layout.tsx";
import { listIssues, openOf, pulse } from "../lists.ts";
import { keyOf } from "../rows.ts";
import { trackersInFull } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { Asks } from "./asks.tsx";
import { StateIcon } from "./icons.tsx";
import { IssueCard, IssueGroup, IssueRowItem } from "./list-parts.tsx";
import { find, lookOf } from "./look.ts";
import { IssuePage, namesIn, query, send } from "./page.tsx";
import { isOwnerHere, mayWrite } from "./request.ts";
import { startPage } from "./start.tsx";

export const listScreen = new Hono<AppEnv>();

const t = ISSUES;

listScreen.get("/", signedIn, async (c) => {
  const { viewer, work } = c.var;
  const [trackers, version] = await Promise.all([trackersInFull(work), pulse(work)]);
  if (!trackers.length) return startPage(c);
  const look = lookOf(c, trackers);
  const { tracker, board, text, label, milestone, page } = look;
  const deciding = look.only === "deciding";
  const only = look.only === "deciding" ? undefined : look.only;
  const here = (change: Record<string, string | undefined>) =>
    `/issues${query({ project: trackers.length > 1 ? tracker?.project : undefined, view: board ? "board" : undefined, q: text, label, milestone, state: look.only, ...change })}`;
  const { issues, counts, waiting, waits, more } = await find(work, look);
  // The page before it lost its last ones.
  if (page > 1 && !issues.length && !waiting.length) return c.redirect(here({}));
  const projects = tracker ? [tracker] : trackers;
  const editable = new Set(mayWrite(c) ? projects.filter((x) => x.changeable).map((x) => x.project) : []);
  const can = (i: IssueSummary) => editable.has(i.project);
  const canAdd = editable.size > 0;
  const add = (state?: IssueState) =>
    canAdd
      ? `/issues/new${query({ project: tracker?.project, state, label, milestone: milestone === "none" ? undefined : milestone })}`
      : undefined;
  // What waits for a decision comes first: its questions, or what the issue says when nobody asked one.
  const shown = (deciding || waits < 7 ? waiting : waiting.slice(0, 5)).map(({ issue, body }) => ({
    issue,
    asks: issue.questions.length ? issue.questions.map((q) => q.body) : [body],
  }));
  const { render } = await namesIn(
    c,
    shown.flatMap(({ asks }) => asks),
  );
  const toDecide = ({ issue: i, asks }: (typeof shown)[number]) => (
    <details class="decide-one" data-part={`decide-${i.key}`} open={waits === 1}>
      <summary>
        <StateIcon state={i.state} />
        <span class="ikey">{i.key}</span>
        <b>{i.title}</b>
        <Time iso={i.questions[0]?.asked_at ?? i.decision_since!} />
        <span class="gist">
          {i.questions.length > 1 && <b>{t.severalAsked(i.questions.length)}</b>}
          {firstLine(asks[0]!, 200)}
        </span>
      </summary>
      <Asks
        issue={i}
        otherwise={<div class="md">{render(asks[0]!)}</div>}
        render={render}
        csrf={isOwnerHere(c) && viewer.csrf}
        back={here({})}
      >
        {" · "}
        <a href={`/issues/${i.key}`}>{t.openIssue}</a>
      </Asks>
    </details>
  );
  const labels = [...new Set(projects.flatMap((x) => x.labels))];
  const milestones = [
    ...new Set(
      projects.flatMap((x) => x.milestones.filter((m) => !m.closed_at || m.name === milestone).map((m) => m.name)),
    ),
  ];
  const filtered = !!(text || label || milestone);
  const ofState = (s: IssueState) => issues.filter((i) => i.state === s);
  const pages = (page > 1 || more) && (
    <nav class="pages" aria-label="Pages">
      {page > 1 && (
        <a rel="prev" href={here({ page: page > 2 ? String(page - 1) : undefined })}>
          ← {t.previous}
        </a>
      )}
      {more && (
        <a rel="next" href={here({ page: String(page + 1) })}>
          {t.next} →
        </a>
      )}
    </nav>
  );
  return send(
    c,
    <IssuePage c={c} title={`${tracker && trackers.length > 1 ? `${tracker.project} · ` : ""}${t.title}`} full={board}>
      <div class="page-head">
        <div>
          <h1>{tracker ? `${tracker.project} · ${t.title}` : t.title}</h1>
          <p class="lead">{t.lead(openOf(counts))}</p>
        </div>
        <div class="head-side" data-part="head-side">
          <nav class="seg" aria-label="View">
            <a href={here({ view: undefined })} aria-current={board ? undefined : "page"}>
              {t.list}
            </a>
            <a href={here({ view: "board", state: undefined })} aria-current={board ? "page" : undefined}>
              {t.board}
            </a>
          </nav>
          {viewer.role === "root" && (
            <a class="button" href={`/issues/settings${query({ project: tracker?.project })}`}>
              Settings
            </a>
          )}
          {canAdd && (
            <a class="button primary" href={add()} data-new>
              {t.newIssue}
            </a>
          )}
        </div>
      </div>
      {trackers.length > 1 && (
        <nav class="chips" aria-label="Projects" data-part="projects">
          <a
            aria-current={tracker ? undefined : "page"}
            href={here({ project: undefined, label: undefined, milestone: undefined })}
          >
            {t.all}
          </a>
          {trackers.map((x) => (
            <a
              aria-current={x === tracker ? "page" : undefined}
              href={here({ project: x.project, label: undefined, milestone: undefined })}
            >
              {x.project} <span class="n">{x.open}</span>
            </a>
          ))}
        </nav>
      )}
      <form class="filters" method="get" action="/issues" role="search" data-filters>
        {tracker && trackers.length > 1 && <input type="hidden" name="project" value={tracker.project} />}
        {board && <input type="hidden" name="view" value="board" />}
        {look.only && <input type="hidden" name="state" value={look.only} />}
        <input type="search" name="q" value={text ?? ""} placeholder={t.search} aria-label={t.search} />
        {labels.length > 0 && (
          <select name="label" aria-label={t.labels}>
            <option value="">{t.anyLabel}</option>
            {labels.map((l) => (
              <option value={l} selected={l === label}>
                {l}
              </option>
            ))}
          </select>
        )}
        {milestones.length > 0 && (
          <select name="milestone" aria-label={t.milestone}>
            <option value="">{t.anyMilestone}</option>
            {milestones.map((m) => (
              <option value={m} selected={m === milestone}>
                {m}
              </option>
            ))}
            <option value="none" selected={milestone === "none"}>
              {t.noMilestone}
            </option>
          </select>
        )}
        <noscript>
          <button type="submit">Show</button>
        </noscript>
        <span class="small" data-part="clear">
          {(filtered || look.only) && (
            <a href={here({ q: undefined, label: undefined, milestone: undefined, state: undefined })}>{t.clear}</a>
          )}
        </span>
      </form>
      <div id="live" data-v={version}>
        <div data-part="decide">
          {waits > 0 && (
            <details class="decide" data-fold={board ? "decide-board" : "decide"} open={!board}>
              <summary>
                {viewer.role === "root" ? t.decide : t.decideOthers} <span class="n">{waits}</span>
              </summary>
              {shown.map(toDecide)}
              {waits > shown.length && !deciding && (
                <a class="rest" href={here({ state: "deciding", view: undefined })}>
                  {t.moreToDecide(waits - shown.length)} →
                </a>
              )}
            </details>
          )}
        </div>
        {deciding ? (
          <div data-part="groups">
            {waits === 0 && <p class="muted">{t.nothingWaits}</p>}
            {pages}
          </div>
        ) : board ? (
          <div class="board" data-part="board">
            {ISSUE_STATES.filter((s) => s !== "canceled").map((s) => {
              const column = ofState(s);
              return (
                <section class="col" data-column={s}>
                  <h2>
                    <StateIcon state={s} /> {STATE_NAMES[s]} <span class="n">{counts[s]}</span>
                    {canAdd && !isClosed(s) && (
                      <a
                        class="add"
                        href={add(s)}
                        title={`${t.newIssue}: ${STATE_NAMES[s]}`}
                        aria-label={`${t.newIssue}: ${STATE_NAMES[s]}`}
                      >
                        +
                      </a>
                    )}
                  </h2>
                  <ul class="cards">
                    {column.map((i) => (
                      <IssueCard issue={i} can={can(i)} />
                    ))}
                  </ul>
                  {counts[s] > column.length && (
                    <a class="more" href={here({ view: undefined, state: s })}>
                      {t.showAll(counts[s])} →
                    </a>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div data-part="groups">
            {(only ? [only] : (["in_progress", "in_review", "todo", "backlog", "done", "canceled"] as const)).map(
              (s) => {
                const group = ofState(s);
                const n = counts[s];
                if (!n && (isClosed(s) || filtered || only)) return null;
                return (
                  <IssueGroup
                    state={s}
                    n={n}
                    open={!!only || filtered || (s !== "backlog" && !isClosed(s))}
                    fold={!only && !filtered}
                    add={isClosed(s) ? undefined : add(s)}
                  >
                    <ul class="issues">
                      {group.map((i) => (
                        <IssueRowItem issue={i} can={can(i)} />
                      ))}
                    </ul>
                    {!only && n > group.length && (
                      <a class="more" href={here({ state: s })}>
                        {t.showAll(n)} →
                      </a>
                    )}
                  </IssueGroup>
                );
              },
            )}
            {issues.length === 0 && <p class="muted">{t.none}</p>}
            {pages}
          </div>
        )}
      </div>
    </IssuePage>,
  );
});

listScreen.get("/pulse", signedIn, async (c) => c.json({ v: await pulse(c.var.work) }));

/** The issues of a project by key and title, to pick one when linking. */
listScreen.get("/options", signedIn, async (c) => {
  const { rows } = await listIssues(c.var.work, { project: c.req.query("project") }, { limit: 500 });
  return c.json({ issues: rows.map((r) => ({ key: keyOf(r), title: r.title })) });
});
