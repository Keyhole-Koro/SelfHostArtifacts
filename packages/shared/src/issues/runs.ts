/**
 * How the name of a run of a GitHub workflow is read: "alert-check {env} {id} | {title}". The rest of the pattern has to
 * be there word for word, so a name of any other form is not read at all.
 */

/**
 * What a run can say of an earlier one, by which its issue is known: it goes on by itself, it is the owner's turn, or it
 * cannot go on and the owner is asked.
 */
export const RUN_STEPS = ["on", "turn", "stuck"] as const;
export type RunStep = (typeof RUN_STEPS)[number];

/** `env` and `id` are one word each. The number of a run is shown with the first of them, in Markdown. */
const PARTS: Readonly<Record<string, string>> = {
  env: "(?<env>[A-Za-z0-9_-]{1,40})",
  id: "(?<id>\\S{1,200})",
  is: `(?<is>${RUN_STEPS.join("|")})`,
  pull: "(?<pull>[1-9]\\d{0,8}|-)",
  title: "(?<title>.+)",
};
/** These two only stand in the name of a run that says how far it is. */
const OF_STEPS = ["is", "pull"];

const pieces = (pattern: string): string[] => pattern.split(/(\{\w+\})/).filter(Boolean);
const partOf = (piece: string): string | undefined => /^\{(\w+)\}$/.exec(piece)?.[1];

export const RUN_NAME_IS =
  "a run's name is told with {id} and, at its end, {title}, and with {env} if it has one, with something between them: alert-check {env} {id} | {title}";

export const STEP_NAME_IS = `${RUN_NAME_IS}; one that says how far it is has {is} too (${RUN_STEPS.join(", ")}), and {pull} if a pull request belongs to it (its number, or -): alert-step {is} {id} {pull} | {title}`;

/** Whether runs can be told apart by such a name, and an issue be named after it. `steps`: they say how far it is. */
export function isRunName(pattern: string, { steps = false } = {}): boolean {
  const all = pieces(pattern);
  const parts = all.map(partOf);
  const named = parts.filter((part) => part !== undefined);
  return (
    (steps ? named.includes("is") : !named.some((part) => OF_STEPS.includes(part))) &&
    named.every((part) => Object.hasOwn(PARTS, part)) &&
    new Set(named).size === named.length &&
    named.includes("id") &&
    parts.at(-1) === "title" &&
    !parts.some((part, i) => part && parts[i + 1])
  );
}

export interface RunName {
  env: string | undefined;
  id: string;
  title: string;
  /** How far it is, and the number of the pull request that it is about, where the name has them. */
  is?: RunStep;
  pull?: number;
}

/** What a run is called says this about it; undefined: it is not called so. */
export function runNamed(pattern: string, name: string): RunName | undefined {
  const reads = pieces(pattern).map((piece) => {
    const part = partOf(piece);
    return part ? PARTS[part]! : piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const { env, id, title, is, pull } = new RegExp(`^${reads.join("")}$`).exec(name)?.groups ?? {};
  if (!id || !title) return undefined;
  return { env, id, title, ...(is && { is: is as RunStep }), ...(pull && pull !== "-" && { pull: Number(pull) }) };
}
