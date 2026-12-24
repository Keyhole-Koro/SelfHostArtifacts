import { hookSourceSchema, milestoneSchema, projectSchema, trackerKeySchema } from "@artifact/shared";
import { Hono } from "hono";
import { fromForm, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { listProjects } from "../../pages/lists.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { deleteMilestone, listMilestones, restoreIssue, saveMilestone } from "../changes.ts";
import { addHook, approveHook, listHooks, removeHook } from "../hooks.ts";
import { createTracker, issueById, keyOf, listTrackers, trackerSummaries, trashedIssues } from "../store.ts";
import { hookSecret } from "../webhook.ts";
import { ISSUES } from "../words.tsx";
import { IssuePage, query, send } from "./page.tsx";
import { me, origin } from "./request.ts";
import { StartTracker } from "./start.tsx";

export const settingsScreen = new Hono<AppEnv>();

const t = ISSUES;
settingsScreen.get("/settings", onlyOwner, async (c) => {
  const viewer = c.get("viewer");
  const [trackers, projects, trash, hooks] = await Promise.all([
    trackerSummaries(c.env.DB, origin(c)),
    listProjects(c.var.work),
    trashedIssues(c.env.DB),
    listHooks(c.env.DB),
  ]);
  const milestones = await Promise.all(trackers.map((x) => listMilestones(c.env.DB, x.project)));
  const secrets = await Promise.all(
    hooks.map((h) => (h.approved_at ? hookSecret(c.env.SESSION_SECRET, h.id) : undefined)),
  );
  const csrf = <CsrfField token={viewer.csrf} />;
  return send(
    c,
    <IssuePage c={c} title={`${t.title} · Settings`}>
      <p class="crumbs">
        <a href="/issues">← {t.title}</a>
      </p>
      <h1>{t.title} · Settings</h1>
      <div id="live">
        <section class="section" data-part="trackers">
          <div class="section-head">
            <div>
              <h2>Projects that keep issues</h2>
            </div>
          </div>
          {trackers.length > 0 && (
            <ul class="rows">
              {trackers.map((x) => (
                <li>
                  <div class="main">
                    <a class="title" href={`/issues${query({ project: x.project })}`}>
                      {x.project}
                    </a>{" "}
                    <span class="badge">{x.key}</span>
                  </div>
                  <div class="side">{t.lead(x.open)}</div>
                </li>
              ))}
            </ul>
          )}
          <div style="margin-top:var(--space-4)">
            <StartTracker
              csrf={viewer.csrf}
              projects={projects.flatMap((p) =>
                p.project && !trackers.some((x) => x.project === p.project) ? [p.project] : [],
              )}
            />
          </div>
        </section>
        {trackers.map((x, k) => (
          <section class="section" data-part={`milestones-${x.key}`}>
            <div class="section-head">
              <div>
                <h2>Milestones of {x.project}</h2>
                <p>A goal that several issues lead to.</p>
              </div>
            </div>
            <ul class="rows">
              {milestones[k]!.map((m) => {
                const n = x.milestones.find((y) => y.name === m.name);
                return (
                  <li>
                    <div class="main">
                      <a class="title" href={`/issues${query({ project: x.project, milestone: m.name })}`}>
                        {m.name}
                      </a>{" "}
                      {m.closed_at && <span class="badge">closed</span>}
                      <div class="desc">
                        {n?.done ?? 0} of {n?.total ?? 0} done{m.due ? ` · due ${m.due}` : ""}
                        {m.body ? ` · ${m.body.slice(0, 200)}` : ""}
                      </div>
                    </div>
                    <div class="side">
                      <form class="inline" method="post" action="/issues/settings/milestone" data-send>
                        {csrf}
                        <input type="hidden" name="project" value={x.project} />
                        <input type="hidden" name="name" value={m.name} />
                        <input type="hidden" name="closed" value={m.closed_at ? "0" : "1"} />
                        <button type="submit" class="quiet">
                          {m.closed_at ? "Open again" : "Close"}
                        </button>
                      </form>
                      <form
                        class="inline"
                        method="post"
                        action="/issues/settings/milestone/delete"
                        data-send
                        data-confirm={`Delete the milestone “${m.name}”? Its issues stay.`}
                      >
                        {csrf}
                        <input type="hidden" name="id" value={m.id} />
                        <button type="submit" class="danger">
                          Delete
                        </button>
                      </form>
                    </div>
                  </li>
                );
              })}
            </ul>
            <form
              method="post"
              action="/issues/settings/milestone"
              class="field-row"
              style="margin-top:var(--space-3)"
              data-send
            >
              {csrf}
              <input type="hidden" name="project" value={x.project} />
              <input
                type="text"
                name="name"
                required
                maxlength={100}
                placeholder="A new milestone"
                aria-label="A new milestone"
              />
              <input
                type="date"
                name="due"
                aria-label="Due"
                style="flex:0 1 160px;font:inherit;padding:6px var(--space-2);border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--text)"
              />
              <button type="submit">Add</button>
            </form>
          </section>
        ))}
        <section class="section" id="github" data-part="github">
          <div class="section-head">
            <div>
              <h2>GitHub</h2>
              <p>
                A pull request whose branch or title names an issue (HAR-12) moves it: opened to In Review, merged to
                Done. “Part of HAR-12” in its description leaves the issue open when it is merged. GitHub tells this
                site through a webhook, of a repository or of a whole organization; it moves the issues of the project
                you pick, and no others. <code>artifact issue connect</code> in a repository sets one up; or connect it
                here, and enter it on GitHub yourself.
              </p>
            </div>
          </div>
          <ul class="rows">
            {hooks
              .filter((h) => !h.approved_at)
              .map((h) => (
                <li>
                  <div class="main">
                    <span class="title">{h.source}</span> <span class="muted">→ {h.project ?? t.everyProject}</span>
                    <div class="desc" style="display:block">
                      <strong>{h.device_name ?? "A computer"}</strong> asks to connect it (<Time iso={h.created_at} />
                      ). Its pull requests will then move these issues. If neither you nor an agent of yours ran{" "}
                      <code>artifact issue connect</code> just now, say no.
                    </div>
                  </div>
                  <div class="side">
                    <form class="inline" method="post" action="/issues/settings/hook/approve" data-send>
                      {csrf}
                      <input type="hidden" name="id" value={h.id} />
                      <button type="submit" class="primary">
                        Connect
                      </button>
                    </form>
                    <form class="inline" method="post" action="/issues/settings/hook/delete" data-send>
                      {csrf}
                      <input type="hidden" name="id" value={h.id} />
                      <button type="submit" class="danger">
                        No
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            {hooks.map(
              (h, k) =>
                h.approved_at && (
                  <li>
                    <div class="main">
                      <span class="title">{h.source}</span> <span class="muted">→ {h.project ?? t.everyProject}</span>
                      <div class="desc" style="display:block">
                        {h.last_at ? (
                          <>
                            Last heard <Time iso={h.last_at} />: {h.last_result}
                          </>
                        ) : (
                          "Not heard from yet"
                        )}
                      </div>
                      <details class="pick" open={!h.last_at && !h.device_id} data-fold={`hook-${h.id}`}>
                        <summary>What to enter on GitHub</summary>
                        <p class="small muted" style="margin:0 0 var(--space-2)">
                          Settings → Webhooks → Add webhook. Content type: application/json. Events: Pull requests and
                          Pushes.
                        </p>
                        <p class="small" style="margin:0 0 var(--space-1)">
                          Payload URL{" "}
                          <button
                            type="button"
                            class="quiet"
                            data-copy={`${origin(c)}/hooks/github/${h.id}`}
                            data-copied={t.copied}
                          >
                            {t.copy}
                          </button>
                        </p>
                        <div class="link-box">{`${origin(c)}/hooks/github/${h.id}`}</div>
                        <p class="small" style="margin:var(--space-2) 0 0">
                          Secret{" "}
                          <button type="button" class="quiet" data-copy={secrets[k]} data-copied={t.copied}>
                            {t.copy}
                          </button>
                        </p>
                      </details>
                    </div>
                    <div class="side">
                      <form
                        class="inline"
                        method="post"
                        action="/issues/settings/hook/delete"
                        data-send
                        data-confirm={`Stop listening to ${h.source}? What GitHub sends there will be refused.`}
                      >
                        {csrf}
                        <input type="hidden" name="id" value={h.id} />
                        <button type="submit" class="danger">
                          {t.remove}
                        </button>
                      </form>
                    </div>
                  </li>
                ),
            )}
          </ul>
          <form
            method="post"
            action="/issues/settings/hook"
            class="field-row"
            style="margin-top:var(--space-3)"
            data-send
          >
            {csrf}
            <input
              type="text"
              name="source"
              required
              maxlength={200}
              placeholder="my-org/app, or my-org for all of its repositories"
              aria-label="The repository, or whose repositories"
            />
            <select name="project" aria-label="Whose issues it moves">
              {trackers.map((x) => (
                <option value={x.project}>{x.project}</option>
              ))}
              <option value="">{t.everyProject}</option>
            </select>
            <button type="submit">Connect</button>
          </form>
        </section>
        <div data-part="trash">
          {trash.length > 0 && (
            <section class="section">
              <div class="section-head">
                <div>
                  <h2>Deleted issues</h2>
                  <p>Gone for good {c.get("config").trashDays} days after they were deleted.</p>
                </div>
              </div>
              <ul class="rows">
                {trash.map((i) => (
                  <li>
                    <div class="main">
                      <span class="ikey">{keyOf(i)}</span> {i.title}
                    </div>
                    <div class="side">
                      <Time iso={i.deleted_at!} />
                      <form class="inline" method="post" action="/issues/settings/restore" data-send>
                        {csrf}
                        <input type="hidden" name="id" value={i.id} />
                        <button type="submit" class="quiet">
                          Bring back
                        </button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </IssuePage>,
  );
});

settingsScreen.post("/settings/tracker", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const tracker = await createTracker(
    c.env.DB,
    checked(projectSchema, f.one("project")),
    checked(trackerKeySchema, f.one("key")),
  );
  await audit(
    c.var.work,
    "issue.tracker_create",
    { type: "project", id: tracker.project },
    { metadata: { key: tracker.key } },
  );
  return c.redirect(`/issues${query({ project: tracker.project })}`, 303);
});

settingsScreen.post("/settings/milestone", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const closed = f.one("closed");
  const input = checked(milestoneSchema, {
    project: f.one("project"),
    name: f.one("name"),
    due: f.one("due") || undefined,
    closed: closed === undefined ? undefined : closed === "1",
  });
  if (!(await listTrackers(c.env.DB)).some((x) => x.project === input.project))
    throw new Refusal(404, "not_found", "There is no such project.");
  await saveMilestone(c.env.DB, input);
  return c.redirect("/issues/settings", 303);
});

settingsScreen.post("/settings/milestone/delete", onlyOwner, fromForm, async (c) => {
  await deleteMilestone(c.env.DB, (await formFields(c)).one("id") ?? "", await me(c));
  return c.redirect("/issues/settings", 303);
});

settingsScreen.post("/settings/hook", onlyOwner, fromForm, async (c) => {
  const f = await formFields(c);
  const source = checked(hookSourceSchema, f.one("source"));
  const project = f.one("project") || null;
  if (project && !(await listTrackers(c.env.DB)).some((x) => x.project === project))
    throw new Refusal(404, "not_found", "There is no such project.");
  const { id } = await addHook(c.env.DB, source, project, null);
  await audit(c.var.work, "issue.hook_create", { type: "hook", id: id }, { metadata: { source, project } });
  return c.redirect("/issues/settings", 303);
});

settingsScreen.post("/settings/hook/approve", onlyOwner, fromForm, async (c) => {
  const id = (await formFields(c)).one("id") ?? "";
  const hook = await approveHook(c.env.DB, id);
  if (!hook) throw new Refusal(404, "not_found", "Nobody asks for that any more.");
  await audit(c.var.work, "issue.hook_create", { type: "hook", id: id }, { metadata: { ...hook } });
  return c.redirect("/issues/settings", 303);
});

settingsScreen.post("/settings/hook/delete", onlyOwner, fromForm, async (c) => {
  const id = (await formFields(c)).one("id") ?? "";
  await removeHook(c.env.DB, id);
  await audit(c.var.work, "issue.hook_delete", { type: "hook", id: id });
  return c.redirect("/issues/settings", 303);
});

settingsScreen.post("/settings/restore", onlyOwner, fromForm, async (c) => {
  const row = await issueById(c.env.DB, (await formFields(c)).one("id") ?? "", true);
  if (!row) throw new Refusal(404, "not_found", "There is no such issue any more.");
  await restoreIssue(c.env.DB, row.id);
  await audit(c.var.work, "issue.restore", { type: "issue", id: keyOf(row) });
  return c.redirect(`/issues/${keyOf(row)}`, 303);
});
