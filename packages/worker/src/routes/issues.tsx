/**
 * The issues' pages. Every change is a plain form that answers with a redirect to the page it came from, so
 * all of it works without a script; the script (ui/issues-client.ts) sends the forms in place, keeps drafts,
 * takes pictures and refreshes what others change.
 */
import {
  hookSourceSchema,
  ISSUE_STATES,
  type IssueCommentView,
  type IssueQuestion,
  type IssueState,
  type IssueSummary,
  isClosed,
  issueCommentBody,
  issueCreateSchema,
  issueRef,
  issueUpdateSchema,
  MAX_ISSUE_FILE_BYTES,
  milestoneSchema,
  pageIdsIn,
  projectSchema,
  STATE_NAMES,
  stateFrom,
  suggestKey,
  type TrackerSummary,
  trackerKeySchema,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import { html, raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { z } from "zod";
import type { AppEnv } from "../app-env.ts";
import { requireSameOriginForm, requireSameOriginJson, requireViewer } from "../auth/session.ts";
import { type Access, accessFor } from "../db/access.ts";
import { listProjects } from "../db/artifacts.ts";
import { recordAuditEvent } from "../db/audit.ts";
import {
  addIssueComment,
  createIssue,
  deleteIssueComment,
  deleteMilestone,
  editIssueComment,
  getIssueComment,
  listMilestones,
  nothingToDecide,
  restoreIssue,
  saveMilestone,
  setBoxAt,
  trashIssue,
  updateIssue,
} from "../db/issue-changes.ts";
import { addIssueFile, mayUpload, pictureKind, pictureResponse, projectsOfFile } from "../db/issue-files.ts";
import { addHook, approveHook, listHooks, removeHook } from "../db/issue-hooks.ts";
import {
  type CommentRow,
  createTracker,
  findIssue,
  findIssues,
  type IssueActor,
  type IssueEventRow,
  IssueProblem,
  type IssueRow,
  issueById,
  issueDetail,
  keyOf,
  listIssueRows,
  listTrackers,
  type Overview,
  overview,
  pulse,
  summaries,
  trackerOf,
  trackerSummaries,
  trashedIssues,
} from "../db/issues.ts";
import { canEditProject, editableProjects, hiddenProjects } from "../db/spaces.ts";
import { sha256Hex } from "../lib/encoding.ts";
import { safeNext } from "../lib/internal-path.ts";
import { firstLine, renderMarkdown } from "../markdown.ts";
import { commonLines } from "../merge.ts";
import { DIFF_STYLES } from "../ui/diff.ts";
import {
  AnswerForm,
  authorOf,
  ISSUE_STYLES,
  IssueCard,
  IssueGroup,
  IssueRowItem,
  LinkedIssue,
  PriorityIcon,
  PullBadge,
  StateIcon,
  Symbols,
  shortAddress,
  Writer,
} from "../ui/issues.tsx";
import { CsrfField, Page, Time } from "../ui/layout.tsx";
import { pageSecurity } from "../ui/security.ts";
import { happened, ISSUES } from "../words/issues.tsx";
import { hookSecret } from "./hooks.ts";

export const issuePages = new Hono<AppEnv>();

/** A picture brings headers of its own, so it comes before those of the pages. */
issuePages.get("/files/:name{[0-9a-f]{64}\\.[a-z]+}", requireViewer(), async (c) => {
  const name = c.req.param("name");
  const sha256 = name.slice(0, 64);
  const [projects, hidden] = await Promise.all([
    projectsOfFile(c.env.DB, sha256),
    hiddenProjects(c.env.DB, c.get("viewer")),
  ]);
  const object = projects.some((p) => !hidden.has(p)) ? await c.env.BLOBS.get(`blobs/${sha256}`) : null;
  return object ? pictureResponse(object, name) : c.notFound();
});

issuePages.use(pageSecurity);
issuePages.onError((e, c) => {
  if (e instanceof IssueProblem) return c.text(t.problems[e.code] ?? e.message, e.status);
  throw e;
});

const writer = [requireViewer("viewer", true), requireSameOriginForm()] as const;
const ownerForm = [requireViewer("root", true), requireSameOriginForm()] as const;
const t = ISSUES;
const KEY = "/:key{[A-Za-z][A-Za-z0-9]{1,9}-[0-9]{1,7}}";
/** How many rows a page has, how many of the backlog and of what is closed the first look shows, and how many decisions fit on a page. */
const MANY = 100;
const FEW = 20;
const DECISIONS = 10;

type C = Context<AppEnv>;
const origin = (c: C) => c.get("config").origin;
/** Who changes something with a form, and which projects are not to be named to them. */
const me = async (c: C): Promise<IssueActor> => ({
  userId: c.get("viewer").userId,
  deviceId: null,
  name: c.get("viewer").name,
  hidden: await hiddenProjects(c.env.DB, c.get("viewer")),
});

function checked<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new IssueProblem(400, "bad_request", parsed.error.issues.map((i) => i.message).join("; "));
  return parsed.data;
}

/** The fields of a form. A field given several times (labels) keeps the last here; see `all`. */
async function fields(c: C): Promise<{ one: (name: string) => string | undefined; all: (name: string) => string[] }> {
  const form = await c.req.parseBody({ all: true });
  const all = (name: string) => [form[name]].flat().filter((v): v is string => typeof v === "string");
  return { all, one: (name) => all(name).at(-1)?.replace(/\r\n/g, "\n") };
}

/** Whether the reader may change a project's issues here: the owner and its editors, signed in with a passkey. */
const canChange = async (c: C, project: string): Promise<boolean> =>
  c.get("viewer").sessionKind === "full" && canEditProject(c.env.DB, c.get("viewer"), project);
/** Those of some projects whose issues they may change. */
const changeable = async (c: C, projects: string[]): Promise<Set<string>> =>
  c.get("viewer").sessionKind === "full" ? editableProjects(c.env.DB, c.get("viewer"), projects) : new Set();

/** The issue a page is about, if there is one that the reader may see. */
async function theIssue(c: C, access: Access): Promise<IssueRow | undefined> {
  const row = await findIssue(c.env.DB, issueRef(c.req.param("key")!)!);
  return row && !access.hiddenProjects.has(row.project) ? row : undefined;
}

/** The issue a form is about; `change`: the reader may change it, not only comment. */
async function issueToChange(c: C, change = true): Promise<IssueRow> {
  const row = await theIssue(c, await accessFor(c.env.DB, c.get("viewer")));
  if (!row) throw new IssueProblem(404, "not_found", "There is no such issue (any more).");
  if (change && !(await canChange(c, row.project))) throw new IssueProblem(403, "read_only", t.readOnly);
  return row;
}

interface Names {
  render: (md: string, boxes?: boolean) => Child;
  /** The title of a page of this site, when the reader may see it. */
  page: (id: string) => string | undefined;
}

/** Turns these texts into HTML, with the issues and pages they name as far as the reader may see them. */
async function namesIn(c: C, access: Access, texts: string[]): Promise<Names> {
  const text = texts.join("\n");
  const keys = new Set(
    [...text.matchAll(/(?<![A-Za-z0-9_-])([A-Z][A-Z0-9]{1,9}-\d{1,7})(?![A-Za-z0-9_])/g)].map((m) => m[1]!),
  );
  const ids = pageIdsIn(text, origin(c));
  const [issues, pages] = await Promise.all([
    findIssues(
      c.env.DB,
      [...keys].slice(0, 1000).map((k) => issueRef(k)!),
    ),
    ids.length
      ? c.env.DB.prepare(
          "select id, title, project from artifacts where deleted_at is null and id in (select value from json_each(?))",
        )
          .bind(JSON.stringify(ids))
          .all<{ id: string; title: string; project: string | null }>()
      : undefined,
  ]);
  const byKey = new Map(
    issues
      .filter((i) => !access.hiddenProjects.has(i.project))
      .map((i) => [keyOf(i), { title: i.title, closed: isClosed(i.state) }]),
  );
  const byId = new Map(pages?.results.filter((p) => access.sees(p)).map((p) => [p.id, p.title]));
  const page = (id: string) => byId.get(id);
  return {
    page,
    render: (md, boxes = false) =>
      raw(renderMarkdown(md, { origin: origin(c), issue: (k) => byKey.get(k), page, boxes })),
  };
}

function IssuePage(props: { c: C; title: string; full?: boolean; children: Child }) {
  return (
    <Page
      title={props.title}
      viewer={props.c.get("viewer")}
      width={props.full ? "full" : "wide"}
      scripts={["/assets/issues.js"]}
    >
      <style>{raw(ISSUE_STYLES)}</style>
      <Symbols />
      {props.children}
    </Page>
  );
}

const send = (c: C, page: Child) => c.html(html`<!doctype html>${page}`);

const query = (params: Record<string, string | undefined>): string => {
  const q = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  return q.size ? `?${q}` : "";
};

// --- The list and the board ---

issuePages.get("/", requireViewer(), async (c) => {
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

/** What an issue asks its owner, each question with an answer of its own; without any, that somebody put it on top. */
function Asks(props: {
  issue: IssueSummary;
  otherwise: Child;
  render: Names["render"];
  csrf: string | false;
  back?: string;
  children?: Child;
}) {
  const i = props.issue;
  const one = (who: Child, says: Child, question?: IssueQuestion) => (
    <div class="full" data-part={question && `ask-${question.id}`}>
      <p class="who">
        {who}
        {props.children}
      </p>
      {says}
      {props.csrf && <AnswerForm issueKey={i.key} question={question} csrf={props.csrf} back={props.back} />}
    </div>
  );
  if (!i.questions.length) return one(t.waitingSince(<Time iso={i.decision_since!} />), props.otherwise);
  return (
    <>
      {i.questions.map((q) =>
        one(t.asked(q.author, <Time iso={q.asked_at} />), <div class="md">{props.render(q.body)}</div>, q),
      )}
    </>
  );
}

/** Before the first issue. */
async function startPage(c: C) {
  const viewer = c.get("viewer");
  const owner = viewer.role === "root" && viewer.sessionKind === "full";
  const projects = owner ? (await listProjects(c.env.DB)).flatMap((p) => (p.project ? [p.project] : [])) : [];
  return send(
    c,
    <IssuePage c={c} title={t.title}>
      <div class="card narrow" style="max-width:560px">
        <h1>{t.noneYet}</h1>
        <p class="muted">{t.noneYetBody}</p>
        {owner && <StartTracker csrf={viewer.csrf} projects={projects} />}
      </div>
    </IssuePage>,
  );
}

function StartTracker(props: { csrf: string; projects: string[] }) {
  return (
    <form method="post" action="/issues/settings/tracker" class="stack" data-send>
      <CsrfField token={props.csrf} />
      <h2>{t.startTitle}</h2>
      <p class="muted small" style="margin:0">
        {t.startBody}
      </p>
      <div class="field-row">
        <input
          type="text"
          name="project"
          list="projects"
          required
          placeholder="Project"
          aria-label="Project"
          maxlength={64}
          data-suggest-key
        />
        <input
          type="text"
          name="key"
          required
          placeholder="HAR"
          aria-label="Key"
          maxlength={10}
          style="flex:0 0 110px;text-transform:uppercase"
        />
        <button type="submit" class="primary">
          Start
        </button>
      </div>
      <datalist id="projects">
        {props.projects.map((p) => (
          <option value={p} data-key={suggestKey(p)}></option>
        ))}
      </datalist>
    </form>
  );
}

issuePages.get("/pulse", requireViewer(), async (c) =>
  c.json({ v: await pulse(c.env.DB, await hiddenProjects(c.env.DB, c.get("viewer"))) }),
);

/** The open issues of a project by key and title, to pick one when linking. */
issuePages.get("/options", requireViewer(), async (c) => {
  const { rows } = await listIssueRows(c.env.DB, {
    project: c.req.query("project"),
    hidden: await hiddenProjects(c.env.DB, c.get("viewer")),
    limit: 500,
  });
  return c.json({ issues: rows.map((r) => ({ key: keyOf(r), title: r.title })) });
});

issuePages.post("/preview", requireViewer("viewer", true), requireSameOriginJson(), async (c) => {
  const { text } = (await c.req.json()) as { text?: unknown };
  const md = typeof text === "string" ? text.slice(0, 100_000) : "";
  const { render } = await namesIn(c, await accessFor(c.env.DB, c.get("viewer")), [md]);
  return c.json({ html: String(render(md)) });
});

// --- Pictures ---

issuePages.post("/files", requireViewer("viewer", true), requireSameOriginJson(), async (c) => {
  const viewer = c.get("viewer");
  const tracker = await trackerOf(c.env.DB, checked(projectSchema, c.req.query("project")));
  if (!tracker || (await hiddenProjects(c.env.DB, viewer)).has(tracker.project))
    throw new IssueProblem(404, "not_found", "There is no such project.");
  await mayUpload(c.env.DB, viewer.userId);
  // One that is far too large is not even read.
  const announced = Number(c.req.header("content-length") ?? 0);
  if (announced > MAX_ISSUE_FILE_BYTES)
    throw new IssueProblem(400, "too_large", `A picture is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB.`);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  pictureKind(bytes.subarray(0, 16), bytes.length);
  const sha256 = await sha256Hex(bytes);
  if (!(await c.env.BLOBS.head(`blobs/${sha256}`))) await c.env.BLOBS.put(`blobs/${sha256}`, bytes, { sha256 });
  return c.json(
    {
      path: await addIssueFile(c.env, tracker, {
        sha256,
        name: (c.req.query("name") || "picture").slice(0, 200),
        userId: viewer.userId,
      }),
    },
    201,
  );
});

// --- A new issue ---

issuePages.get("/new", requireViewer("viewer", true), async (c) => {
  const viewer = c.get("viewer");
  const access = await accessFor(c.env.DB, viewer);
  const all = await trackerSummaries(c.env.DB, origin(c), access.hiddenProjects);
  const mine = await changeable(
    c,
    all.map((x) => x.project),
  );
  const trackers: TrackerSummary[] = all.filter((x) => mine.has(x.project));
  if (!trackers.length) return all.length ? c.text(t.readOnly, 403) : startPage(c);
  const parent = issueRef(c.req.query("parent") ?? "");
  const found = parent && (await findIssue(c.env.DB, parent));
  const under = found && trackers.some((x) => x.project === found.project) ? found : undefined;
  const tracker =
    trackers.find((x) => x.project === (under?.project ?? c.req.query("project"))) ??
    (trackers.length === 1 ? trackers[0] : undefined);
  const state = stateFrom(c.req.query("state") ?? "") ?? "todo";
  return send(
    c,
    <IssuePage c={c} title={t.newIssue}>
      <div style="max-width:720px;margin:0 auto">
        <p class="crumbs">
          <a href={`/issues${query({ project: all.length > 1 ? tracker?.project : undefined })}`}>← {t.title}</a>
        </p>
        <h1>{under ? `${t.newIssue}: ${t.partOf.toLowerCase()} ${keyOf(under)}` : t.newIssue}</h1>
        {trackers.length > 1 && !under && (
          <form method="get" action="/issues/new" class="filters" data-filters>
            <select name="project" aria-label="Project" required>
              {!tracker && <option value="">In which project?</option>}
              {trackers.map((x) => (
                <option value={x.project} selected={x === tracker}>
                  {x.project}
                </option>
              ))}
            </select>
            <noscript>
              <button type="submit">Choose</button>
            </noscript>
          </form>
        )}
        {tracker && (
          <form method="post" action="/issues/new" class="new-issue" data-send>
            <CsrfField token={viewer.csrf} />
            <input type="hidden" name="project" value={tracker.project} />
            {under && <input type="hidden" name="parent" value={keyOf(under)} />}
            <input
              type="text"
              name="title"
              required
              maxlength={300}
              placeholder={t.issueTitle}
              aria-label={t.issueTitle}
              data-draft={`new-title:${tracker.key}`}
              autofocus
            />
            <Writer
              name="body"
              project={tracker.project}
              label={t.description}
              placeholder={t.description}
              rows={8}
              draft={`new-body:${tracker.key}`}
              submit={
                <button type="submit" class="primary">
                  {t.create}
                </button>
              }
            >
              <div class="field-row" style="flex-wrap:wrap">
                <select name="state" aria-label={t.state}>
                  {ISSUE_STATES.filter((s) => !isClosed(s)).map((s) => (
                    <option value={s} selected={s === state}>
                      {STATE_NAMES[s]}
                    </option>
                  ))}
                </select>
                <select name="priority" aria-label={t.priority}>
                  {t.priorities.map((p, k) => (
                    <option value={String(k)}>{p}</option>
                  ))}
                </select>
                {tracker.milestones.some((m) => !m.closed) && (
                  <select name="milestone" aria-label={t.milestone}>
                    <option value="">{t.noMilestone}</option>
                    {tracker.milestones
                      .filter((m) => !m.closed)
                      .map((m) => (
                        <option value={m.name} selected={m.name === c.req.query("milestone")}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
              <LabelPick labels={tracker.labels} chosen={c.req.query("label") ? [c.req.query("label")!] : []} />
            </Writer>
          </form>
        )}
      </div>
    </IssuePage>,
  );
});

function LabelPick(props: { labels: string[]; chosen: string[]; submit?: Child }) {
  const labels = [...new Set([...props.labels, ...props.chosen])];
  return (
    <details class="pick">
      <summary>{t.labels}…</summary>
      <div class="stack">
        {labels.length > 0 && (
          <div class="checks">
            {labels.map((l) => (
              <label>
                <input type="checkbox" name="labels" value={l} checked={props.chosen.includes(l)} /> {l}
              </label>
            ))}
          </div>
        )}
        <input type="text" name="labels" maxlength={40} placeholder={t.newLabel} aria-label={t.newLabel} />
        {props.submit}
      </div>
    </details>
  );
}

issuePages.post("/new", ...writer, async (c) => {
  const f = await fields(c);
  const project = f.one("project") ?? "";
  const tracker = (await listTrackers(c.env.DB)).find((x) => x.project === project);
  if (!tracker || !(await canChange(c, tracker.project))) throw new IssueProblem(403, "read_only", t.readOnly);
  const input = checked(issueCreateSchema, {
    project,
    title: f.one("title"),
    body: f.one("body"),
    state: f.one("state"),
    priority: f.one("priority"),
    parent: f.one("parent") || undefined,
    milestone: f.one("milestone") || undefined,
    labels: f.all("labels").filter((l) => l.trim()),
  });
  return c.redirect(`/issues/${keyOf(await createIssue(c.env.DB, origin(c), input, await me(c)))}`, 303);
});

// --- Settings: which projects keep issues, their milestones, GitHub, and what was deleted ---

issuePages.get("/settings", requireViewer("root", true), async (c) => {
  const viewer = c.get("viewer");
  const [trackers, projects, trash, hooks] = await Promise.all([
    trackerSummaries(c.env.DB, origin(c)),
    listProjects(c.env.DB),
    trashedIssues(c.env.DB),
    listHooks(c.env.DB),
  ]);
  const milestones = await Promise.all(trackers.map((x) => listMilestones(c.env.DB, x.project)));
  const secrets = await Promise.all(
    hooks.map((h) => (h.approved_at ? hookSecret(c.env.SESSION_SECRET, h.id) : undefined)),
  );
  const csrf = <CsrfField token={viewer.csrf} />;
  return send(
    c,
    <IssuePage c={c} title={`${t.title} · Settings`}>
      <p class="crumbs">
        <a href="/issues">← {t.title}</a>
      </p>
      <h1>{t.title} · Settings</h1>
      <div id="live">
        <section class="section" data-part="trackers">
          <div class="section-head">
            <div>
              <h2>Projects that keep issues</h2>
            </div>
          </div>
          {trackers.length > 0 && (
            <ul class="rows">
              {trackers.map((x) => (
                <li>
                  <div class="main">
                    <a class="title" href={`/issues${query({ project: x.project })}`}>
                      {x.project}
                    </a>{" "}
                    <span class="badge">{x.key}</span>
                  </div>
                  <div class="side">{t.lead(x.open)}</div>
                </li>
              ))}
            </ul>
          )}
          <div style="margin-top:var(--space-4)">
            <StartTracker
              csrf={viewer.csrf}
              projects={projects.flatMap((p) =>
                p.project && !trackers.some((x) => x.project === p.project) ? [p.project] : [],
              )}
            />
          </div>
        </section>
        {trackers.map((x, k) => (
          <section class="section" data-part={`milestones-${x.key}`}>
            <div class="section-head">
              <div>
                <h2>Milestones of {x.project}</h2>
                <p>A goal that several issues lead to.</p>
              </div>
            </div>
            <ul class="rows">
              {milestones[k]!.map((m) => {
                const n = x.milestones.find((y) => y.name === m.name);
                return (
                  <li>
                    <div class="main">
                      <a class="title" href={`/issues${query({ project: x.project, milestone: m.name })}`}>
                        {m.name}
                      </a>{" "}
                      {m.closed_at && <span class="badge">closed</span>}
                      <div class="desc">
                        {n?.done ?? 0} of {n?.total ?? 0} done{m.due ? ` · due ${m.due}` : ""}
                        {m.body ? ` · ${m.body.slice(0, 200)}` : ""}
                      </div>
                    </div>
                    <div class="side">
                      <form class="inline" method="post" action="/issues/settings/milestone" data-send>
                        {csrf}
                        <input type="hidden" name="project" value={x.project} />
                        <input type="hidden" name="name" value={m.name} />
                        <input type="hidden" name="closed" value={m.closed_at ? "0" : "1"} />
                        <button type="submit" class="quiet">
                          {m.closed_at ? "Open again" : "Close"}
                        </button>
                      </form>
                      <form
                        class="inline"
                        method="post"
                        action="/issues/settings/milestone/delete"
                        data-send
                        data-confirm={`Delete the milestone “${m.name}”? Its issues stay.`}
                      >
                        {csrf}
                        <input type="hidden" name="id" value={m.id} />
                        <button type="submit" class="danger">
                          Delete
                        </button>
                      </form>
                    </div>
                  </li>
                );
              })}
            </ul>
            <form
              method="post"
              action="/issues/settings/milestone"
              class="field-row"
              style="margin-top:var(--space-3)"
              data-send
            >
              {csrf}
              <input type="hidden" name="project" value={x.project} />
              <input
                type="text"
                name="name"
                required
                maxlength={100}
                placeholder="A new milestone"
                aria-label="A new milestone"
              />
              <input
                type="date"
                name="due"
                aria-label="Due"
                style="flex:0 1 160px;font:inherit;padding:6px var(--space-2);border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--text)"
              />
              <button type="submit">Add</button>
            </form>
          </section>
        ))}
        <section class="section" id="github" data-part="github">
          <div class="section-head">
            <div>
              <h2>GitHub</h2>
              <p>
                A pull request whose branch or title names an issue (HAR-12) moves it: opened to In Review, merged to
                Done. “Part of HAR-12” in its description leaves the issue open when it is merged. GitHub tells this
                site through a webhook, of a repository or of a whole organization; it moves the issues of the project
                you pick, and no others. <code>artifact issue connect</code> in a repository sets one up; or connect it
                here, and enter it on GitHub yourself.
              </p>
            </div>
          </div>
          <ul class="rows">
            {hooks
              .filter((h) => !h.approved_at)
              .map((h) => (
                <li>
                  <div class="main">
                    <span class="title">{h.source}</span> <span class="muted">→ {h.project ?? t.everyProject}</span>
                    <div class="desc" style="display:block">
                      <strong>{h.device_name ?? "A computer"}</strong> asks to connect it (<Time iso={h.created_at} />
                      ). Its pull requests will then move these issues. If neither you nor an agent of yours ran{" "}
                      <code>artifact issue connect</code> just now, say no.
                    </div>
                  </div>
                  <div class="side">
                    <form class="inline" method="post" action="/issues/settings/hook/approve" data-send>
                      {csrf}
                      <input type="hidden" name="id" value={h.id} />
                      <button type="submit" class="primary">
                        Connect
                      </button>
                    </form>
                    <form class="inline" method="post" action="/issues/settings/hook/delete" data-send>
                      {csrf}
                      <input type="hidden" name="id" value={h.id} />
                      <button type="submit" class="danger">
                        No
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            {hooks.map(
              (h, k) =>
                h.approved_at && (
                  <li>
                    <div class="main">
                      <span class="title">{h.source}</span> <span class="muted">→ {h.project ?? t.everyProject}</span>
                      <div class="desc" style="display:block">
                        {h.last_at ? (
                          <>
                            Last heard <Time iso={h.last_at} />: {h.last_result}
                          </>
                        ) : (
                          "Not heard from yet"
                        )}
                      </div>
                      <details class="pick" open={!h.last_at && !h.device_id} data-fold={`hook-${h.id}`}>
                        <summary>What to enter on GitHub</summary>
                        <p class="small muted" style="margin:0 0 var(--space-2)">
                          Settings → Webhooks → Add webhook. Content type: application/json. Events: Pull requests and
                          Pushes.
                        </p>
                        <p class="small" style="margin:0 0 var(--space-1)">
                          Payload URL{" "}
                          <button
                            type="button"
                            class="quiet"
                            data-copy={`${origin(c)}/hooks/github/${h.id}`}
                            data-copied={t.copied}
                          >
                            {t.copy}
                          </button>
                        </p>
                        <div class="link-box">{`${origin(c)}/hooks/github/${h.id}`}</div>
                        <p class="small" style="margin:var(--space-2) 0 0">
                          Secret{" "}
                          <button type="button" class="quiet" data-copy={secrets[k]} data-copied={t.copied}>
                            {t.copy}
                          </button>
                        </p>
                      </details>
                    </div>
                    <div class="side">
                      <form
                        class="inline"
                        method="post"
                        action="/issues/settings/hook/delete"
                        data-send
                        data-confirm={`Stop listening to ${h.source}? What GitHub sends there will be refused.`}
                      >
                        {csrf}
                        <input type="hidden" name="id" value={h.id} />
                        <button type="submit" class="danger">
                          {t.remove}
                        </button>
                      </form>
                    </div>
                  </li>
                ),
            )}
          </ul>
          <form
            method="post"
            action="/issues/settings/hook"
            class="field-row"
            style="margin-top:var(--space-3)"
            data-send
          >
            {csrf}
            <input
              type="text"
              name="source"
              required
              maxlength={200}
              placeholder="my-org/app, or my-org for all of its repositories"
              aria-label="The repository, or whose repositories"
            />
            <select name="project" aria-label="Whose issues it moves">
              {trackers.map((x) => (
                <option value={x.project}>{x.project}</option>
              ))}
              <option value="">{t.everyProject}</option>
            </select>
            <button type="submit">Connect</button>
          </form>
        </section>
        <div data-part="trash">
          {trash.length > 0 && (
            <section class="section">
              <div class="section-head">
                <div>
                  <h2>Deleted issues</h2>
                  <p>Gone for good {c.get("config").trashDays} days after they were deleted.</p>
                </div>
              </div>
              <ul class="rows">
                {trash.map((i) => (
                  <li>
                    <div class="main">
                      <span class="ikey">{keyOf(i)}</span> {i.title}
                    </div>
                    <div class="side">
                      <Time iso={i.deleted_at!} />
                      <form class="inline" method="post" action="/issues/settings/restore" data-send>
                        {csrf}
                        <input type="hidden" name="id" value={i.id} />
                        <button type="submit" class="quiet">
                          Bring back
                        </button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </IssuePage>,
  );
});

const audit = (
  c: C,
  action: string,
  targetType: string,
  targetId: string,
  metadata?: Record<string, string | number | boolean | null>,
) =>
  recordAuditEvent(c, {
    actorType: "user",
    actorId: c.get("viewer").userId,
    actorLabel: c.get("viewer").name,
    action,
    targetType,
    targetId,
    metadata,
  });

issuePages.post("/settings/tracker", ...ownerForm, async (c) => {
  const f = await fields(c);
  const tracker = await createTracker(
    c.env.DB,
    checked(projectSchema, f.one("project")),
    checked(trackerKeySchema, f.one("key")),
  );
  await audit(c, "issue.tracker_create", "project", tracker.project, { key: tracker.key });
  return c.redirect(`/issues${query({ project: tracker.project })}`, 303);
});

issuePages.post("/settings/milestone", ...ownerForm, async (c) => {
  const f = await fields(c);
  const closed = f.one("closed");
  const input = checked(milestoneSchema, {
    project: f.one("project"),
    name: f.one("name"),
    due: f.one("due") || undefined,
    closed: closed === undefined ? undefined : closed === "1",
  });
  if (!(await listTrackers(c.env.DB)).some((x) => x.project === input.project))
    throw new IssueProblem(404, "not_found", "There is no such project.");
  await saveMilestone(c.env.DB, input);
  return c.redirect("/issues/settings", 303);
});

issuePages.post("/settings/milestone/delete", ...ownerForm, async (c) => {
  await deleteMilestone(c.env.DB, (await fields(c)).one("id") ?? "", await me(c));
  return c.redirect("/issues/settings", 303);
});

issuePages.post("/settings/hook", ...ownerForm, async (c) => {
  const f = await fields(c);
  const source = checked(hookSourceSchema, f.one("source"));
  const project = f.one("project") || null;
  if (project && !(await listTrackers(c.env.DB)).some((x) => x.project === project))
    throw new IssueProblem(404, "not_found", "There is no such project.");
  const { id } = await addHook(c.env.DB, source, project, null);
  await audit(c, "issue.hook_create", "hook", id, { source, project });
  return c.redirect("/issues/settings", 303);
});

issuePages.post("/settings/hook/approve", ...ownerForm, async (c) => {
  const id = (await fields(c)).one("id") ?? "";
  const hook = await approveHook(c.env.DB, id);
  if (!hook) throw new IssueProblem(404, "not_found", "Nobody asks for that any more.");
  await audit(c, "issue.hook_create", "hook", id, { ...hook });
  return c.redirect("/issues/settings", 303);
});

issuePages.post("/settings/hook/delete", ...ownerForm, async (c) => {
  const id = (await fields(c)).one("id") ?? "";
  await removeHook(c.env.DB, id);
  await audit(c, "issue.hook_delete", "hook", id);
  return c.redirect("/issues/settings", 303);
});

issuePages.post("/settings/restore", ...ownerForm, async (c) => {
  const row = await issueById(c.env.DB, (await fields(c)).one("id") ?? "", true);
  if (!row) throw new IssueProblem(404, "not_found", "There is no such issue any more.");
  await restoreIssue(c.env.DB, row.id);
  await audit(c, "issue.restore", "issue", keyOf(row));
  return c.redirect(`/issues/${keyOf(row)}`, 303);
});

// --- One issue ---

issuePages.get(KEY, requireViewer(), async (c) => {
  const viewer = c.get("viewer");
  const access = await accessFor(c.env.DB, viewer);
  const row = await theIssue(c, access);
  if (!row) return c.notFound();
  const key = keyOf(row);
  if (c.req.param("key") !== key) return c.redirect(`/issues/${key}`, 302);
  const [i, version, can, trackers] = await Promise.all([
    issueDetail(c.env.DB, origin(c), row, access.hiddenProjects),
    pulse(c.env.DB, access.hiddenProjects),
    canChange(c, row.project),
    trackerSummaries(c.env.DB, origin(c), access.hiddenProjects),
  ]);
  const tracker = trackers.find((x) => x.project === row.project)!;
  const talks = viewer.sessionKind === "full";
  const owner = viewer.role === "root" && talks;
  const names = await namesIn(c, access, [
    i.body,
    ...i.comments_raw.map((x) => x.body),
    ...i.events.map((e) => e.detail ?? ""),
  ]);
  const { render } = names;
  const refs = i.refs.filter(
    (r) => r.kind !== "pull" && (r.kind !== "page" || access.sees({ id: r.page_id!, project: r.page_project ?? null })),
  );
  const csrf = <CsrfField token={viewer.csrf} />;
  const act = `/issues/${key}`;
  const small = (field: string, value: string, label: string) => (
    <form method="post" action={act} data-send>
      {csrf}
      <input type="hidden" name={field} value={value} />
      <button type="submit" class="x" title={label} aria-label={`${label}: ${value}`}>
        ×
      </button>
    </form>
  );
  const select = (
    name: string,
    label: string,
    value: string,
    options: [value: string, name: string][],
    icon?: Child,
  ) => (
    <form class="side-form" method="post" action={act} data-send>
      {csrf}
      <label for={`p-${name}`}>{label}</label>
      <span class="with-icon">
        {icon}
        {can ? (
          <select id={`p-${name}`} name={name} data-auto>
            {options.map(([v, n]) => (
              <option value={v} selected={v === value}>
                {n}
              </option>
            ))}
          </select>
        ) : (
          <span>{options.find(([v]) => v === value)?.[1]}</span>
        )}
      </span>
      {can && (
        <noscript>
          <button type="submit">{t.save}</button>
        </noscript>
      )}
    </form>
  );
  const linked = (name: string, list: { key: string; title: string; state: IssueState }[]) =>
    list.length > 0 && (
      <div class="side-block wide">
        <h3>{name}</h3>
        <ul class="linked">
          {list.map((l) => (
            <LinkedIssue issue={l} remove={can && small("unlink", l.key, t.remove)} />
          ))}
        </ul>
      </div>
    );
  return send(
    c,
    <IssuePage c={c} title={`${key} ${i.title}`}>
      <div class="issue" id="live" data-v={version} data-issue={key} data-project={row.project}>
        <div class="issue-main">
          <div data-part="head">
            <p class="crumbs">
              <a href={`/issues${query({ project: trackers.length > 1 ? row.project : undefined })}`}>
                {trackers.length > 1 ? row.project : t.title}
              </a>{" "}
              <span>/</span> <span class="ikey">{key}</span>
              {i.parent_issue && (
                <span>
                  · {t.partOf}{" "}
                  <a href={`/issues/${i.parent_issue.key}`}>{`${i.parent_issue.key} ${i.parent_issue.title}`}</a>
                </span>
              )}
            </p>
            <h1>{i.title}</h1>
            {can && (
              <details class="edit" data-edit open={c.req.query("edit") === "1"}>
                <summary>{t.edit}</summary>
                <form method="post" action={act} data-send>
                  {csrf}
                  <input type="text" name="title" value={i.title} required maxlength={300} aria-label={t.issueTitle} />
                  <input type="hidden" name="title_was" value={i.title} />
                  <textarea name="base" hidden aria-hidden="true" tabindex={-1}>{`\n${i.body}`}</textarea>
                  <Writer
                    name="body"
                    project={row.project}
                    value={i.body}
                    label={t.description}
                    rows={12}
                    draft={`body:${key}`}
                    submit={
                      <>
                        <button type="submit" class="primary">
                          {t.save}
                        </button>
                        <button type="reset" class="quiet" data-close>
                          {t.cancel}
                        </button>
                      </>
                    }
                  />
                </form>
              </details>
            )}
          </div>
          <div data-part="ask" id="ask">
            {i.decision_since && (
              <section class="decide" style="margin:var(--space-4) 0 0">
                <h2>{viewer.role === "root" ? t.decide : t.decideOthers}</h2>
                <div class="decide-one alone">
                  <Asks
                    issue={i}
                    otherwise={<p class="muted small">{t.noQuestion}</p>}
                    render={render}
                    csrf={owner && viewer.csrf}
                  />
                </div>
              </section>
            )}
          </div>
          <section class="block" data-part="body" style="margin-top:var(--space-4)">
            {i.body.trim() ? <div class="md">{render(i.body, can)}</div> : <p class="muted small">{t.noDescription}</p>}
          </section>
          <div data-part="parts">
            {(i.parts_list.length > 0 || (can && !isClosed(i.state))) && (
              <section class="block">
                <h2>
                  <span>
                    {t.parts} {i.parts && <span class="muted">{`${i.parts.done}/${i.parts.total}`}</span>}
                  </span>
                  {can && !isClosed(i.state) && (
                    <a class="small" href={`/issues/new${query({ project: row.project, parent: key })}`}>
                      + {t.addPart}
                    </a>
                  )}
                </h2>
                <ul class="linked">
                  {i.parts_list.map((l) => (
                    <LinkedIssue issue={l} />
                  ))}
                </ul>
              </section>
            )}
          </div>
          <section class="block" data-part="refs">
            <h2>{t.belongs}</h2>
            <ul class="linked">
              {i.pulls.map((p) => (
                <li>
                  <PullBadge pull={p} long />
                  <a href={p.url} target="_blank" rel="noopener noreferrer">
                    {p.title ?? ""}
                  </a>
                  {can && small("remove_link", p.url, t.remove)}
                </li>
              ))}
              {refs.map((r) => (
                <li>
                  <span class="badge">{r.kind}</span>
                  <a
                    href={r.kind === "page" ? `/a/${r.page_id}` : r.url}
                    {...(r.kind === "page" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                  >
                    {r.title || shortAddress(r.url)}
                  </a>
                  {can && !(r.kind === "page" && r.named) && small("remove_link", r.url, t.remove)}
                </li>
              ))}
            </ul>
            {can && (
              <details class="pick">
                <summary>+ {t.addLink}</summary>
                <form method="post" action={act} data-send>
                  {csrf}
                  <input
                    type="text"
                    inputmode="url"
                    name="link"
                    required
                    placeholder="https://"
                    aria-label={t.address}
                  />
                  <input
                    type="text"
                    name="link_title"
                    maxlength={300}
                    placeholder={t.issueTitle}
                    aria-label={t.issueTitle}
                  />
                  <div>
                    <button type="submit">{t.add}</button>
                  </div>
                </form>
              </details>
            )}
          </section>
          <section class="block" data-part="talk" id="talk">
            <h2>{t.talk}</h2>
            <Talk
              c={c}
              issueKey={key}
              comments={i.comment_list}
              rows={i.comments_raw}
              events={i.events}
              names={names}
              keys={trackers.map((x) => x.key)}
              project={row.project}
              talks={talks}
            />
          </section>
          <div class="comment-box block">
            {talks ? (
              <form method="post" action={`${act}/comments`} class="comment-box" data-send data-clear>
                {csrf}
                <Writer
                  name="body"
                  project={row.project}
                  label={t.comment}
                  placeholder={t.commentPlaceholder}
                  draft={`comment:${key}`}
                  required
                  submit={
                    <button type="submit" class="primary">
                      {t.comment}
                    </button>
                  }
                />
              </form>
            ) : (
              <p class="muted small">{t.viewOnly}</p>
            )}
            {talks && !can && <p class="muted small">{t.readOnly}</p>}
          </div>
        </div>
        <aside class="issue-side" aria-label="Properties">
          <div class="props" data-part="props">
            {select(
              "state",
              t.state,
              i.state,
              ISSUE_STATES.map((s) => [s, STATE_NAMES[s]]),
              <StateIcon state={i.state} />,
            )}
            {select(
              "priority",
              t.priority,
              String(i.priority),
              t.priorities.map((p, k) => [String(k), p]),
              <PriorityIcon priority={i.priority} />,
            )}
            {(tracker.milestones.length > 0 || i.milestone) &&
              select("milestone", t.milestone, i.milestone ?? "", [
                ["", "—"],
                ...tracker.milestones
                  .filter((m) => !m.closed || m.name === i.milestone)
                  .map((m): [string, string] => [m.name, m.name]),
              ])}
            <div class="side-block">
              <h3>{t.labels}</h3>
              <div>
                {i.labels.map((l) => (
                  <a
                    class="lab"
                    href={`/issues${query({ project: trackers.length > 1 ? row.project : undefined, label: l })}`}
                    style="margin:0 4px 4px 0"
                  >
                    {l}
                  </a>
                ))}
                {!i.labels.length && !can && <span class="muted">{t.noLabels}</span>}
              </div>
              {can && (
                <form method="post" action={act} data-send>
                  {csrf}
                  <input type="hidden" name="set_labels" value="1" />
                  {i.labels.map((l) => (
                    <input type="hidden" name="had" value={l} />
                  ))}
                  <LabelPick
                    labels={tracker.labels}
                    chosen={i.labels}
                    submit={
                      <div>
                        <button type="submit">{t.save}</button>
                      </div>
                    }
                  />
                </form>
              )}
            </div>
          </div>
          <div class="relations" data-part="relations">
            {linked(t.blockedBy, i.blocked_by_list)}
            {linked(t.blocks, i.blocks)}
            {linked(t.related, i.related)}
            {linked(t.duplicateOf, i.duplicate_of)}
            {linked(t.duplicates, i.duplicates)}
            {can && (
              <details class="pick side-block wide">
                <summary>+ {t.linkIssue}</summary>
                <form method="post" action={act} data-send>
                  {csrf}
                  <select name="link_kind" aria-label={t.linkIssue}>
                    {Object.entries(t.linkKinds).map(([v, n]) => (
                      <option value={v}>{n}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    name="other"
                    required
                    placeholder={`${row.tracker_key}-…`}
                    aria-label="Issue"
                    list="issue-options"
                    autocomplete="off"
                    data-options={row.project}
                  />
                  <datalist id="issue-options"></datalist>
                  <div>
                    <button type="submit">{t.add}</button>
                  </div>
                </form>
              </details>
            )}
          </div>
          <div class="about" data-part="about">
            {i.branch && (
              <div class="side-block wide">
                <h3>{t.branch}</h3>
                <code>{i.branch}</code>{" "}
                <button type="button" class="quiet" data-copy={i.branch} data-copied={t.copied}>
                  {t.copy}
                </button>
              </div>
            )}
            {owner && !i.decision_since && !isClosed(i.state) && (
              <form method="post" action={act} data-send class="side-block wide">
                {csrf}
                <input type="hidden" name="waiting" value="1" />
                <button type="submit" class="quiet" style="margin-left:-8px">
                  {t.putOnTop}
                </button>
              </form>
            )}
            <div class="side-block wide meta-times">
              {t.created} <Time iso={i.created_at} /> · {i.by_agent ? `${i.author} (${t.agent})` : i.author}
              <br />
              {t.updated} <Time iso={i.updated_at} />
            </div>
            {owner && (
              <form
                method="post"
                action={`${act}/delete`}
                data-send
                data-confirm={t.deleteIssueSure(key)}
                class="side-block wide"
              >
                {csrf}
                <button type="submit" class="danger" style="margin-left:-8px">
                  {t.deleteIssue}
                </button>
              </form>
            )}
          </div>
        </aside>
      </div>
    </IssuePage>,
  );
});

interface Told {
  c: C;
  issueKey: string;
  comments: IssueCommentView[];
  rows: CommentRow[];
  events: IssueEventRow[];
  names: Names;
  /** The keys of the projects that the reader may see. */
  keys: string[];
  project: string;
  talks: boolean;
}

/** What happened to an issue and what was said about it, in the order of time; an answer stands under what it answers. */
function Talk(props: Told) {
  const viewer = props.c.get("viewer");
  const own = origin(props.c);
  const mine = new Set(props.rows.filter((m) => m.author_user === viewer.userId).map((m) => m.id));
  /** An issue or address of the history, as far as the reader may know of it. */
  const link = (target: string, title?: string): Child => {
    const key = /^([A-Z][A-Z0-9]*)-\d+$/.exec(target)?.[1];
    if (key) return props.keys.includes(key) ? <a href={`/issues/${target}`}>{target}</a> : t.anIssue;
    if (target.startsWith(`${own}/a/`)) {
      const id = target.slice(`${own}/a/`.length);
      const name = props.names.page(id);
      return name === undefined ? (
        viewer.role === "root" && title ? (
          `“${title}”`
        ) : (
          t.aPage
        )
      ) : (
        <a href={`/a/${id}`}>{name}</a>
      );
    }
    if (!/^https?:\/\//i.test(target)) return shortAddress(target);
    return (
      <a href={target} target="_blank" rel="noopener noreferrer" title={title}>
        {/\/(?:pull|commit)\//.test(target) ? shortAddress(target) : (title ?? shortAddress(target))}
      </a>
    );
  };
  const line = (e: IssueEventRow) => {
    const detail = e.detail ? (JSON.parse(e.detail) as Record<string, unknown>) : {};
    // What GitHub tells is by who did it there, whichever way the news came.
    const github = e.kind === "pull" || e.kind === "commit" || detail["by"] !== undefined;
    return (
      <li class="did">
        <span>
          <b>
            {github
              ? e.actor_name
              : authorOf({
                  author: e.actor_name,
                  agent_of: e.actor_user === null && e.actor_device ? (e.agent_of ?? null) : null,
                })}
          </b>{" "}
          {happened(e.kind, detail, link)}
          {e.kind === "body" && (
            <>
              {" "}
              (<a href={`/issues/${props.issueKey}/was/${e.id}`}>{t.before}</a>)
            </>
          )}{" "}
          · <Time iso={e.at} />
        </span>
      </li>
    );
  };
  const csrf = <CsrfField token={viewer.csrf} />;
  const said = (m: IssueCommentView): Child => {
    const replies = props.comments.filter((x) => x.reply_to === m.id);
    const act = `/issues/${props.issueKey}/comments`;
    return (
      <article class={`said${m.asks ? " asks" : ""}${m.answers ? " answers" : ""}`} id={`c-${m.id}`}>
        <header>
          <b>{authorOf(m)}</b>
          {m.asks && <span class={m.settled ? "badge" : "badge warn"}>{t.question}</span>}
          {m.answers && <span class="badge good">{t.decided}</span>}
          <a href={`#c-${m.id}`}>
            <Time iso={m.created_at} />
          </a>
          {m.via && <span class="muted">{t.via(m.via)}</span>}
          {m.edited_at && <span class="muted">{t.edited}</span>}
        </header>
        {m.asks && !m.settled ? (
          <p class="muted small" style="margin:0">
            <a href="#ask">{t.askedAbove}</a>
          </p>
        ) : (
          <>
            <div class="md">{props.names.render(m.body)}</div>
            {m.choices.length > 0 && (
              <ul class="offered">
                {m.choices.map((x) => (
                  <li>{x}</li>
                ))}
              </ul>
            )}
          </>
        )}
        {replies.length > 0 && <div class="answers-to">{replies.map(said)}</div>}
        {props.talks && (
          <footer>
            {!m.reply_to && (
              <details class="edit">
                <summary>{t.reply}</summary>
                <form method="post" action={act} data-send>
                  {csrf}
                  <input type="hidden" name="reply_to" value={m.id} />
                  <Writer
                    name="body"
                    project={props.project}
                    label={t.reply}
                    draft={`reply:${m.id}`}
                    required
                    rows={2}
                    submit={
                      <button type="submit" class="primary">
                        {t.reply}
                      </button>
                    }
                  />
                </form>
              </details>
            )}
            {mine.has(m.id) && (
              <details class="edit">
                <summary>{t.edit}</summary>
                <form method="post" action={`${act}/${m.id}`} data-send>
                  {csrf}
                  <Writer
                    name="body"
                    project={props.project}
                    value={m.body}
                    label={t.edit}
                    required
                    submit={
                      <button type="submit" class="primary">
                        {t.save}
                      </button>
                    }
                  />
                </form>
              </details>
            )}
            {(mine.has(m.id) || viewer.role === "root") && (
              <form method="post" action={`${act}/${m.id}/delete`} data-send data-confirm={t.deleteComment}>
                {csrf}
                <button type="submit" class="quiet">
                  {t.del}
                </button>
              </form>
            )}
          </footer>
        )}
      </article>
    );
  };
  const items = [
    ...props.events.map((e) => ({ at: e.at, event: e, comment: undefined })),
    ...props.comments
      .filter((m) => !m.reply_to || !props.comments.some((x) => x.id === m.reply_to))
      .map((m) => ({ at: m.created_at, event: undefined, comment: m })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: Child[] = [];
  for (let k = 0; k < items.length; ) {
    const { comment } = items[k]!;
    if (comment) {
      out.push(<li>{said(comment)}</li>);
      k++;
      continue;
    }
    let end = k;
    while (end < items.length && items[end]!.event) end++;
    const run = items.slice(k, end).map((x) => x.event!);
    // A long run of changes folds, but for its last two.
    const folded = run.length > 5 ? run.slice(0, -2) : [];
    if (folded.length) {
      out.push(
        <li>
          <details class="runs">
            <summary>{t.changes(folded.length)}</summary>
            <ul class="talk">{folded.map(line)}</ul>
          </details>
        </li>,
      );
    }
    out.push(...run.slice(folded.length).map(line));
    k = end;
  }
  return <ul class="talk">{out}</ul>;
}

/** Changes made beside an issue or in its text: whatever fields the form has. What was only shown in it, and left as it was, is no change. */
issuePages.post(KEY, ...writer, async (c) => {
  const issue = await issueToChange(c);
  const f = await fields(c);
  const other = f.one("other")?.trim().split(/\s/)[0];
  const kind = f.one("link_kind");
  const link = f.one("link")?.trim();
  const had = f.all("had");
  const labels = f.one("set_labels") ? f.all("labels").filter((l) => l.trim()) : undefined;
  const change: Record<string, unknown> = {
    title: f.one("title") === f.one("title_was") ? undefined : f.one("title"),
    body: f.one("body"),
    base: f.one("base"),
    state: f.one("state"),
    priority: f.one("priority"),
    milestone: f.one("milestone") === undefined ? undefined : f.one("milestone") || null,
    add_labels: labels?.filter((l) => !had.includes(l)),
    remove_labels: labels && had.filter((l) => !labels.includes(l)),
    unlink: f.one("unlink") ? [f.one("unlink")] : undefined,
    links: link ? [{ url: link, title: f.one("link_title") || undefined }] : undefined,
    remove_links: f.one("remove_link") ? [f.one("remove_link")] : undefined,
    waiting: f.one("waiting") ? true : undefined,
  };
  if (other && kind && kind in t.linkKinds)
    change[kind] = kind === "parent" || kind === "duplicate_of" ? other : [other];
  if (change["waiting"] && c.get("viewer").role !== "root")
    throw new IssueProblem(403, "not_owner", "Only the owner decides.");
  const { row } = await updateIssue(c.env.DB, origin(c), issue, checked(issueUpdateSchema, change), await me(c));
  return c.redirect(back(c, f.one("back"), keyOf(row)), 303);
});

/** Where a form sent from another page of the issues goes back to. */
function back(c: C, wanted: string | undefined, key: string): string {
  const next = wanted ? safeNext(wanted, origin(c)) : "";
  return next.startsWith("/issues") ? next : `/issues/${key}`;
}

issuePages.post(`${KEY}/box`, ...writer, async (c) => {
  const issue = await issueToChange(c);
  const f = await fields(c);
  if (
    !(await setBoxAt(
      c.env.DB,
      issue,
      { line: Number(f.one("line")), text: f.one("text") ?? "", done: f.one("done") === "1" },
      await me(c),
    ))
  ) {
    throw new IssueProblem(409, "no_box", "The description changed meanwhile. The page shows it as it is now.");
  }
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});

issuePages.post(`${KEY}/comments`, ...writer, async (c) => {
  const issue = await issueToChange(c, false);
  const f = await fields(c);
  const decides = f.one("decides") === "1";
  if (decides && c.get("viewer").role !== "root") throw new IssueProblem(403, "not_owner", "Only the owner decides.");
  const key = keyOf(issue);
  const [replyTo, asOf] = [f.one("reply_to") || undefined, f.one("as_of") || undefined];
  if (decides && f.one("settle")) {
    await nothingToDecide(c.env.DB, issue, replyTo, asOf, await me(c));
    return c.redirect(back(c, f.one("back"), key), 303);
  }
  const text = [decides ? f.one("choice")?.trim() : "", f.one("body")?.trim()].filter(Boolean).join("\n\n");
  if (!text && decides) throw new IssueProblem(400, "empty", "Pick a choice or write what you decided.");
  const id = await addIssueComment(
    c.env.DB,
    origin(c),
    issue,
    { body: checked(issueCommentBody, text), replyTo, settles: decides ? "decided" : undefined, asOf },
    await me(c),
  );
  return c.redirect(f.one("back") ? back(c, f.one("back"), key) : `/issues/${key}#c-${id}`, 303);
});

/** The comment a form is about, for who wrote it (and, to delete it, the owner). */
async function commentToChange(c: C, owner: boolean): Promise<{ issue: IssueRow; id: string }> {
  const issue = await issueToChange(c, false);
  const comment = await getIssueComment(c.env.DB, issue.id, c.req.param("id")!);
  const viewer = c.get("viewer");
  if (!comment) throw new IssueProblem(404, "not_found", "There is no such comment (any more).");
  if (comment.author_user !== viewer.userId && !(owner && viewer.role === "root"))
    throw new IssueProblem(403, "not_yours", "Only who wrote a comment can change it.");
  return { issue, id: comment.id };
}

issuePages.post(`${KEY}/comments/:id`, ...writer, async (c) => {
  const { issue, id } = await commentToChange(c, false);
  await editIssueComment(c.env.DB, origin(c), issue, id, checked(issueCommentBody, (await fields(c)).one("body")));
  return c.redirect(`/issues/${keyOf(issue)}#c-${id}`, 303);
});

issuePages.post(`${KEY}/comments/:id/delete`, ...writer, async (c) => {
  const { issue, id } = await commentToChange(c, true);
  await deleteIssueComment(c.env.DB, origin(c), issue, id, await me(c));
  return c.redirect(`/issues/${keyOf(issue)}`, 303);
});

issuePages.post(`${KEY}/delete`, ...ownerForm, async (c) => {
  const issue = await issueToChange(c);
  await trashIssue(c.env.DB, issue.id);
  await audit(c, "issue.trash", "issue", keyOf(issue));
  return c.redirect(`/issues${query({ project: issue.project })}`, 303);
});

/** What the description said before one rewrite, against what it said after. */
issuePages.get(`${KEY}/was/:event`, requireViewer(), async (c) => {
  const row = await theIssue(c, await accessFor(c.env.DB, c.get("viewer")));
  if (!row) return c.notFound();
  const { results } = await c.env.DB.prepare(
    "select * from issue_events where issue_id = ? and kind = 'body' order by at, rowid",
  )
    .bind(row.id)
    .all<IssueEventRow>();
  const at = results.findIndex((e) => e.id === c.req.param("event"));
  if (at < 0) return c.notFound();
  const was = (e: IssueEventRow) => (JSON.parse(e.detail!) as { was: string }).was;
  const before = was(results[at]!);
  const after = at + 1 < results.length ? was(results[at + 1]!) : row.body;
  const [a, b] = [before.split("\n"), after.split("\n")];
  const common = commonLines(a, b) ?? [];
  const lines: Child[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...common, [a.length, b.length] as [number, number]]) {
    while (i < x) lines.push(<div class="del">{a[i++]}</div>);
    while (j < y) lines.push(<div class="add">{b[j++]}</div>);
    if (x < a.length) lines.push(<div class="same">{a[x] || " "}</div>);
    [i, j] = [x + 1, y + 1];
  }
  const key = keyOf(row);
  return send(
    c,
    <IssuePage c={c} title={`${key} · ${t.before}`}>
      <style>{raw(DIFF_STYLES)}</style>
      <p class="crumbs">
        <a href={`/issues/${key}`}>← {`${key} ${row.title}`}</a>
      </p>
      <h1>{t.description}</h1>
      <p class="lead muted small">
        {results[at]!.actor_name} rewrote it <Time iso={results[at]!.at} />.
      </p>
      <div class="diff">{lines}</div>
      {(await canChange(c, row.project)) && before !== row.body && (
        <form method="post" action={`/issues/${key}`} style="margin-top:var(--space-4)">
          <CsrfField token={c.get("viewer").csrf} />
          <textarea name="body" hidden>{`\n${before}`}</textarea>
          <textarea name="base" hidden>{`\n${row.body}`}</textarea>
          <button type="submit">Put back what it said before</button>
        </form>
      )}
    </IssuePage>,
  );
});
