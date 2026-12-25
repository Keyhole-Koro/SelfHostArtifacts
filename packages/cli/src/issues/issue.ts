import { type IssueDetail, issueRef } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { detectProject } from "../project.ts";
import { same, trackers } from "./projects.ts";

/** "har-12", its address, or only "12" for an issue of the project one works in → "HAR-12". */
export async function keyOf(text: string): Promise<string> {
  const ref = issueRef(text);
  if (ref) return `${ref.key}-${ref.number}`;
  const number = /^#?(\d{1,7})$/.exec(text.trim())?.[1];
  const project = number && detectProject();
  const tracker = project && (await trackers()).find((t) => same(t.project, project));
  if (tracker) return `${tracker.key}-${Number(number)}`;
  throw new ArtifactError(`"${text.slice(0, 40)}" is not an issue; write one as HAR-12.`, "bad_issue");
}

export async function issue(key: string): Promise<IssueDetail> {
  return signedJson<IssueDetail>(session(), "GET", `/api/v1/issues/${await keyOf(key)}`);
}
