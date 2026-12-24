import type { IssueCommentView } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { CsrfField, Time } from "../../ui/layout.tsx";
import type { HistoryRow } from "../detail.ts";
import { happened, ISSUES } from "../words.tsx";
import { shortAddress } from "./icons.tsx";
import type { Shown } from "./issue-shown.tsx";
import { mayWrite, origin } from "./request.ts";
import { Writer } from "./writer.tsx";

const t = ISSUES;

/** A run of changes longer than this folds, but for its last two. */
const RUN = 5;

/** What happened to an issue and what was said about it, in the order of time; an answer stands under what it answers. */
export function Talk(shown: Shown) {
  const { comment_list: comments } = shown.issue;
  const threads = comments.filter((one) => !comments.some((other) => other.id === one.reply_to));
  const items = [
    ...shown.history.map((event) => ({ at: event.at, event })),
    ...threads.map((comment) => ({ at: comment.created_at, comment })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: Child[] = [];
  let run: Child[] = [];
  const endRun = () => {
    const folded = run.length > RUN ? run.slice(0, -2) : [];
    if (folded.length)
      out.push(
        <li>
          <details class="runs">
            <summary>{t.changes(folded.length)}</summary>
            <ul class="talk">{folded}</ul>
          </details>
        </li>,
      );
    out.push(...run.slice(folded.length));
    run = [];
  };
  for (const item of items) {
    if ("event" in item) {
      run.push(<Happened {...shown} event={item.event} />);
      continue;
    }
    endRun();
    out.push(
      <li>
        <Comment {...shown} comment={item.comment} />
      </li>,
    );
  }
  endRun();
  return <ul class="talk">{out}</ul>;
}

/** An agent goes by the person whose agent it is. */
const nameOf = (author: string, agentOf: string | null): string =>
  agentOf ? `${agentOf}'s agent (${author})` : author;

/** A line of the history. */
function Happened(props: Shown & { event: HistoryRow }) {
  const { event } = props;
  const detail: Record<string, unknown> = event.detail ? JSON.parse(event.detail) : {};
  // What GitHub tells is by who did it there, whichever way the news came.
  const github = event.kind === "pull" || event.kind === "commit" || detail["by"] !== undefined;
  return (
    <li class="did">
      <span>
        <b>{nameOf(event.actor_name, github || event.actor_user ? null : event.agent_of)}</b>{" "}
        {happened(event.kind, detail, (target, title) => named(props, target, title))}
        {event.kind === "body" && (
          <>
            {" "}
            (<a href={`/issues/${props.issue.key}/was/${event.id}`}>{t.before}</a>)
          </>
        )}{" "}
        · <Time iso={event.at} />
      </span>
    </li>
  );
}

/** An issue or an address that the history names, as far as the reader may know of it. */
function named({ c, keys, names }: Shown, target: string, title?: string): Child {
  const key = /^([A-Z][A-Z0-9]*)-\d+$/.exec(target)?.[1];
  if (key) return keys.includes(key) ? <a href={`/issues/${target}`}>{target}</a> : t.anIssue;
  const pages = `${origin(c)}/a/`;
  if (target.startsWith(pages)) {
    const id = target.slice(pages.length);
    const name = names.page(id);
    if (name !== undefined) return <a href={`/a/${id}`}>{name}</a>;
    return c.var.viewer.role === "root" && title ? `“${title}”` : t.aPage;
  }
  if (!/^https?:\/\//i.test(target)) return shortAddress(target);
  return (
    <a href={target} target="_blank" rel="noopener noreferrer" title={title}>
      {/\/(?:pull|commit)\//.test(target) ? shortAddress(target) : (title ?? shortAddress(target))}
    </a>
  );
}

/** A comment, and under it the answers to it. */
function Comment(props: Shown & { comment: IssueCommentView }) {
  const { c, issue, names, comment } = props;
  const answers = issue.comment_list.filter((other) => other.reply_to === comment.id);
  return (
    <article class={`said${comment.asks ? " asks" : ""}${comment.answers ? " answers" : ""}`} id={`c-${comment.id}`}>
      <header>
        <b>{nameOf(comment.author, comment.agent_of)}</b>
        {comment.asks && <span class={comment.settled ? "badge" : "badge warn"}>{t.question}</span>}
        {comment.answers && <span class="badge good">{t.decided}</span>}
        <a href={`#c-${comment.id}`}>
          <Time iso={comment.created_at} />
        </a>
        {comment.via && <span class="muted">{t.via(comment.via)}</span>}
        {comment.edited_at && <span class="muted">{t.edited}</span>}
      </header>
      {comment.asks && !comment.settled ? (
        <p class="muted small" style="margin:0">
          <a href="#ask">{t.askedAbove}</a>
        </p>
      ) : (
        <>
          <div class="md">{names.render(comment.body)}</div>
          {comment.choices.length > 0 && (
            <ul class="offered">
              {comment.choices.map((choice) => (
                <li>{choice}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {answers.length > 0 && (
        <div class="answers-to">
          {answers.map((answer) => (
            <Comment {...props} comment={answer} />
          ))}
        </div>
      )}
      {mayWrite(c) && <WhatToDo {...props} />}
    </article>
  );
}

/** Below a comment: answer it, and change or delete one's own. */
function WhatToDo({ c, issue, own, comment }: Shown & { comment: IssueCommentView }) {
  const { viewer } = c.var;
  const csrf = <CsrfField token={viewer.csrf} />;
  const comments = `/issues/${issue.key}/comments`;
  const mine = own.has(comment.id);
  return (
    <footer>
      {!comment.reply_to && (
        <details class="edit">
          <summary>{t.reply}</summary>
          <form method="post" action={comments} data-send>
            {csrf}
            <input type="hidden" name="reply_to" value={comment.id} />
            <Writer
              name="body"
              project={issue.project}
              label={t.reply}
              draft={`reply:${comment.id}`}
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
      {mine && (
        <details class="edit">
          <summary>{t.edit}</summary>
          <form method="post" action={`${comments}/${comment.id}`} data-send>
            {csrf}
            <Writer
              name="body"
              project={issue.project}
              value={comment.body}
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
      {(mine || viewer.role === "root") && (
        <form method="post" action={`${comments}/${comment.id}/delete`} data-send data-confirm={t.deleteComment}>
          {csrf}
          <button type="submit" class="quiet">
            {t.del}
          </button>
        </form>
      )}
    </footer>
  );
}
