import type { Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import { blocksOf, differences, idsIn, linksOf, placeOf, written } from "./shape.ts";

/** An agent's own idea may count at once only this long after the last one that did. */
export const DAYS_BETWEEN_ADDITIONS = 7;

/** What a front has seen so far, for deciding on the next change. */
export interface Past {
  /** The hosts of all links that it ever had: the person has seen them. */
  hosts: readonly string[];
  /** The change that waits for the person's answer. */
  waiting?: number;
  /** An agent's own idea that counted at once: when, and whether it still bears the mark of something new. */
  added?: { at: string; marked: boolean };
  /** What the person did not want: its number, what it was about (`ideaOf`), and what they said. */
  turnedDown: readonly { n: number; idea: readonly string[]; answer?: string }[];
}

export type Consent =
  /** `marked`: the person did not ask for it, so it stands there as something new, with a button to take it away. */
  | { counts: "now"; marked: boolean }
  /** `instead`: the change that has been waiting until now, and does no longer. */
  | { counts: "after a yes"; because: string; instead?: number };

/**
 * Whether a change counts at once, or waits until the person says yes to it.
 *
 * What they asked for counts at once. What an agent thinks of by itself counts at once if nothing that they know moves:
 * one block at the end of a region in use, or one fact in the header or the footer, and not one after the other. All else
 * is shown to them beside the front as it is. A link to somewhere new always waits, because "they asked for it" is only
 * the agent's word.
 */
export function consentTo(
  change: { before: Shape; after: Shape; asked: boolean },
  past: Past,
  now: Date = new Date(),
): Consent {
  const { before, after, asked } = change;
  const strange = linksOf(after).filter((link) => !past.hosts.includes(link.host));
  if (asked) {
    if (!strange.length) return { counts: "now", marked: false };
    const instead = past.waiting === undefined ? {} : { instead: past.waiting };
    return { counts: "after a yes", because: leadsTo(strange), ...instead };
  }

  const idea = ideaOf(before, after);
  const again = past.turnedDown.find((no) => no.idea.some((part) => idea.includes(part)));
  if (again)
    throw new Refusal(
      409,
      "turned_down",
      `The user turned this down already (change ${again.n})${again.answer ? `: "${again.answer}"` : ""}. Leave it, unless they ask for it.`,
    );

  const early = past.added && daysBetween(past.added.at, now) < DAYS_BETWEEN_ADDITIONS;
  if (!strange.length && onlyAdds(before, after) && !past.added?.marked && !early)
    return { counts: "now", marked: true };

  if (past.waiting !== undefined)
    throw new Refusal(
      409,
      "one_at_a_time",
      `Change ${past.waiting} still waits for the user's answer, and one idea waits at a time. Leave yours, or take that one back (undo) and make one change of both.`,
    );
  return { counts: "after a yes", because: strange.length ? leadsTo(strange) : "it is an idea of yours" };
}

const leadsTo = (links: URL[]) =>
  `it leads to ${[...new Set(links.map((link) => link.host))].join(" and ")}, where this front never led before`;

/**
 * What a change is about, whatever its blocks are called: one text for each part of it. An idea that comes again under
 * another name has the same.
 */
export function ideaOf(before: Shape, after: Shape): string[] {
  return differences(before, after).map((part) => {
    const block = blocksOf(after).find(({ block }) => part === `block:${block.id}`)?.block;
    if (!block) return part; // Something goes, stands in another order, or is folded.
    const { id, title, ...says } = block as { id: string; title?: string };
    return written(says);
  });
}

/** Whether all that a change does is to put one thing where nothing else has to move for it. */
function onlyAdds(before: Shape, after: Shape): boolean {
  const [part, ...more] = differences(before, after);
  if (more.length || !part?.startsWith("block:")) return false;
  const id = part.slice("block:".length);
  const is = placeOf(after, id);
  const was = placeOf(before, id);
  if (!is) return false;
  const { region, block } = is;
  const outside = region === "header" || region === "footer";

  if (was) {
    // One more fact after those that stand there.
    if (!outside || was.region !== region || was.block.show !== "facts" || block.show !== "facts") return false;
    const [added, ...others] = block.items.toReversed();
    return !!added && written({ ...block, items: others.toReversed() }) === written(was.block);
  }
  if (idsIn(after, region).at(-1) !== id) return false;
  if (outside) return block.show === "facts" && block.items.length === 1;
  // What is picked at first narrows what the other blocks show.
  return idsIn(before, region).length > 0 && !(block.show === "pick" && block.start === "latest");
}

const daysBetween = (at: string, now: Date) => (now.getTime() - Date.parse(at)) / 864e5;
