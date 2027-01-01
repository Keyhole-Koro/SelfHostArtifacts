import { mayChangeQuery } from "../../access/access.ts";
import type { Queries, SomeAnswers } from "../../core/sql.ts";
import type { Work } from "../../core/work.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { type SprintRow, type Sprints, sprintsIn, sprintsQuery } from "../../sprints/store.ts";
import { type Html, raw } from "../../ui/html.ts";
import type { Screen } from "../../ui/screen.ts";
import type { WholeIssue } from "../detail.ts";
import { labelsInUse, type UsedLabel } from "../labels.ts";
import { type MilestoneName, milestonesToChoose } from "../milestones.ts";
import { type Person, receiversQuery } from "../receiving.ts";
import { type Taker, takersQuery } from "../reviewed.ts";
import { type IssueRow, keyOf } from "../rows.ts";
import { type NamedIssue, type NamedPage, type Titles, titleQueries, titlesFrom } from "../titles.ts";
import { type DeckRow, decksQuery } from "../work.ts";

/** An issue as one reader sees it on its own screen, and where they receive it (receive.ts). */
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
  /** For the owner: who can receive what is made for it, if there is anybody but them. */
  receivers: readonly Person[];
  /** The sprint of its project that runs, and the one that is planned. */
  sprints: Sprints;
  /** The reader is the owner, for whom questions wait. */
  isOwner: boolean;
  /** They have signed in with a passkey: whoever came by a link of their computer only looks. */
  mayWrite: boolean;
  /** They may also change the issue, and not only comment on it. */
  mayChange: boolean;
  /** What they are changing just now: "1", the title and the description, or the id of a comment. */
  editing: string | undefined;
}

/** What the database is asked about it besides the issue as a whole. */
export type ShownRows = [
  may: { may: number },
  ...[MilestoneName, UsedLabel, DeckRow, Taker, Person, SprintRow, NamedIssue, NamedPage],
];

export const shownQueries = (work: Work, row: IssueRow, whole: WholeIssue): Queries<ShownRows> => [
  mayChangeQuery(work.actor, row.project),
  milestonesToChoose(row.project, row.milestone),
  labelsInUse(row.project),
  decksQuery(work),
  takersQuery(work, row.project),
  receiversQuery(work, row.project),
  sprintsQuery(work, row.project),
  ...titleQueries(work, textsOf(whole), work.config.origins),
];

/** All that can name another issue or a page. */
const textsOf = ({ issue, comments, history }: WholeIssue): string[] => [
  issue.body,
  ...comments.map(({ body }) => body),
  ...history.map(({ detail }) => detail ?? ""),
];

export function shownFrom(
  answers: SomeAnswers<ShownRows>,
  { screen, row, whole, editing }: { screen: Screen; row: IssueRow; whole: WholeIssue; editing?: string | undefined },
): Shown {
  const [may, milestones = [], labels = [], decks = [], takers = [], receivers = [], sprints = [], issues, pages] =
    answers;
  const { viewer, origins } = screen;
  const titles = titlesFrom(issues, pages);
  const mayWrite = viewer.sessionKind === "full";
  return {
    ...whole,
    screen,
    row,
    key: keyOf(row),
    titles,
    render: (markdown, boxes = false) => raw(renderMarkdown(markdown, { origins, ...titles, boxes })),
    milestones: milestones.map(({ name }) => name),
    labels: labels.map(({ label }) => label),
    decks,
    takers,
    receivers,
    sprints: sprintsIn(sprints),
    isOwner: viewer.role === "root",
    mayWrite,
    mayChange: mayWrite && !!may?.[0]?.may,
    editing,
  };
}
