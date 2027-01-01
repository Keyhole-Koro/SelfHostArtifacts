/** Issues brought from another tracker, with their numbers, times and authors. */
import { z } from "zod";
import { oneLine, projectSchema } from "../manifest.ts";
import {
  body,
  day,
  labels,
  milestoneName,
  priority,
  pullState,
  state,
  trackerKeySchema,
  webAddress,
} from "./fields.ts";
import { MAX_ISSUE_BODY } from "./limits.ts";

/** What each thing is called in the other tracker, by which it is found again. */
const id = z.string().max(100);
const number = z.number().int().positive().max(9_999_999);
/** When something happened there, or that it has not. */
const maybe = z.string().nullable().optional();

const broughtMilestone = z.object({
  id,
  name: milestoneName,
  body: body.optional(),
  due: day.nullable().optional(),
  closed_at: maybe,
  created_at: z.string(),
});

const broughtComment = z.object({
  id: id.min(1),
  reply_to: id.nullable().optional(),
  author: oneLine.pipe(z.string().max(200)),
  body: z.string().max(MAX_ISSUE_BODY),
  created_at: z.string(),
  edited_at: maybe,
});

const broughtRef = z.object({
  url: webAddress,
  kind: z.enum(["pull", "commit", "page", "link"]),
  title: oneLine.pipe(z.string().max(1000)).nullable().optional(),
  state: pullState.nullable().optional(),
  closes: z.boolean().optional(),
});

const broughtIssue = z.object({
  id: id.min(1),
  number,
  title: oneLine.pipe(z.string().min(1).max(1000)),
  body,
  state,
  priority,
  labels,
  decision_at: maybe,
  milestone: id.nullable().optional(),
  branch: oneLine.pipe(z.string().max(250)).nullable().optional(),
  author: oneLine.pipe(z.string().max(200)),
  created_at: z.string(),
  updated_at: z.string(),
  started_at: maybe,
  closed_at: maybe,
  refs: z.array(broughtRef).max(200),
  comments: z.array(broughtComment).max(500),
});

/** They come in portions, and at last what links them. */
export const issueImportSchema = z.object({
  project: projectSchema,
  key: trackerKeySchema,
  /** The tracker they are from: "linear". */
  from: z.string().regex(/^[a-z]{2,20}$/),
  /** The highest number that comes: an issue made here meanwhile gets a higher one. */
  highest: number.optional(),
  milestones: z.array(broughtMilestone).max(200).optional(),
  // Each asks the database for itself, and Cloudflare's free plan lets a request do so only so many times.
  issues: z.array(broughtIssue).max(20).optional(),
  /** Once all issues are there: all that hold between them. What was brought before and is not among them goes. */
  relations: z
    .object({
      parents: z.array(z.object({ child: id, parent: id })).max(5000),
      links: z.array(z.object({ from: id, to: id, kind: z.enum(["blocks", "related", "duplicate"]) })).max(5000),
    })
    .optional(),
});
export type IssueImport = z.infer<typeof issueImportSchema>;

/** What came of a portion of an import. */
export interface IssueImportReport {
  issues: number;
  comments: number;
  milestones: number;
  links: number;
  /** Issues changed here since they were brought, left as they are. */
  kept: string[];
  /** Issues that stay in the state to which a pull request has moved them here. Older sites do not say. */
  moved?: string[];
  /** Keys that another issue has here already: those there were left out. */
  taken: string[];
  /** Issues that are here under another key, and stay there. One in another project was left out. Older sites do not say. */
  elsewhere?: { key: string; here: string }[];
}
