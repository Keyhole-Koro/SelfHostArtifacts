import {
  ISSUE_STATES,
  isClosed,
  issueCreateSchema,
  issueRef,
  MAX_ISSUE_FILE_BYTES,
  projectSchema,
  STATE_NAMES,
  stateFrom,
  type TrackerSummary,
} from "@artifact/shared";
import { Hono } from "hono";
import { accessFor } from "../../access/lists.ts";
import { fromForm, fromScript, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { sha256Hex } from "../../core/encoding.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { hiddenProjects } from "../../projects/spaces.ts";
import { CsrfField } from "../../ui/layout.tsx";
import { createIssue } from "../changes.ts";
import { addIssueFile, mayUpload, pictureKind } from "../files.ts";
import { findIssue, keyOf, listTrackers, trackerOf, trackerSummaries } from "../store.ts";
import { Writer } from "../ui.tsx";
import { ISSUES } from "../words.tsx";
import { LabelPick } from "./label-pick.tsx";
import { IssuePage, namesIn, query, send } from "./page.tsx";
import { canChange, changeable, me, origin } from "./request.ts";
import { startPage } from "./start.tsx";

export const newScreen = new Hono<AppEnv>();

const t = ISSUES;

newScreen.post("/preview", passkeyed, fromScript, async (c) => {
  const { text } = (await c.req.json()) as { text?: unknown };
  const md = typeof text === "string" ? text.slice(0, 100_000) : "";
  const { render } = await namesIn(c, await accessFor(c.env.DB, c.get("viewer")), [md]);
  return c.json({ html: String(render(md)) });
});
newScreen.post("/files", passkeyed, fromScript, async (c) => {
  const viewer = c.get("viewer");
  const tracker = await trackerOf(c.env.DB, checked(projectSchema, c.req.query("project")));
  if (!tracker || (await hiddenProjects(c.env.DB, viewer)).has(tracker.project))
    throw new Refusal(404, "not_found", "There is no such project.");
  await mayUpload(c.env.DB, viewer.userId);
  // One that is far too large is not even read.
  const announced = Number(c.req.header("content-length") ?? 0);
  if (announced > MAX_ISSUE_FILE_BYTES)
    throw new Refusal(400, "too_large", `A picture is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB.`);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  pictureKind(bytes.subarray(0, 16), bytes.length);
  const sha256 = await sha256Hex(bytes);
  if (!(await c.env.BLOBS.head(`blobs/${sha256}`))) await c.env.BLOBS.put(`blobs/${sha256}`, bytes, { sha256 });
  return c.json(
    {
      path: await addIssueFile(c.env, tracker, {
        sha256,
        name: (c.req.query("name") || "picture").slice(0, 200),
        userId: viewer.userId,
      }),
    },
    201,
  );
});
newScreen.get("/new", passkeyed, async (c) => {
  const viewer = c.get("viewer");
  const access = await accessFor(c.env.DB, viewer);
  const all = await trackerSummaries(c.env.DB, origin(c), access.hiddenProjects);
  const mine = await changeable(
    c,
    all.map((x) => x.project),
  );
  const trackers: TrackerSummary[] = all.filter((x) => mine.has(x.project));
  if (!trackers.length) return all.length ? c.text(t.readOnly, 403) : startPage(c);
  const parent = issueRef(c.req.query("parent") ?? "");
  const found = parent && (await findIssue(c.env.DB, parent));
  const under = found && trackers.some((x) => x.project === found.project) ? found : undefined;
  const tracker =
    trackers.find((x) => x.project === (under?.project ?? c.req.query("project"))) ??
    (trackers.length === 1 ? trackers[0] : undefined);
  const state = stateFrom(c.req.query("state") ?? "") ?? "todo";
  return send(
    c,
    <IssuePage c={c} title={t.newIssue}>
      <div style="max-width:720px;margin:0 auto">
        <p class="crumbs">
          <a href={`/issues${query({ project: all.length > 1 ? tracker?.project : undefined })}`}>← {t.title}</a>
        </p>
        <h1>{under ? `${t.newIssue}: ${t.partOf.toLowerCase()} ${keyOf(under)}` : t.newIssue}</h1>
        {trackers.length > 1 && !under && (
          <form method="get" action="/issues/new" class="filters" data-filters>
            <select name="project" aria-label="Project" required>
              {!tracker && <option value="">In which project?</option>}
              {trackers.map((x) => (
                <option value={x.project} selected={x === tracker}>
                  {x.project}
                </option>
              ))}
            </select>
            <noscript>
              <button type="submit">Choose</button>
            </noscript>
          </form>
        )}
        {tracker && (
          <form method="post" action="/issues/new" class="new-issue" data-send>
            <CsrfField token={viewer.csrf} />
            <input type="hidden" name="project" value={tracker.project} />
            {under && <input type="hidden" name="parent" value={keyOf(under)} />}
            <input
              type="text"
              name="title"
              required
              maxlength={300}
              placeholder={t.issueTitle}
              aria-label={t.issueTitle}
              data-draft={`new-title:${tracker.key}`}
              autofocus
            />
            <Writer
              name="body"
              project={tracker.project}
              label={t.description}
              placeholder={t.description}
              rows={8}
              draft={`new-body:${tracker.key}`}
              submit={
                <button type="submit" class="primary">
                  {t.create}
                </button>
              }
            >
              <div class="field-row" style="flex-wrap:wrap">
                <select name="state" aria-label={t.state}>
                  {ISSUE_STATES.filter((s) => !isClosed(s)).map((s) => (
                    <option value={s} selected={s === state}>
                      {STATE_NAMES[s]}
                    </option>
                  ))}
                </select>
                <select name="priority" aria-label={t.priority}>
                  {t.priorities.map((p, k) => (
                    <option value={String(k)}>{p}</option>
                  ))}
                </select>
                {tracker.milestones.some((m) => !m.closed) && (
                  <select name="milestone" aria-label={t.milestone}>
                    <option value="">{t.noMilestone}</option>
                    {tracker.milestones
                      .filter((m) => !m.closed)
                      .map((m) => (
                        <option value={m.name} selected={m.name === c.req.query("milestone")}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
              <LabelPick labels={tracker.labels} chosen={c.req.query("label") ? [c.req.query("label")!] : []} />
            </Writer>
          </form>
        )}
      </div>
    </IssuePage>,
  );
});

newScreen.post("/new", passkeyed, fromForm, async (c) => {
  const f = await formFields(c);
  const project = f.one("project") ?? "";
  const tracker = (await listTrackers(c.env.DB)).find((x) => x.project === project);
  if (!tracker || !(await canChange(c, tracker.project))) throw new Refusal(403, "read_only", t.readOnly);
  const input = checked(issueCreateSchema, {
    project,
    title: f.one("title"),
    body: f.one("body"),
    state: f.one("state"),
    priority: f.one("priority"),
    parent: f.one("parent") || undefined,
    milestone: f.one("milestone") || undefined,
    labels: f.all("labels").filter((l) => l.trim()),
  });
  return c.redirect(`/issues/${keyOf(await createIssue(c.env.DB, origin(c), input, await me(c)))}`, 303);
});
