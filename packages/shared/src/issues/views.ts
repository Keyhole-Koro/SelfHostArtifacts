/** What the site answers about issues. */
import type { Noted } from "../front-views.ts";
import type { Pull } from "./input.ts";
import type { IssueSprint } from "./sprints.ts";
import type { IssueState } from "./states.ts";
import type { WorkState } from "./work.ts";

export interface IssuePull {
  url: string;
  title: string | null;
  state: Pull["state"] | null;
  /** Merging it ends the issue. */
  closes: boolean;
}

/** Something that has to be decided. */
export interface IssueQuestion {
  /** The comment that asks it. */
  id: string;
  /** Who is asked: whoever receives the issue, by name. Null: the owner. An older site does not say. */
  to: string | null;
  body: string;
  choices: string[];
  /** The choice that whoever asks would take. */
  recommended: string | null;
  author: string;
  asked_at: string;
  /** Changes with its text: an answer names it. */
  as_of: string;
}

/** Something that only a person can tell of what was made, and what they said of it. */
export interface IssueTry {
  title: string;
  /** What it is like when all is well. */
  expect: string;
  /** On what, and where it begins. Null: on any, and it is not said. */
  device: string | null;
  url: string | null;
  /** Null: nobody has tried it yet. */
  result: "good" | "bad" | null;
  tried_at: string | null;
  tried_by: string | null;
  /** The comment that says what is not right. */
  comment: string | null;
}

/** A conversation with an agent that works on an issue, as its computer told it. */
export interface IssueWork {
  /** The name of the computer that told it. */
  computer: string;
  /** How its program names the conversation. Empty for whoever is not told. */
  session: string;
  /** Empty when it has none, and for whoever is not told. */
  name: string;
  agent: string | null;
  branch: string | null;
  /** Whoever reads a state that they do not know takes it for idle. */
  state: WorkState;
  /** When it was first told, and since when it is in this state. */
  since: string;
  state_since: string;
  /** When its computer last told of it. */
  updated_at: string;
  /** Nothing was heard of it for 13 hours: its computer sleeps or is off, and nobody knows how it stands. */
  stale: boolean;
  /** The computer that asks told it. */
  here: boolean;
  /** The origin of the Deck that told it, and the conversation in it. */
  deck: string | null;
  url: string | null;
}

/** The same in a list of those of all issues. */
export interface IssueWorkOf extends IssueWork {
  key: string;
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
  /**
   * When the owner reviewed it: from then on an agent may take it up without being told to (IssueNextResponse). Null: they
   * have not, or somebody has begun it. An older site does not say.
   */
  reviewed_at: string | null;
  /** Who looks at what was made, and receives it or gives it back; null: the owner. An older site does not say. */
  receiver: string | null;
  /** When they received it, and who did. In review, it only waits for its pull requests to be merged since then. */
  accepted_at: string | null;
  accepted_by: string | null;
  /** The sprint that it is in, and who does it there: a person by name, or null for an agent. An older site says neither. */
  sprint?: IssueSprint | null;
  doer?: string | null;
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
  /** What there is to try of what was made, how much of it was tried, and how much was not right. An older site does not say. */
  tries?: { total: number; tried: number; bad: number } | null;
  /** The conversations that work on it. A site older than 1.0 does not say. */
  work: IssueWork[];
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
  /** Written by whoever receives the issue in the owner's place: what they decide holds. An older site does not say. */
  by_receiver?: boolean;
  /** For a person's comment that came through their computer (not this site's pages): its name. */
  via: string | null;
  /** For an agent's comment: the person whose agent it is. */
  agent_of: string | null;
  body: string;
  /** It asks for a decision, what one can choose from, and whether that is settled. */
  asks: boolean;
  choices: string[];
  recommended: string | null;
  settled: boolean;
  /** Whoever was asked decided with it. */
  answers: boolean;
  /** An agent handed over with it what it had made. An older site does not say. */
  reports: boolean;
  /** Of a report: who else had looked at what was made by then, and what came of it. */
  checked?: string | null;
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
  /** What there is to try, in this order. An older site does not say. */
  try_list?: IssueTry[];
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

/** What a computer is given that asks for the next issue: one that the owner has reviewed, which is its work from now on. */
export interface IssueNextResponse {
  /** Null: there is none that can be begun. */
  issue: IssueDetail | null;
  /** The others that are reviewed and cannot be begun yet: they wait for the owner's answer, or for other issues. */
  waiting: IssueSummary[];
}

/** Of which projects a computer takes up reviewed issues by itself. Null: of none. */
export interface IssueTakesResponse {
  computer: string;
  projects: string[] | null;
}

export interface IssueListResponse extends Noted {
  issues: IssueSummary[];
  /** How many there are in each state, with the same filters but for the state. */
  counts: Record<IssueState, number>;
  /** More than `limit` match. */
  more: boolean;
}

/** What a report of one conversation answers: all that work on the issue now. */
export interface IssueWorkResponse {
  key: string;
  work: IssueWork[];
  notes: string[];
}

/** All conversations that work on issues, and the value of the pulse that goes with them. */
export interface IssueWorkList {
  w: string;
  work: IssueWorkOf[];
}

/**
 * What a report of all of a computer's conversations answers, with those that were left out and why: the issue is not
 * there, it is of another project than the conversation, the computer has too many, or what was told of the conversation
 * is of the wrong form (`bad_request`, and `bad_state` for its state), with what is wrong in `message`.
 */
export interface IssueWorkAllResponse extends IssueWorkList {
  skipped: {
    key: string;
    session: string;
    code: "not_found" | "other_project" | "too_many" | "bad_request" | "bad_state";
    message?: string;
  }[];
}

/** What changes when an issue does (`v`), and when what is shown of the conversations on issues does (`w`). */
export interface IssuePulse {
  v: string;
  w: string;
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

/** The runs of a workflow that make issues, and what the owner is asked about each. */
export interface RunRuleSummary {
  id: string;
  project: string;
  /** The repository (my-org/app), and the file of the workflow in it. */
  source: string;
  workflow: string;
  /** How the name of a run is read (runNamed). */
  run_name: string;
  /** The same of one that says that an earlier one is over. Null: none does. */
  over_name: string | null;
  /** The same of one that says how far it is with an earlier one. Null: none does, and the end of a run asks. */
  step_name: string | null;
  /** A place in PRIORITY_NAMES. */
  priority: number;
  labels: string[];
  question: string;
  choices: string[];
  /** The page that a run of `workflow` may write about each: what it is called, and where its links may lead. */
  page: { title: string; workflow: string; hosts: string[] } | null;
  /** Where the owner says yes. Null: they did. */
  approve_url: string | null;
}

/** What a run hears that has sent a page: the key of the issue that it stands with, and where it is. */
export interface RunPagePublished {
  issue: string;
  url: string;
  version: number;
}
