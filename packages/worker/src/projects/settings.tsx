import { Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { formFields } from "../core/request.ts";
import { designPages } from "../pages/design.ts";
import { DesignRows, WriteDesign } from "../ui/design.tsx";
import { CsrfField, Page } from "../ui/layout.tsx";
import { changeProject, projectSettings, removeMember, setMember } from "./projects.ts";

/** A project's settings, for the owner: what it is about, how its pages should look, and who may see and change them. */
export const projectPages = new Hono<AppEnv>();

const STYLES = `
.access { display: grid; gap: var(--space-2); margin: var(--space-3) 0; }
.access label { display: flex; gap: var(--space-2); align-items: baseline; }
textarea { width: 100%; min-height: 72px; font: inherit; padding: var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); box-sizing: border-box; }
select { font: inherit; padding: 4px var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
`;

const addressOf = (project: string) => `/projects/${encodeURIComponent(project)}`;

// The name in the address is decoded already. Decoding it again would fail on "50% off", and take "a%20b" for "a b".

projectPages.get("/:name", onlyOwner, async (c) => {
  const { name, description, access, pages, members, others } = await projectSettings(c.var.work, c.req.param("name"));
  const design = await designPages(c.env.DB, { project: name });
  const { viewer } = c.var;
  const href = addressOf(name);
  return c.html(
    <Page title={`${name} · Settings`} viewer={viewer}>
      <style>{raw(STYLES)}</style>
      <div class="page-head">
        <div>
          <h1>{name}</h1>
          <p class="lead">
            {pages} {pages === 1 ? "page" : "pages"} ·{" "}
            <a href={`/?project=${encodeURIComponent(name)}`}>Open the project</a>
          </p>
        </div>
      </div>
      <section class="section">
        <div class="section-head">
          <h2>About and access</h2>
        </div>
        <form method="post" action={href} class="stack">
          <CsrfField token={viewer.csrf} />
          <label for="description">What this project is about</label>
          <textarea id="description" name="description" maxlength={1000}>
            {description ?? ""}
          </textarea>
          <div class="access" role="radiogroup" aria-label="Who may see it">
            <label>
              <input type="radio" name="access" value="everyone" checked={access === "everyone"} /> Everyone: every
              viewer sees its pages
            </label>
            <label>
              <input type="radio" name="access" value="members" checked={access === "members"} /> Members only: you and
              the members below
            </label>
          </div>
          <div>
            <button type="submit" class="primary">
              Save
            </button>
          </div>
        </form>
      </section>
      <section class="section" id="design">
        <div class="section-head">
          <div>
            <h2>Design instructions</h2>
            <p class="muted small" style="margin:0">
              How this project's pages should look and read. Agents get them together with those for every page; where
              they differ, these count.
            </p>
          </div>
        </div>
        <DesignRows pages={design} />
        <WriteDesign csrf={viewer.csrf} projects={design.some((p) => p.project === name) ? [] : [name]} />
      </section>
      <section class="section">
        <div class="section-head">
          <div>
            <h2>Members</h2>
            <p class="muted small" style="margin:0">
              {access === "everyone"
                ? "Every viewer sees this project now. Members matter once it is members only, and editors may change its pages from the browser."
                : "Only you and these people see this project's pages. Editors may also change them from the browser."}
            </p>
          </div>
        </div>
        {members.length > 0 ? (
          <ul class="rows">
            {members.map((m) => (
              <li>
                <div class="main">
                  {m.name} <span class="badge">{m.role}</span>
                </div>
                <div class="side">
                  <form class="inline" method="post" action={`${href}/members`}>
                    <CsrfField token={viewer.csrf} />
                    <input type="hidden" name="user" value={m.user_id} />
                    <input type="hidden" name="role" value={m.role === "editor" ? "viewer" : "editor"} />
                    <button type="submit">{m.role === "editor" ? "Make viewer" : "Make editor"}</button>
                  </form>
                  <form class="inline" method="post" action={`${href}/members/remove`}>
                    <CsrfField token={viewer.csrf} />
                    <input type="hidden" name="user" value={m.user_id} />
                    <button type="submit">Remove</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted small">No members yet.</p>
        )}
        {others.length > 0 ? (
          <form method="post" action={`${href}/members`} class="field-row" style="margin-top:var(--space-4)">
            <CsrfField token={viewer.csrf} />
            <select name="user" aria-label="Person">
              {others.map((u) => (
                <option value={u.id}>{u.name}</option>
              ))}
            </select>
            <select name="role" aria-label="Role">
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
            <button type="submit" class="primary">
              Add
            </button>
          </form>
        ) : (
          <p class="muted small">
            Everyone you invited is a member. Invite more people in <a href="/settings">Settings</a>.
          </p>
        )}
      </section>
    </Page>,
  );
});

projectPages.post("/:name", onlyOwner, fromForm, async (c) => {
  const form = await formFields(c);
  const name = await changeProject(c.var.work, c.req.param("name"), {
    description: form.one("description")?.trim().slice(0, 1000) || null,
    access: form.one("access") === "members" ? "members" : "everyone",
  });
  return c.redirect(addressOf(name), 303);
});

projectPages.post("/:name/members", onlyOwner, fromForm, async (c) => {
  const form = await formFields(c);
  const role = form.one("role") === "editor" ? "editor" : "viewer";
  const name = await setMember(c.var.work, c.req.param("name"), form.one("user") ?? "", role);
  return c.redirect(addressOf(name), 303);
});

projectPages.post("/:name/members/remove", onlyOwner, fromForm, async (c) => {
  const form = await formFields(c);
  const name = await removeMember(c.var.work, c.req.param("name"), form.one("user") ?? "");
  return c.redirect(addressOf(name), 303);
});
