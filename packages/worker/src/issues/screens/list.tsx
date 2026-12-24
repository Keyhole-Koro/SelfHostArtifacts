import { ISSUE_STATES, type IssueState, type IssueSummary, isClosed, STATE_NAMES, stateFrom } from "@artifact/shared";
import { Hono } from "hono";
import { accessFor } from "../../access/lists.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { hiddenProjects } from "../../projects/spaces.ts";
import { firstLine } from "../../render/markdown.ts";
import { Time } from "../../ui/layout.tsx";
import { keyOf } from "../rows.ts";
import { listIssueRows, type Overview, overview, pulse, summaries, trackerSummaries } from "../store.ts";
import { IssueCard, IssueGroup, IssueRowItem, StateIcon } from "../ui.tsx";
import { ISSUES } from "../words.tsx";
import { Asks } from "./asks.tsx";
import { IssuePage, namesIn, query, send } from "./page.tsx";
import { changeable, origin } from "./request.ts";
import { startPage } from "./start.tsx";

export const listScreen = new Hono<AppEnv>();

const t = ISSUES;
/** How many rows a page has, how many of the backlog and of what is closed the first look shows, and how many decisions fit on a page. */
const MANY = 100;
const FEW = 20;
const DECISIONS = 10;
listScreen.get("/", signedIn, async (c) => {
  const viewer = c.get("viewer");
  const access = await accessFor(c.env.DB, viewer);
  const hidden = access.hiddenProjects;
  const [trackers, version] = await Promise.all([
    trackerSummaries(c.env.DB, origin(c), hidden),
    pulse(c.env.DB, hidden),
  ]);
  if (!trackers.length) return startPage(c);
  const wanted = c.req.query("project")?.toLowerCase();
  const tracker =
    trackers.find((x) => x.project.toLowerCase() === wanted) ?? (trackers.length === 1 ? trackers[0] : undefined);
  const board = c.req.query("view") === "board";
  const text = (c.req.query("q") ?? "").trim().slice(0, 200) || undefined;
  const label = c.req.query("label") || undefined;
  const milestone = c.req.query("milestone") || undefined;
  const only = c.req.query("state") ? stateFrom(c.req.query("state")!) : undefined;
  /** Only what waits for a decision, all of it. */
  const deciding = c.req.query("state") === "deciding";
  const alone = only || deciding;
  /** What is alone comes a page at a time. */
  const page = alone ? Math.min(Math.max(Math.trunc(Number(c.req.query("page"))) || 1, 1), 1000) : 1;
  const here = (change: Record<string, string | undefined>) =>
    `/issues${query({ project: tracker && trackers.length > 1 ? tracker.project : undefined, view: board ? "board" : undefined, q: text, label, milestone, state: deciding ? "deciding" : only, ...change })}`;
  const filter = {
    project: tracker?.project,
    hidden,
    text,
    labels: label ? [label] : undefined,
    milestone: milestone === "none" ? null : milestone,
  };
  const open = ISSUE_STATES.filter((s) => !isClosed(s));
  const find = async (): Promise<Overview & { more: boolean }> => {
    if (!alone)
      return {
        ...(await overview(c.env.DB, filter, { active: MANY, backlog: FEW, closed: FEW, waiting: 7 })),
        more: false,
      };
    const each = deciding ? DECISIONS : MANY;
    const asked = deciding
      ? ({ states: open, deciding: true, order: "waiting", texts: "waiting" } as const)
      : { states: [only!], order: isClosed(only!) ? ("closed" as const) : undefined };
    const { rows, counts, more } = await listIssueRows(c.env.DB, {
      ...filter,
      ...asked,
      limit: each,
      skip: (page - 1) * each,
    });
    return deciding
      ? { rows: [], counts, waiting: rows, waits: open.reduce((n, s) => n + counts[s], 0), more }
      : { rows, counts, waiting: [], waits: 0, more };
  };
  const [found, editable] = await Promise.all([
    find(),
    changeable(
      c,
      (tracker ? [tracker] : trackers).map((x) => x.project),
    ),
  ]);
  // The page before it lost its last ones.
  if (page > 1 && !found.rows.length && !found.waiting.length) return c.redirect(here({}));
  const { counts, waits: waitingN } = found;
  const every = new Map(
    (
      await summaries(
        c.env.DB,
        origin(c),
        [...new Map([...found.rows, ...found.waiting].map((r) => [r.id, r])).values()],
        hidden,
      )
    ).map((i) => [i.key, i]),
  );
  const issues = found.rows.map((r) => every.get(keyOf(r))!);
  const waiting = found.waiting.map((r) => every.get(keyOf(r))!);
  const owner = viewer.role === "root" && viewer.sessionKind === "full";
  const can = (i: IssueSummary) => editable.has(i.project);
  const canAdd = editable.size > 0;
  const add = (state?: IssueState) =>
    canAdd
      ? `/issues/new${query({ project: tracker?.project, state, label, milestone: milestone === "none" ? undefined : milestone })}`
      : undefined;
  const total = open.reduce((n, s) => n + counts[s], 0);
  // What waits for a decision comes first: its questions, or what the issue says when nobody asked one.
  const bodies = new Map(found.waiting.map((r) => [keyOf(r), r.body]));
  const asks = (i: IssueSummary) => (i.questions.length ? i.questions.map((q) => q.body) : [bodies.get(i.key) ?? ""]);
  const shown = deciding || waitingN < 7 ? waiting : waiting.slice(0, 5);
  const { render } = await namesIn(c, access, shown.flatMap(asks));
  const waits = (i: IssueSummary) => (
    <details class="decide-one" data-part={`decide-${i.key}`} open={waitingN === 1}>
      <summary>
        <StateIcon state={i.state} />
        <span class="ikey">{i.key}</span>
        <b>{i.title}</b>
        <Time iso={i.questions[0]?.asked_at ?? i.decision_since!} />
        <span class="gist">
          {i.questions.length > 1 && <b>{t.severalAsked(i.questions.length)}</b>}
          {firstLine(asks(i)[0]!, 200)}
        </span>
      </summary>
      <Asks
        issue={i}
        otherwise={<div class="md">{render(asks(i)[0]!)}</div>}
        render={render}
        csrf={owner && viewer.csrf}
        back={here({})}
      >
        {" · "}
        <a href={`/issues/${i.key}`}>{t.openIssue}</a>
      </Asks>
    </details>
  );
  const labels = [...new Set((tracker ? [tracker] : trackers).flatMap((x) => x.labels))];
  const milestones = [
    ...new Set(
      (tracker ? [tracker] : trackers).flatMap((x) =>
        x.milestones.filter((m) => !m.closed || m.name === milestone).map((m) => m.name),
      ),
    ),
  ];
  const filtered = !!(text || label || milestone);
  const ofState = (s: IssueState) => issues.filter((i) => i.state === s);
  const pages = (page > 1 || found.more) && (
    <nav class="pages" aria-label="Pages">
      {page > 1 && (
        <a rel="prev" href={here({ page: page > 2 ? String(page - 1) : undefined })}>
          ← {t.previous}
        </a>
      )}
      {found.more && (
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
          <p class="lead">{t.lead(total)}</p>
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
            <a class="button" href="/issues/settings">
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
        {alone && <input type="hidden" name="state" value={only ?? "deciding"} />}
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
          {(filtered || alone) && (
            <a href={here({ q: undefined, label: undefined, milestone: undefined, state: undefined })}>{t.clear}</a>
          )}
        </span>
      </form>
      <div id="live" data-v={version}>
        <div data-part="decide">
          {waitingN > 0 && (
            <details class="decide" data-fold={board ? "decide-board" : "decide"} open={!board}>
              <summary>
                {viewer.role === "root" ? t.decide : t.decideOthers} <span class="n">{waitingN}</span>
              </summary>
              {shown.map(waits)}
              {waitingN > shown.length && !deciding && (
                <a class="rest" href={here({ state: "deciding", view: undefined })}>
                  {t.moreToDecide(waitingN - shown.length)} →
                </a>
              )}
            </details>
          )}
        </div>
        {deciding ? (
          <div data-part="groups">
            {waitingN === 0 && <p class="muted">{t.nothingWaits}</p>}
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

listScreen.get("/pulse", signedIn, async (c) =>
  c.json({ v: await pulse(c.env.DB, await hiddenProjects(c.env.DB, c.get("viewer"))) }),
);

/** The open issues of a project by key and title, to pick one when linking. */
listScreen.get("/options", signedIn, async (c) => {
  const { rows } = await listIssueRows(c.env.DB, {
    project: c.req.query("project"),
    hidden: await hiddenProjects(c.env.DB, c.get("viewer")),
    limit: 500,
  });
  return c.json({ issues: rows.map((r) => ({ key: keyOf(r), title: r.title })) });
});
