/** Task boxes in the description of an issue. */
import { setBoxes, taskBoxes, withBox } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import type { IssueRow } from "./rows.ts";
import { indexIssue } from "./search.ts";
import { changing, tell } from "./writing.ts";

/** A description, with its boxes counted as the row of an issue keeps them. */
export function withCount(body: string): { body: string; boxes: number; boxes_done: number } {
  const boxes = taskBoxes(body);
  return { body, boxes: boxes.length, boxes_done: boxes.filter((box) => box.done).length };
}

/** The text with the boxes ticked and cleared that say this. One that it does not have, or has twice, is refused. */
export function tick(body: string, check: string[], uncheck: string[]): string {
  const checked = setBoxes(body, check, true);
  const cleared = setBoxes(checked.md, uncheck, false);
  const problems = [...checked.problems, ...cleared.problems];
  if (problems.length) throw new Refusal(400, "no_box", `${problems.join("; ")}.`);
  return cleared.md;
}

/** Ticks one box where somebody saw it: at a line, with a text. */
export const setBoxAt = (
  work: Work,
  issue: IssueRow,
  seen: { line: number; text: string; done: boolean },
): Promise<void> =>
  changing(work, issue, async (change) => {
    const { body } = change.issue;
    const same = taskBoxes(body).filter((box) => box.text === seen.text);
    const box = same.find((box) => box.line === seen.line) ?? (same.length === 1 ? same[0] : undefined);
    if (!box) throw new Refusal(409, "no_box", "The description changed meanwhile. The page shows it as it is now.");
    if (box.done === seen.done) return;
    const lines = body.split("\n");
    lines[box.line] = withBox(lines[box.line]!, seen.done);
    const now = withCount(lines.join("\n"));
    Object.assign(change.fields, now);
    const [done, cleared] = seen.done ? [[box.text], []] : [[], [box.text]];
    tell(change, "boxes", { done, cleared, of: [now.boxes_done, now.boxes] });
    change.statements.push(...indexIssue(issue.id));
  });
