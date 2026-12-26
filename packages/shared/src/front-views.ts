/** What the site answers agents about the front of a project. */
import type { Shape } from "./front.ts";
import type { FrontStep } from "./front-input.ts";

/** What an answer about something else in a project says besides. */
export interface Noted {
  /** A line for the agent: that the owner left a wish for the project's front, or a hint. An older site has none. */
  note?: string;
}

/** How much there is in a project: pages, open issues, and those of them that wait for the owner. */
export interface FrontCounts {
  pages: number;
  issues: number;
  waiting: number;
}

/** The standard fronts, one of which a project begins with, and what agents are told that each is for. */
export const STANDARD_IS_FOR = { work: "work", read: "reading", log: "a log" } as const;

/** A line of the history. */
export interface FrontChangeSummary {
  change: number;
  /** `lapsed`: nobody answered while it waited. `looked`: somebody found that nothing needs to change. */
  state: "counts" | "waits" | "turned_down" | "lapsed" | "withdrawn" | "looked";
  what: string;
  why?: string;
  /** The words of the user, if they asked for it. */
  asked?: string;
  /** What they said to it on the site. */
  answer?: string;
  /** The change that it takes back. */
  undoes?: number;
  by: string;
  /** Else it was the owner, by hand. */
  by_agent: boolean;
  at: string;
}

/** GET /api/v1/fronts?project= */
export interface FrontResponse {
  project: string;
  url: string;
  /** What the project is about, in the owner's words. */
  about?: string;
  /** The change in force, on which the next one is based; 0 while the standard front stands. */
  change: number;
  /** The standard front that it began with. */
  standard: keyof typeof STANDARD_IS_FOR;
  now: FrontCounts;
  at_last_change: FrontCounts | null;
  shape: Shape;
  /** What does not hold any more in it. */
  wrong?: string[];
  /** What to think about, and the steps that lead there. */
  hint?: { say: string; steps: FrontStep[] };
  /** What each block shows now, in the order in which they stand: "centre.work: 12 issues, the first 10 of them". */
  shows: string[];
  /** What the owner left on the site for the next agent. */
  wishes: { wish: number; text: string; since: string }[];
  /** The newest first. */
  history: FrontChangeSummary[];
  /** How to judge a front, and how to change it. */
  guide: string;
}

/** POST /api/v1/fronts */
export interface FrontChangeResponse {
  project: string;
  /** Where the user looks at it, and says yes to what waits. */
  url: string;
  /** Its number. */
  change: number;
  /** The change that is in force now: the `base` of the next one. */
  base: number;
  became: "counts" | "waits" | "withdrawn" | "noted";
  /** It counts though nobody asked for it, so it is marked as new there, with a button that takes it away. */
  marked?: boolean;
  /** Why it waits. */
  because?: string;
  /** What waited until now, and does no longer, as this one takes its place. */
  withdrew?: { change: number; what: string };
  /** One sentence for each part that is another one than before. */
  changed: string[];
  /** Parts that taking a change back leaves as they are, since somebody changed them again. */
  stays?: string[];
  /** What each block shows with it. */
  shows: string[];
}
