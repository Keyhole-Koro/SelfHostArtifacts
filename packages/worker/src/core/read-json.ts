import type { Context } from "hono";
import type { z } from "zod";
import { apiError } from "./api-error.ts";
import type { AppEnv } from "./app.ts";

export async function readJson<T>(
  c: Context<AppEnv>,
  schema: z.ZodType<T>,
): Promise<{ ok: true; value: T } | { ok: false; res: Response }> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return { ok: false, res: apiError(c, 400, "bad_request", "The body must be JSON.") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join("; ");
    return { ok: false, res: apiError(c, 400, "invalid_manifest", message) };
  }
  return { ok: true, value: parsed.data };
}
