import type { Context } from "hono";
import type { AppEnv } from "../core/app.ts";

export function artifactUrl(c: Context<AppEnv>, id: string): string {
  return `${c.get("config").origin}/a/${id}`;
}
