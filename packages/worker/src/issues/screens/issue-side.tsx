import { ISSUE_STATES, type IssueLinked, isClosed, STATE_NAMES } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { ISSUES } from "../words.tsx";
import { PriorityIcon, StateIcon } from "./icons.tsx";
import { LinkedIssue, type Shown, TakeOff } from "./issue-shown.tsx";
import { LabelPick } from "./label-pick.tsx";
import { isOwnerHere } from "./request.ts";

const t = ISSUES;

/** Beside an issue: where it stands, what it is linked with, and who wrote it. */
export const Side = (shown: Shown) => (
  <aside class="issue-side" aria-label="Properties">
    <Properties {...shown} />
    <Relations {...shown} />
    <About {...shown} />
  </aside>
);

function Properties(shown: Shown) {
  const { issue, tracker } = shown;
  const milestones = tracker.milestones.filter(({ name, closed_at }) => !closed_at || name === issue.milestone);
  return (
    <div class="props" data-part="props">
      <Select
        {...shown}
        name="state"
        label={t.state}
        value={issue.state}
        options={ISSUE_STATES.map((state) => [state, STATE_NAMES[state]])}
        icon={<StateIcon state={issue.state} />}
      />
      <Select
        {...shown}
        name="priority"
        label={t.priority}
        value={String(issue.priority)}
        options={t.priorities.map((name, priority) => [String(priority), name])}
        icon={<PriorityIcon priority={issue.priority} />}
      />
      {(tracker.milestones.length > 0 || issue.milestone) && (
        <Select
          {...shown}
          name="milestone"
          label={t.milestone}
          value={issue.milestone ?? ""}
          options={[["", "—"], ...milestones.map(({ name }): [string, string] => [name, name])]}
        />
      )}
      <Labels {...shown} />
    </div>
  );
}

/** One property: for who may change the issue a choice that is sent at once, for others its value. */
function Select(
  props: Shown & { name: string; label: string; value: string; options: [value: string, name: string][]; icon?: Child },
) {
  const { name, label, value, options, icon, can } = props;
  return (
    <form class="side-form" method="post" action={`/issues/${props.issue.key}`} data-send>
      <CsrfField token={props.c.var.viewer.csrf} />
      <label for={`p-${name}`}>{label}</label>
      <span class="with-icon">
        {icon}
        {can ? (
          <select id={`p-${name}`} name={name} data-auto>
            {options.map(([one, words]) => (
              <option value={one} selected={one === value}>
                {words}
              </option>
            ))}
          </select>
        ) : (
          <span>{options.find(([one]) => one === value)?.[1]}</span>
        )}
      </span>
      {can && (
        <noscript>
          <button type="submit">{t.save}</button>
        </noscript>
      )}
    </form>
  );
}

const Labels = ({ c, issue, tracker, list, can }: Shown) => (
  <div class="side-block">
    <h3>{t.labels}</h3>
    <div>
      {issue.labels.map((label) => (
        <a class="lab" href={list(label)} style="margin:0 4px 4px 0">
          {label}
        </a>
      ))}
      {!issue.labels.length && !can && <span class="muted">{t.noLabels}</span>}
    </div>
    {can && (
      <form method="post" action={`/issues/${issue.key}`} data-send>
        <CsrfField token={c.var.viewer.csrf} />
        <input type="hidden" name="set_labels" value="1" />
        {issue.labels.map((label) => (
          <input type="hidden" name="had" value={label} />
        ))}
        <LabelPick
          labels={tracker.labels}
          chosen={issue.labels}
          submit={
            <div>
              <button type="submit">{t.save}</button>
            </div>
          }
        />
      </form>
    )}
  </div>
);

/** The issues that it is linked with. */
function Relations(shown: Shown) {
  const { c, issue, tracker, can } = shown;
  const linked = (name: string, issues: IssueLinked[]) =>
    issues.length > 0 && (
      <div class="side-block wide">
        <h3>{name}</h3>
        <ul class="linked">
          {issues.map((other) => (
            <LinkedIssue issue={other}>{can && <TakeOff {...shown} field="unlink" value={other.key} />}</LinkedIssue>
          ))}
        </ul>
      </div>
    );
  return (
    <div class="relations" data-part="relations">
      {linked(t.blockedBy, issue.blocked_by_list)}
      {linked(t.blocks, issue.blocks)}
      {linked(t.related, issue.related)}
      {linked(t.duplicateOf, issue.duplicate_of)}
      {linked(t.duplicates, issue.duplicates)}
      {can && (
        <details class="pick side-block wide">
          <summary>+ {t.linkIssue}</summary>
          <form method="post" action={`/issues/${issue.key}`} data-send>
            <CsrfField token={c.var.viewer.csrf} />
            <select name="link_kind" aria-label={t.linkIssue}>
              {Object.entries(t.linkKinds).map(([kind, name]) => (
                <option value={kind}>{name}</option>
              ))}
            </select>
            <input
              type="text"
              name="other"
              required
              placeholder={`${tracker.key}-…`}
              aria-label="Issue"
              list="issue-options"
              autocomplete="off"
              data-options={issue.project}
            />
            <datalist id="issue-options"></datalist>
            <div>
              <button type="submit">{t.add}</button>
            </div>
          </form>
        </details>
      )}
    </div>
  );
}

/** Its branch, its author, and what only the owner does with it. */
function About({ c, issue }: Shown) {
  const { key, branch } = issue;
  const owner = isOwnerHere(c);
  const csrf = <CsrfField token={c.var.viewer.csrf} />;
  return (
    <div class="about" data-part="about">
      {branch && (
        <div class="side-block wide">
          <h3>{t.branch}</h3>
          <code>{branch}</code>{" "}
          <button type="button" class="quiet" data-copy={branch} data-copied={t.copied}>
            {t.copy}
          </button>
        </div>
      )}
      {owner && !issue.decision_since && !isClosed(issue.state) && (
        <form method="post" action={`/issues/${key}`} data-send class="side-block wide">
          {csrf}
          <input type="hidden" name="waiting" value="1" />
          <button type="submit" class="quiet" style="margin-left:-8px">
            {t.putOnTop}
          </button>
        </form>
      )}
      <div class="side-block wide meta-times">
        {t.created} <Time iso={issue.created_at} /> · {issue.by_agent ? `${issue.author} (${t.agent})` : issue.author}
        <br />
        {t.updated} <Time iso={issue.updated_at} />
      </div>
      {owner && (
        <form
          method="post"
          action={`/issues/${key}/delete`}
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
  );
}
