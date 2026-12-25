import type { Shape } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import { ideaOf, onlyAdds, overlap, type Part } from "./ideas.ts";
import { factsOn, newPlaces } from "./shape.ts";

/** An agent's own idea may count at once only this long after the last one that did, whatever became of that one. */
export const DAYS_BETWEEN_ADDITIONS = 7;

/** What a front has seen so far, for deciding on the next change. */
export interface Past {
  /** The change that waits for the owner's answer, and whether they are said to have asked for it. */
  waiting?: { n: number; asked: boolean };
  /** What an agent last added by itself: when, and whether it still bears the mark of something new. */
  added?: { at: string; marked: boolean };
  /** What the owner did not want: its number, what it was about, and what they said. */
  turnedDown: readonly { n: number; idea: readonly Part[]; answer?: string }[];
  /** What stood on the front until a change took it off, whoever made that one. */
  takenOff: readonly { n: number; idea: readonly Part[] }[];
}

/** Whose idea a change is. That they `asked` for it is the agent's word; what they `wrote` on the site is their own. */
export type Whose = "agent" | "asked" | "wrote";

export type Consent =
  /** `marked`: the owner did not ask for it, so it stands there as something new, with a button to take it away. */
  | { counts: "now"; marked: boolean }
  /** `instead`: the change that has been waiting until now, and does no longer. */
  | { counts: "after a yes"; because: string; instead?: number };

/**
 * Whether a change counts at once, or waits until the owner says yes to it.
 *
 * What they asked for counts at once. What an agent thinks of by itself counts at once if nothing that they know moves
 * (`onlyAdds`), if it was not there before, and not one after the other. All else is shown to them beside the front as it
 * is, one change at a time. A link to somewhere new always waits, as "they asked for it" is only the agent's word. That is
 * also why what they turned down on the site comes again only when they write so there.
 */
export function consentTo(
  { before, after, whose }: { before: Shape; after: Shape; whose: Whose },
  past: Past,
  now: Date = new Date(),
): Consent {
  const { waiting, turnedDown } = past;
  const idea = ideaOf(before, after);
  const no = turnedDown.find((no) => overlap(no.idea, idea));
  if (no && whose !== "wrote")
    throw new Refusal(
      409,
      "turned_down",
      `The user turned this down on the site (change ${no.n})${no.answer ? `: "${no.answer}"` : ""}. Leave it. If they want it after all, they can write that on the site, under "Change this screen"; then answer that sentence (wish).`,
    );

  const because =
    whereItLeads(before, after) ?? (whose === "agent" ? whyNotAtOnce(before, after, past, now) : undefined);
  if (!because) return { counts: "now", marked: whose === "agent" };

  if (waiting && (waiting.asked || whose === "agent"))
    throw new Refusal(
      409,
      "one_at_a_time",
      `Change ${waiting.n} still waits for the user's answer, and one waits at a time. Leave yours, or take that one back (undo) and make one change of both.`,
    );
  return { counts: "after a yes", because, ...(waiting ? { instead: waiting.n } : {}) };
}

/** Why the owner has to say yes to what nobody asked for. */
function whyNotAtOnce(before: Shape, after: Shape, { added, takenOff }: Past, now: Date): string | undefined {
  const idea = ideaOf(before, after);
  const off = takenOff.find((change) => overlap(change.idea, idea));
  if (off) return `it brings back what change ${off.n} took off`;
  if (!onlyAdds(before, after)) return "it is more than one small addition";
  if (added?.marked) return "the last addition by an agent is still new to them";
  if (added && daysBetween(added.at, now) < DAYS_BETWEEN_ADDITIONS)
    return `the last addition by an agent was less than ${DAYS_BETWEEN_ADDITIONS} days ago`;
  return undefined;
}

/** Why they have to say yes even to what they are said to have asked for. */
function whereItLeads(before: Shape, after: Shape): string | undefined {
  const hosts = new Set(newPlaces(before, factsOn(after)).map(({ host }) => host));
  return hosts.size ? `it leads to ${[...hosts].join(" and ")}, where this front does not lead yet` : undefined;
}

const daysBetween = (at: string, now: Date) => (now.getTime() - Date.parse(at)) / 864e5;
