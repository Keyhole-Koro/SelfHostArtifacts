/** A text to write in Markdown, and what the script beside it asks for (script/issue.browser.ts). */
import { MAX_ISSUE_BODY, MAX_ISSUE_FILE_BYTES, projectSchema } from "@rolltop/shared";
import { Hono } from "hono";
import { z } from "zod";
import { fromScript, signedIn, stillPasskeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { PICTURE_TYPES } from "../../core/pictures.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, jsonBody } from "../../core/request.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { type Asset, asset } from "../../ui/assets.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Screen } from "../../ui/screen.ts";
import { addPicture, checkDailyPictures } from "../files.ts";
import { firstIssues } from "../lists.ts";
import { keyOf } from "../rows.ts";
import issueScript from "../script/issue.browser.ts?script";
import { titlesIn } from "../titles.ts";
import { trackerOf } from "../trackers.ts";
import { ISSUE_WORDS } from "./issue-words.ts";

/** For what is written in issues: pictures, a preview, boxes that can be ticked. */
export const ISSUE_SCRIPT: Asset = asset("issue.js", issueScript);

export interface Writing {
  /** What is written here, for whoever only hears it. */
  label: string;
  value?: string;
  /** What stands in it while it is empty. */
  says?: string;
  /** The pictures in it belong to this project. */
  project: string;
  /** Under this name the browser keeps what is written until it has arrived. */
  draft: string;
  /** More for the <textarea>: required, id, autofocus … */
  more?: Parameters<typeof attributes>[0];
  /** The buttons that end it. */
  ends: Piece;
}

const TYPES = [...new Set(Object.values(PICTURE_TYPES))].join();

/** The field `body` of a form. Pictures can be pasted, dropped or picked. */
export function writer({ lang }: Screen, { label, value, says, project, draft, more = {}, ends }: Writing): Html {
  const t = ISSUE_WORDS[lang];
  const about = attributes({
    name: "body",
    rows: 3,
    placeholder: says,
    "aria-label": label,
    "data-draft": draft,
    "data-upload": project,
    ...more,
  });
  // A line break right after the tag is not a part of the text.
  return html`<div class="writer"><textarea${about}>${value ? `\n${value}` : ""}</textarea><div class="md" data-preview hidden></div><div class="ends"><label class="tool" title="${t.picture}">${icon("picture", 20)}<span class="unseen">${t.picture}</span><input class="unseen" type="file" accept="${TYPES}" multiple data-pick></label><button type="button" class="tool text" data-toggle-preview data-write="${t.goOnWriting}">${t.preview}</button><div class="acts">${ends}</div></div></div>`;
}

export const writerRequests = new Hono<AppEnv>();

writerRequests.post("/preview", stillPasskeyed, fromScript, async (c) => {
  const { text } = await jsonBody(c, z.object({ text: z.string().catch("") }));
  const { work } = c.var;
  const markdown = text.slice(0, MAX_ISSUE_BODY);
  const titles = await titlesIn(work, [markdown]);
  return c.json({ html: renderMarkdown(markdown, { origins: work.config.origins, ...titles }) });
});

/** The latest issues of a project by key and title, to pick one from. */
writerRequests.get("/options", signedIn, async (c) => {
  const rows = await firstIssues(c.var.work, { project: c.req.query("project") }, { limit: 500 });
  return c.json({ issues: rows.map((issue) => ({ key: keyOf(issue), title: issue.title })) });
});

writerRequests.post("/files", stillPasskeyed, fromScript, async (c) => {
  const { work, viewer } = c.var;
  const tracker = await trackerOf(work, checked(projectSchema, c.req.query("project")));
  if (!tracker) throw new Refusal(404, "not_found", "There is no such project.");
  await checkDailyPictures(work.db, viewer.userId);
  // One that is far too large is not even read.
  if (Number(c.req.header("content-length") ?? 0) > MAX_ISSUE_FILE_BYTES)
    throw new Refusal(400, "too_large", `A picture is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB.`);
  const name = (c.req.query("name") || "picture").slice(0, 200);
  const path = await addPicture(work, tracker.project, name, new Uint8Array(await c.req.arrayBuffer()));
  return c.json({ path }, 201);
});
