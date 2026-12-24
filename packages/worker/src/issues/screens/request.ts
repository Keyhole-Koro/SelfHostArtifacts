import { issueRef } from "@artifact/shared";
import type { Context } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { findIssue, mayChange } from "../issues.ts";
import type { IssueRow } from "../rows.ts";

export type C = Context<AppEnv>;

export const origin = (c: C): string => c.var.config.origin;

/** Signed in with a passkey: otherwise the pages can only be read. */
export const mayWrite = (c: C): boolean => c.var.viewer.sessionKind === "full";
/** The owner, who may do here what nobody else may. */
export const isOwnerHere = (c: C): boolean => c.var.viewer.role === "root" && mayWrite(c);

/** Whether the reader may change a project's issues here, and not only comment on them. */
export const canChange = async (c: C, project: string): Promise<boolean> =>
  mayWrite(c) && (await mayChange(c.var.work, project));

export const KEY = "/:key{[A-Za-z][A-Za-z0-9]{1,9}-[0-9]{1,7}}";

/** The issue a page is about, if there is one that the reader may see. */
export const theIssue = (c: C): Promise<IssueRow | undefined> => findIssue(c.var.work, issueRef(c.req.param("key")!)!);
