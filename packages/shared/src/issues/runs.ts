/**
 * How the name of a run of a GitHub workflow is read: "alert-check {env} {id} | {title}". The rest of the pattern has to
 * be there word for word, so a name of any other form is not read at all.
 */

/** `env` and `id` are one word each. The number of a run is shown with the first of them, in Markdown. */
const PARTS: Readonly<Record<string, string>> = {
  env: "(?<env>[A-Za-z0-9_-]{1,40})",
  id: "(?<id>\\S{1,200})",
  title: "(?<title>.+)",
};

const pieces = (pattern: string): string[] => pattern.split(/(\{\w+\})/).filter(Boolean);
const partOf = (piece: string): string | undefined => /^\{(\w+)\}$/.exec(piece)?.[1];

export const RUN_NAME_IS =
  "a run's name is told with {id} and, at its end, {title}, and with {env} if it has one, with something between them: alert-check {env} {id} | {title}";

/** Whether runs can be told apart by such a name, and an issue be named after it. */
export function isRunName(pattern: string): boolean {
  const all = pieces(pattern);
  const parts = all.map(partOf);
  const named = parts.filter((part) => part !== undefined);
  return (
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
}

/** What a run is called says this about it; undefined: it is not called so. */
export function runNamed(pattern: string, name: string): RunName | undefined {
  const reads = pieces(pattern).map((piece) => {
    const part = partOf(piece);
    return part ? PARTS[part]! : piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const { env, id, title } = new RegExp(`^${reads.join("")}$`).exec(name)?.groups ?? {};
  return id && title ? { env, id, title } : undefined;
}
