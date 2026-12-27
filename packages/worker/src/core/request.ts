import type { Context } from "hono";
import type { z } from "zod";
import { Refusal } from "./refusal.ts";

type Asked = Pick<Context, "req">;

/** The JSON body of a request, if it is what `schema` says. Else it is refused, in `message` or the schema's words. */
export async function jsonBody<T>({ req }: Asked, schema: z.ZodType<T>, message?: string): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new Refusal(400, "bad_request", "The body must be JSON.");
  }
  const read = readAs(schema, body);
  if ("value" in read) return read.value;
  throw new Refusal(400, "bad_request", message ?? read.wrong);
}

/** A value as `schema` reads it, or what is wrong with it and where, for whoever goes on without it. */
export function readAs<T>(schema: z.ZodType<T>, value: unknown): { value: T } | { wrong: string } {
  const parsed = schema.safeParse(value);
  return parsed.success ? { value: parsed.data } : { wrong: reasons(parsed.error.issues).join("; ") };
}

type Issues = readonly z.core.$ZodIssue[];

/** What is wrong and where. Of a value that can have several forms, what is wrong with the one that was meant. */
function reasons(issues: Issues, at: PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const place = [...at, ...issue.path];
    const meant = issue.code === "invalid_union" && nearest(issue.errors);
    if (meant) return reasons(meant, place);
    return place.length ? `${place.join(".")}: ${issue.message}` : issue.message;
  });
}

/** The form that fits better than each of the others. */
function nearest(forms: readonly Issues[]): Issues | undefined {
  const [best, next] = forms.map((issues) => ({ issues, misses: misses(issues) })).sort((a, b) => a.misses - b.misses);
  return best && next && best.misses < next.misses ? best.issues : undefined;
}

/** How much of a value a form does not take: words of an object, items of a list, or all of what is something else. */
function misses(issues: Issues): number {
  const words = new Set<PropertyKey>();
  for (const issue of issues) {
    if (issue.path.length) words.add(issue.path[0]!);
    else if (issue.code === "unrecognized_keys") for (const key of issue.keys) words.add(key);
    else return Number.POSITIVE_INFINITY;
  }
  return words.size;
}

/** A value that came in, if it is what `schema` says. Else it is refused with `code`. */
export function checked<S extends z.ZodType>(schema: S, value: unknown, code = "bad_request"): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new Refusal(400, code, parsed.error.issues.map((issue) => issue.message).join("; "));
}

/** The text fields of a form. When it has several of a name, `one` takes the last. */
export interface Fields {
  one(name: string): string | undefined;
  all(name: string): string[];
}

export async function formFields({ req }: Asked): Promise<Fields> {
  const form = await req.parseBody({ all: true });
  const all = (name: string) => [form[name]].flat().filter((value) => typeof value === "string");
  // Browsers end the lines of a text area with \r\n.
  return { all, one: (name) => all(name).at(-1)?.replaceAll("\r\n", "\n") };
}

/** How many entries of a list the address asks for with ?limit=, from 1 to `most`. */
export function limitOf({ req }: Asked, usual: number, most: number): number {
  return Math.trunc(Math.min(Math.max(Number(req.query("limit")) || usual, 1), most));
}
