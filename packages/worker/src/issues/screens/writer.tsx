/** A text to write in Markdown, and what its script asks for: a preview, and a place for the pictures that go into it. */
import { MAX_ISSUE_BODY, MAX_ISSUE_FILE_BYTES, projectSchema } from "@artifact/shared";
import { Hono } from "hono";
import type { Child } from "hono/jsx";
import { z } from "zod";
import { fromScript, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, jsonBody } from "../../core/request.ts";
import { addPicture, checkDailyPictures } from "../files.ts";
import { trackerOf } from "../trackers.ts";
import { ISSUES } from "../words.tsx";
import { namesIn } from "./page.tsx";

/** Pictures can be pasted, dropped or picked. The script (issues/client.ts) shows the buttons, as they need it. */
export function Writer(props: {
  name: string;
  project: string;
  value?: string;
  placeholder?: string;
  label: string;
  draft?: string;
  rows?: number;
  required?: boolean;
  submit: Child;
  children?: Child;
}) {
  return (
    <>
      <textarea
        name={props.name}
        rows={props.rows ?? 3}
        placeholder={props.placeholder}
        aria-label={props.label}
        required={props.required}
        data-upload={props.project}
        data-draft={props.draft}
      >
        {/* A line break right after the tag is not a part of the text. */}
        {props.value ? `\n${props.value}` : ""}
      </textarea>
      <div class="preview md" data-preview hidden></div>
      {props.children}
      <div class="buttons">
        {props.submit}
        <button type="button" class="quiet" data-toggle-preview data-write={ISSUES.write} hidden>
          {ISSUES.preview}
        </button>
        <label class="pictures" hidden>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple data-pick />
          {ISSUES.picture}
        </label>
      </div>
    </>
  );
}

export const writerRequests = new Hono<AppEnv>();

writerRequests.post("/preview", passkeyed, fromScript, async (c) => {
  const { text } = await jsonBody(c, z.object({ text: z.string().catch("") }));
  const md = text.slice(0, MAX_ISSUE_BODY);
  const { render } = await namesIn(c, [md]);
  return c.json({ html: String(render(md)) });
});

writerRequests.post("/files", passkeyed, fromScript, async (c) => {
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
