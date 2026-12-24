/** What the parts of an issue's page have in common. */
import { type IssueLinked, isClosed, STATE_NAMES } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { CsrfField } from "../../ui/layout.tsx";
import type { WholeIssue } from "../detail.ts";
import type { Tracker } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { StateIcon } from "./icons.tsx";
import type { Names } from "./page.tsx";
import type { C } from "./request.ts";

/** An issue as one reader sees it. */
export interface Shown extends WholeIssue {
  c: C;
  tracker: Tracker;
  /** The keys of all projects whose issues the reader may see. */
  keys: string[];
  /** The issues and pages that its texts and its history name. */
  names: Names;
  /** The address of the list that it is in, or of those there that have a label. */
  list: (label?: string) => string;
  /** The reader may change it here, and not only comment on it. */
  can: boolean;
}

/** Another issue, in a short list of this one's page. */
export const LinkedIssue = ({ issue, children }: { issue: IssueLinked; children?: Child }) => (
  <li class={isClosed(issue.state) ? "closed" : undefined}>
    <span title={STATE_NAMES[issue.state]}>
      <StateIcon state={issue.state} />
    </span>
    <a href={`/issues/${issue.key}`}>
      <span class="ikey">{issue.key}</span> {issue.title}
    </a>
    {children}
  </li>
);

/** Takes something off the issue: a link to another one (`unlink`) or an address (`remove_link`). */
export const TakeOff = ({ c, issue, field, value }: Shown & { field: "unlink" | "remove_link"; value: string }) => (
  <form method="post" action={`/issues/${issue.key}`} data-send>
    <CsrfField token={c.var.viewer.csrf} />
    <input type="hidden" name={field} value={value} />
    <button type="submit" class="x" title={ISSUES.remove} aria-label={`${ISSUES.remove}: ${value}`}>
      ×
    </button>
  </form>
);
