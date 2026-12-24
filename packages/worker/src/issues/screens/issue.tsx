import { isClosed } from "@artifact/shared";
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { wholeIssue } from "../detail.ts";
import { pulse } from "../lists.ts";
import { keyOf } from "../rows.ts";
import { trackersInFull } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { Asks } from "./asks.tsx";
import { PullBadge, shortAddress } from "./icons.tsx";
import { LinkedIssue, type Shown, TakeOff } from "./issue-shown.tsx";
import { Side } from "./issue-side.tsx";
import { Talk } from "./issue-talk.tsx";
import { IssuePage, namesIn, query, send } from "./page.tsx";
import { isOwnerHere, KEY, mayWrite, theIssue } from "./request.ts";
import { Writer } from "./writer.tsx";

export const issueScreen = new Hono<AppEnv>();

const t = ISSUES;

issueScreen.get(KEY, signedIn, async (c) => {
  const { work } = c.var;
  const row = await theIssue(c);
  if (!row) return c.notFound();
  const key = keyOf(row);
  if (c.req.param("key") !== key) return c.redirect(`/issues/${key}`, 302);
  const [whole, version, trackers] = await Promise.all([wholeIssue(work, row), pulse(work), trackersInFull(work)]);
  const { issue, history } = whole;
  const tracker = trackers.find(({ project }) => project === row.project)!;
  const shown: Shown = {
    ...whole,
    c,
    tracker,
    keys: trackers.map((one) => one.key),
    names: await namesIn(c, [
      issue.body,
      ...issue.comment_list.map(({ body }) => body),
      ...history.map(({ detail }) => detail ?? ""),
    ]),
    list: (label) => `/issues${query({ project: trackers.length > 1 ? row.project : undefined, label })}`,
    can: mayWrite(c) && tracker.changeable,
  };
  return send(
    c,
    <IssuePage c={c} title={`${key} ${issue.title}`}>
      <div class="issue" id="live" data-v={version} data-issue={key} data-project={row.project}>
        <div class="issue-main">
          <Head {...shown} />
          <ToDecide {...shown} />
          <section class="block" data-part="body" style="margin-top:var(--space-4)">
            {issue.body.trim() ? (
              <div class="md">{shown.names.render(issue.body, shown.can)}</div>
            ) : (
              <p class="muted small">{t.noDescription}</p>
            )}
          </section>
          <Parts {...shown} />
          <Belongings {...shown} />
          <section class="block" data-part="talk" id="talk">
            <h2>{t.talk}</h2>
            <Talk {...shown} />
          </section>
          <NewComment {...shown} />
        </div>
        <Side {...shown} />
      </div>
    </IssuePage>,
  );
});

function Head({ c, issue, tracker, keys, list, can }: Shown) {
  const { key, title, body, parent_issue: parent } = issue;
  return (
    <div data-part="head">
      <p class="crumbs">
        <a href={list()}>{keys.length > 1 ? tracker.project : t.title}</a> <span>/</span>{" "}
        <span class="ikey">{key}</span>
        {parent && (
          <span>
            · {t.partOf} <a href={`/issues/${parent.key}`}>{`${parent.key} ${parent.title}`}</a>
          </span>
        )}
      </p>
      <h1>{title}</h1>
      {can && (
        <details class="edit" data-edit open={c.req.query("edit") === "1"}>
          <summary>{t.edit}</summary>
          <form method="post" action={`/issues/${key}`} data-send>
            <CsrfField token={c.var.viewer.csrf} />
            <input type="text" name="title" value={title} required maxlength={300} aria-label={t.issueTitle} />
            <input type="hidden" name="title_was" value={title} />
            {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: nothing that is hidden gets the focus */}
            <textarea name="base" hidden aria-hidden="true" tabindex={-1}>{`\n${body}`}</textarea>
            <Writer
              name="body"
              project={tracker.project}
              value={body}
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
  );
}

function ToDecide({ c, issue, names }: Shown) {
  const { viewer } = c.var;
  return (
    <div data-part="ask" id="ask">
      {issue.decision_since && (
        <section class="decide" style="margin:var(--space-4) 0 0">
          <h2>{viewer.role === "root" ? t.decide : t.decideOthers}</h2>
          <div class="decide-one alone">
            <Asks
              issue={issue}
              otherwise={<p class="muted small">{t.noQuestion}</p>}
              render={names.render}
              csrf={isOwnerHere(c) && viewer.csrf}
            />
          </div>
        </section>
      )}
    </div>
  );
}

/** The issues that are parts of it. */
function Parts({ issue, can }: Shown) {
  const { parts, parts_list: all } = issue;
  const canAdd = can && !isClosed(issue.state);
  return (
    <div data-part="parts">
      {(all.length > 0 || canAdd) && (
        <section class="block">
          <h2>
            <span>
              {t.parts} {parts && <span class="muted">{`${parts.done}/${parts.total}`}</span>}
            </span>
            {canAdd && (
              <a class="small" href={`/issues/new${query({ project: issue.project, parent: issue.key })}`}>
                + {t.addPart}
              </a>
            )}
          </h2>
          <ul class="linked">
            {all.map((part) => (
              <LinkedIssue issue={part} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Its pull requests, and the pages, commits and other addresses that belong to it. */
function Belongings(shown: Shown) {
  const { c, issue, refs, can } = shown;
  return (
    <section class="block" data-part="refs">
      <h2>{t.belongs}</h2>
      <ul class="linked">
        {issue.pulls.map((pull) => (
          <li>
            <PullBadge pull={pull} long />
            <a href={pull.url} target="_blank" rel="noopener noreferrer">
              {pull.title ?? ""}
            </a>
            {can && <TakeOff {...shown} field="remove_link" value={pull.url} />}
          </li>
        ))}
        {refs
          .filter(({ kind }) => kind !== "pull")
          .map(({ kind, url, title, page_id, named }) => (
            <li>
              <span class="badge">{kind}</span>
              {page_id ? (
                <a href={`/a/${page_id}`}>{title || shortAddress(url)}</a>
              ) : (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {title || shortAddress(url)}
                </a>
              )}
              {can && !(page_id && named) && <TakeOff {...shown} field="remove_link" value={url} />}
            </li>
          ))}
      </ul>
      {can && (
        <details class="pick">
          <summary>+ {t.addLink}</summary>
          <form method="post" action={`/issues/${issue.key}`} data-send>
            <CsrfField token={c.var.viewer.csrf} />
            <input type="text" inputmode="url" name="link" required placeholder="https://" aria-label={t.address} />
            <input type="text" name="link_title" maxlength={300} placeholder={t.issueTitle} aria-label={t.issueTitle} />
            <div>
              <button type="submit">{t.add}</button>
            </div>
          </form>
        </details>
      )}
    </section>
  );
}

const NewComment = ({ c, issue, can }: Shown) => (
  <div class="comment-box block">
    {mayWrite(c) ? (
      <form method="post" action={`/issues/${issue.key}/comments`} class="comment-box" data-send data-clear>
        <CsrfField token={c.var.viewer.csrf} />
        <Writer
          name="body"
          project={issue.project}
          label={t.comment}
          placeholder={t.commentPlaceholder}
          draft={`comment:${issue.key}`}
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
    {mayWrite(c) && !can && <p class="muted small">{t.readOnly}</p>}
  </div>
);
