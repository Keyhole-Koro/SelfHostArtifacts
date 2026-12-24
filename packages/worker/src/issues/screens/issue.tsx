import { ISSUE_STATES, type IssueCommentView, type IssueState, isClosed, STATE_NAMES } from "@artifact/shared";
import { Hono } from "hono";
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { accessFor } from "../../access/access.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { commonLines } from "../../core/merge.ts";
import { DIFF_STYLES } from "../../ui/diff.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { type CommentRow, type IssueEventRow, issueDetail, keyOf, pulse, trackerSummaries } from "../store.ts";
import { authorOf, LinkedIssue, PriorityIcon, PullBadge, StateIcon, shortAddress, Writer } from "../ui.tsx";
import { happened, ISSUES } from "../words.tsx";
import { Asks } from "./asks.tsx";
import { LabelPick } from "./label-pick.tsx";
import { IssuePage, type Names, namesIn, query, send } from "./page.tsx";
import { type C, canChange, KEY, origin, theIssue } from "./request.ts";

export const issueScreen = new Hono<AppEnv>();

const t = ISSUES;
issueScreen.get(KEY, signedIn, async (c) => {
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

/** What the description said before one rewrite, against what it said after. */
issueScreen.get(`${KEY}/was/:event`, signedIn, async (c) => {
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
