import { issueRef } from "@artifact/shared";
import type { Context } from "hono";
import type { z } from "zod";
import type { Access } from "../../access/lists.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { canEditProject, editableProjects, hiddenProjects } from "../../projects/spaces.ts";
import { findIssue, type IssueActor, type IssueRow } from "../store.ts";

export const KEY = "/:key{[A-Za-z][A-Za-z0-9]{1,9}-[0-9]{1,7}}";

export type C = Context<AppEnv>;
export const origin = (c: C) => c.get("config").origin;
/** Who changes something with a form, and which projects are not to be named to them. */
export const me = async (c: C): Promise<IssueActor> => ({
  userId: c.get("viewer").userId,
  deviceId: null,
  name: c.get("viewer").name,
  hidden: await hiddenProjects(c.env.DB, c.get("viewer")),
});

export function checked<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Refusal(400, "bad_request", parsed.error.issues.map((i) => i.message).join("; "));
  return parsed.data;
}

/** The fields of a form. A field given several times (labels) keeps the last here; see `all`. */
export async function fields(
  c: C,
): Promise<{ one: (name: string) => string | undefined; all: (name: string) => string[] }> {
  const form = await c.req.parseBody({ all: true });
  const all = (name: string) => [form[name]].flat().filter((v): v is string => typeof v === "string");
  return { all, one: (name) => all(name).at(-1)?.replace(/\r\n/g, "\n") };
}

/** Whether the reader may change a project's issues here: the owner and its editors, signed in with a passkey. */
export const canChange = async (c: C, project: string): Promise<boolean> =>
  c.get("viewer").sessionKind === "full" && canEditProject(c.env.DB, c.get("viewer"), project);
/** Those of some projects whose issues they may change. */
export const changeable = async (c: C, projects: string[]): Promise<Set<string>> =>
  c.get("viewer").sessionKind === "full" ? editableProjects(c.env.DB, c.get("viewer"), projects) : new Set();

/** The issue a page is about, if there is one that the reader may see. */
export async function theIssue(c: C, access: Access): Promise<IssueRow | undefined> {
  const row = await findIssue(c.env.DB, issueRef(c.req.param("key")!)!);
  return row && !access.hiddenProjects.has(row.project) ? row : undefined;
}
