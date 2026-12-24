import { issueRef } from "@artifact/shared";
import type { Context } from "hono";
import type { Access } from "../../access/lists.ts";
import type { AppEnv } from "../../core/app.ts";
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
