/** What the list and the board of issues are made of. */
import { type IssuePull, type IssueState, type IssueSummary, STATE_NAMES } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { Time } from "../../ui/layout.tsx";
import { ISSUES } from "../words.tsx";
import { PriorityIcon, PullBadge, SAID, StateIcon } from "./icons.tsx";

function Progress(props: { done: number; total: number; what: string }) {
  return (
    <span class="prog" title={`${props.done} of ${props.total} ${props.what}`}>
      <i style={`--p:${Math.round((100 * props.done) / Math.max(props.total, 1))}%`}></i>
      {props.done}/{props.total}
    </span>
  );
}

/** The pull requests a row has room for: those still open first, then the newest. */
const PULLS = 3;
const RANK = { open: 0, draft: 0, merged: 1, closed: 2 } as const;
const rank = (p: IssuePull) => (p.state ? RANK[p.state] : 1);

/** What hangs on an issue, in a row or on a card. */
function IssueMeta(props: { issue: IssueSummary }) {
  const i = props.issue;
  const pulls = i.pulls.length > PULLS ? [...i.pulls].reverse().sort((a, b) => rank(a) - rank(b)) : i.pulls;
  return (
    <span class="imeta">
      <PriorityIcon priority={i.priority} />
      {i.decision_since && <span class="waits">{ISSUES.waits}</span>}
      {i.blocked_by.length > 0 && (
        <span class="blocked" title={`Blocked by ${i.blocked_by.join(", ")}`}>
          blocked
        </span>
      )}
      {i.milestone && <span class="lab mile">{i.milestone}</span>}
      {i.labels.map((l) => (
        <span class="lab">{l}</span>
      ))}
      {i.parts && <Progress {...i.parts} what="parts done" />}
      {i.boxes && <Progress {...i.boxes} what="boxes ticked" />}
      {pulls.slice(0, PULLS).map((p) => (
        <PullBadge pull={p} />
      ))}
      {pulls.length > PULLS && <span title={ISSUES.morePulls(pulls.length - PULLS)}>+{pulls.length - PULLS}</span>}
      {i.comments > 0 && (
        <span class="said-n" title={ISSUES.commentsN(i.comments)}>
          {SAID}
          {i.comments}
        </span>
      )}
      <Time iso={i.closed_at ?? i.updated_at} />
    </span>
  );
}

/** The state's icon; for who may change it, a button that offers the states (issues/client.ts). */
function StateButton(props: { issue: Pick<IssueSummary, "key" | "state">; can: boolean }) {
  const name = STATE_NAMES[props.issue.state];
  if (!props.can) {
    return (
      <span class="st-btn" title={name}>
        <StateIcon state={props.issue.state} />
      </span>
    );
  }
  return (
    <button
      type="button"
      class="st-btn"
      data-state-of={props.issue.key}
      data-state={props.issue.state}
      title={name}
      aria-label={`${props.issue.key}: ${name}. Change`}
      aria-haspopup="menu"
    >
      <StateIcon state={props.issue.state} />
    </button>
  );
}

export function IssueRowItem(props: { issue: IssueSummary; can: boolean }) {
  const i = props.issue;
  return (
    <li class="irow">
      <StateButton issue={i} can={props.can} />
      <span class="ikey">{i.key}</span>
      <a class="ititle" href={`/issues/${i.key}`}>
        {i.title}
      </a>
      <IssueMeta issue={i} />
    </li>
  );
}

export function IssueCard(props: { issue: IssueSummary; can: boolean }) {
  const i = props.issue;
  return (
    <li class="card-issue" draggable={props.can} data-key={i.key}>
      <span class="top-line">
        <span class="ikey">{i.key}</span>
        <StateButton issue={i} can={props.can} />
      </span>
      <a class="ititle" href={`/issues/${i.key}`} draggable={false}>
        {i.title}
      </a>
      <IssueMeta issue={i} />
    </li>
  );
}

/** Issues in a state. With `fold`, folded or not as the reader left them (data-fold). */
export function IssueGroup(props: {
  state: IssueState;
  n: number;
  open: boolean;
  fold: boolean;
  add?: string;
  children?: Child;
}) {
  return (
    <details class="group" data-fold={props.fold ? `state-${props.state}` : undefined} open={props.open}>
      <summary>
        <StateIcon state={props.state} />
        {STATE_NAMES[props.state]} <span class="n">{props.n}</span>
        {props.add && (
          <a
            class="add"
            href={props.add}
            title={`${ISSUES.newIssue}: ${STATE_NAMES[props.state]}`}
            aria-label={`${ISSUES.newIssue}: ${STATE_NAMES[props.state]}`}
          >
            +
          </a>
        )}
      </summary>
      {props.children}
    </details>
  );
}
