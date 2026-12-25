import type { ChangeRow } from "./store.ts";

/** Who arranges blocks makes many small changes. As long as there is no longer break between them, they are one. */
const BREAK = 30 * 60_000;

/** The lines of the history, the newest first: every change, but of those that belong together only the last. */
export const linesOf = (changes: readonly ChangeRow[]): ChangeRow[] =>
  changes.filter((change, i) => !i || !together(change, changes[i - 1]!));

const together = (one: ChangeRow, next: ChangeRow): boolean =>
  byHand(one) &&
  byHand(next) &&
  one.author_user === next.author_user &&
  one.what === next.what &&
  Date.parse(next.created_at) - Date.parse(one.created_at) < BREAK;

const byHand = ({ author_user, state, undoes }: ChangeRow) => !!author_user && state === "counts" && undoes === null;
