import type { Context } from "hono";
import type { z } from "zod";
import { Refusal } from "./refusal.ts";

type Asked = Pick<Context, "req">;

/** The JSON body of a request, if it is what `schema` says. Else it is refused, in `message` or the schema's words. */
export async function jsonBody<T>(
  { req }: Asked,
  schema: z.ZodType<T>,
  { code = "invalid_manifest", message }: { code?: string; message?: string } = {},
): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new Refusal(400, "bad_request", "The body must be JSON.");
  }
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  throw new Refusal(400, code, message ?? parsed.error.issues.map((issue) => issue.message).join("; "));
}

/** How many entries of a list the address asks for with ?limit=, from 1 to `most`. */
export function limitOf({ req }: Asked, usual: number, most: number): number {
  return Math.trunc(Math.min(Math.max(Number(req.query("limit")) || usual, 1), most));
}
