import { issueRef } from "@artifact/shared";
import type { Context } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { canEditProject, editableProjects } from "../../projects/spaces.ts";
import { findIssue } from "../issues.ts";
import type { IssueRow } from "../rows.ts";

export const KEY = "/:key{[A-Za-z][A-Za-z0-9]{1,9}-[0-9]{1,7}}";

export type C = Context<AppEnv>;
export const origin = (c: C) => c.get("config").origin;

/** Whether the reader may change a project's issues here: the owner and its editors, signed in with a passkey. */
export const canChange = async (c: C, project: string): Promise<boolean> =>
  c.get("viewer").sessionKind === "full" && canEditProject(c.env.DB, c.get("viewer"), project);
/** Those of some projects whose issues they may change. */
export const changeable = async (c: C, projects: string[]): Promise<Set<string>> =>
  c.get("viewer").sessionKind === "full" ? editableProjects(c.env.DB, c.get("viewer"), projects) : new Set();

/** The issue a page is about, if there is one that the reader may see. */
export const theIssue = (c: C): Promise<IssueRow | undefined> => findIssue(c.var.work, issueRef(c.req.param("key")!)!);
