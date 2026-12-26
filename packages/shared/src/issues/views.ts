/** What the site answers about issues. */
import type { Noted } from "../front-views.ts";
import type { Pull } from "./input.ts";
import type { IssueState } from "./states.ts";

export interface IssuePull {
  url: string;
  title: string | null;
  state: Pull["state"] | null;
  /** Merging it ends the issue. */
  closes: boolean;
}

/** Something the owner has to decide. */
export interface IssueQuestion {
  /** The comment that asks it. */
  id: string;
  body: string;
  choices: string[];
  /** The choice that whoever asks would take. */
  recommended: string | null;
  author: string;
  asked_at: string;
  /** Changes with its text: an answer names it. */
  as_of: string;
}

export interface IssueSummary {
  key: string;
  url: string;
  project: string;
  title: string;
  state: IssueState;
  /** 1 urgent … 4 low, 0 none. */
  priority: number;
  labels: string[];
  /** Since when it waits for the owner's decision, and what is asked: none when they put it on top themselves. */
  decision_since: string | null;
  questions: IssueQuestion[];
  milestone: string | null;
  parent: string | null;
  branch: string | null;
  /** The issues that have to be done first and are not. */
  blocked_by: string[];
  pulls: IssuePull[];
  /** Task boxes in the description. */
  boxes: { done: number; total: number } | null;
  /** The issues it is made of. */
  parts: { done: number; total: number } | null;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface IssueLinked {
  key: string;
  url: string;
  title: string;
  state: IssueState;
}

export interface IssueCommentView {
  id: string;
  reply_to: string | null;
  author: string;
  /** Written by an agent, not a person. */
  by_agent: boolean;
  /** Written by the owner of the site. */
  by_owner: boolean;
  /** For a person's comment that came through their computer (not this site's pages): its name. */
  via: string | null;
  /** For an agent's comment: the person whose agent it is. */
  agent_of: string | null;
  body: string;
  /** It asks the owner to decide something, what they can choose from, and whether that is settled. */
  asks: boolean;
  choices: string[];
  recommended: string | null;
  settled: boolean;
  /** The owner decided with it. */
  answers: boolean;
  created_at: string;
  edited_at: string | null;
}

export interface IssueDetail extends IssueSummary {
  body: string;
  /** Who made it, told as for a comment. Older sites do not say whether that was the owner. */
  author: string;
  by_agent: boolean;
  by_owner?: boolean;
  agent_of?: string | null;
  started_at: string | null;
  parent_issue: IssueLinked | null;
  parts_list: IssueLinked[];
  blocks: IssueLinked[];
  blocked_by_list: IssueLinked[];
  related: IssueLinked[];
  duplicate_of: IssueLinked[];
  duplicates: IssueLinked[];
  /** Pages of this site, and other addresses, that belong to it. */
  links: { url: string; title: string | null; kind: "commit" | "page" | "link" }[];
  comment_list: IssueCommentView[];
}

/** What a change answers: the issue as it stands now, and what else there is to say about the change. */
export interface IssueChangeResponse extends Noted {
  issue: IssueSummary;
  notes: string[];
}

/** What a new comment answers: where it is, and the issue as it stands with it. */
export interface IssueCommentResponse extends Noted {
  id: string;
  url: string;
  issue: IssueSummary;
}

export interface IssueListResponse extends Noted {
  issues: IssueSummary[];
  /** How many there are in each state, with the same filters but for the state. */
  counts: Record<IssueState, number>;
  /** More than `limit` match. */
  more: boolean;
}

export interface TrackerSummary {
  project: string;
  key: string;
  url: string;
  open: number;
  /** How many of them wait for the owner's decision. */
  deciding: number;
  milestones: { name: string; due: string | null; closed: boolean; done: number; total: number }[];
  labels: string[];
}

/** Where GitHub tells the site what happens to pull requests, and whose issues that moves. */
export interface HookSummary {
  id: string;
  /** A repository (my-org/app), or whose repositories (my-org). */
  source: string;
  /** Null: every project's. */
  project: string | null;
  /** What GitHub's webhook is given as its address. */
  url: string;
  /** Where the owner says yes. Null: they did. */
  approve_url: string | null;
  /** What GitHub signs with: only for the computer that asked, once the owner said yes. */
  secret?: string;
  /** The last thing that GitHub sent, and what came of it. */
  last_at: string | null;
  last_result: string | null;
}
