import type { Html } from "../../ui/html.ts";
import type { Screen } from "../../ui/screen.ts";
import type { WholeIssue } from "../detail.ts";
import type { Taker } from "../reviewed.ts";
import type { IssueRow } from "../rows.ts";
import type { Titles } from "../titles.ts";
import type { DeckRow } from "../work.ts";

/** An issue as one reader sees it on its own screen. */
export interface Shown extends WholeIssue {
  screen: Screen;
  row: IssueRow;
  key: string;
  /** The issues and pages that its texts and its history name, as far as the reader may see them. */
  titles: Titles;
  /** Draws a text with those names. `boxes`: what is to be done in it can be ticked. */
  render(markdown: string, boxes?: boolean): Html;
  /** The names of the milestones that it can be put in, and the labels that its project uses, the most used first. */
  milestones: readonly string[];
  labels: readonly string[];
  /** For the owner: the computers in whose Deck a conversation on it can begin. */
  decks: readonly DeckRow[];
  /** For the owner: the computers that take up what is reviewed in its project by themselves. */
  takers: readonly Taker[];
  /** The reader is the owner, for whom questions wait. */
  isOwner: boolean;
  /** They have signed in with a passkey: whoever came by a link of their computer only looks. */
  mayWrite: boolean;
  /** They may also change the issue, and not only comment on it. */
  mayChange: boolean;
  /** What they are changing just now: "1", the title and the description, or the id of a comment. */
  editing: string | undefined;
}
