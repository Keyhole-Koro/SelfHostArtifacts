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
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const reasons = parsed.error.issues.map((issue) =>
    issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
  );
  throw new Refusal(400, "bad_request", message ?? reasons.join("; "));
}

/** A value that came in, if it is what `schema` says. */
export function checked<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new Refusal(400, "bad_request", parsed.error.issues.map((issue) => issue.message).join("; "));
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
