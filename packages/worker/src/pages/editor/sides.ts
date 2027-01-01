/** What becomes of the lines that both have changed, once somebody has said what stays. */
import type { Part } from "../../core/merge.ts";

export type Choice = "mine" | "theirs" | "both";

export const hasWords = (lines: readonly string[]): boolean => lines.some((line) => line.trim());

/** Lines that go on with the one before them: an item of a list, a row of a table. */
const GOES_ON = /^\s*(?:[-+*]\s|\d{1,9}[.)]\s|\|)/;

/** The lines that stay. Of both, each stays a paragraph of its own, except in code. */
export function chosenLines(part: Part, choice: Choice = "both", isCode = false): string[] {
  if (Array.isArray(part)) return part;
  const { mine, theirs } = part;
  if (choice !== "both") return part[choice];
  if (!hasWords(mine) || !hasWords(theirs)) return hasWords(mine) ? mine : theirs;
  if (isCode) return [...mine, ...theirs];
  const [end, start] = [mine.at(-1)!, theirs[0]!];
  const isApart = !end.trim() || !start.trim() || (GOES_ON.test(end) && GOES_ON.test(start));
  return [...mine, ...(isApart ? [] : [""]), ...theirs];
}
