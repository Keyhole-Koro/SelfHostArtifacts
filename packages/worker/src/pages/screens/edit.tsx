import { type Context, Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, fromScript, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { EDITOR_PATH } from "../../render/doc.ts";
import { freshName, START_FRESH_FRAME, TAKE_LINE } from "../../render/frame.ts";
import { jsonInScript } from "../../ui/inline.ts";
import { TOKENS } from "../../ui/layout.tsx";
import { pageToEdit, saveEdit, saveSchema, startPage } from "../editing.ts";
import { listLabels, listMarkdownPages } from "../lists.ts";
import { pageToChange } from "../pages.ts";
import { BEAT_SECONDS, beat, editing, leave } from "../presence.ts";
import { treeFor } from "../tree.ts";
import { sourceEditor } from "./edit-source.tsx";
import { EDIT_STYLES, NEW_TITLE } from "./editor.ts";

export const editScreen = new Hono<AppEnv>();

editScreen.post("/new", passkeyed, fromForm, async (c) => {
  const form = await formFields(c);
  const { id } = await startPage(c.var.work, {
    title: form.one("title") ?? "",
    project: form.one("project")?.trim(),
    parent: form.one("parent"),
    template: form.one("template"),
  });
  return c.redirect(`/a/${id}/edit`, 303);
});

editScreen.get("/a/:id/edit", passkeyed, async (c) => {
  const id = c.req.param("id");
  const { page, version } = await pageToEdit(c.var.work, id);
  if (!version.entry.endsWith(".md")) return sourceEditor(c, page, version);
  const viewer = c.get("viewer");
  // What can be linked to, listed or embedded: the pages this person may see.
  const tree = page.project ? await treeFor(c.var.work, page.project) : [];
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, viewer.userId);
  const [inUse, embeddable] = await Promise.all([
    listLabels(c.var.work),
    listMarkdownPages(c.var.work, page.project).then((pages) => pages.filter((p) => p.id !== id)),
  ]);
  const nonce = c.get("nonce");
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`Editing ${page.title}`}</title>
        <style>{raw(TOKENS + EDIT_STYLES)}</style>
      </head>
      <body>
        <div class="bar">
          <input name="title" id="title" value={page.title} maxlength={200} autocomplete="off" aria-label="Title" />
          {tree.length > 1 && (
            <select id="link" aria-label="Insert a link to a page">
              <option value="">Link to a page…</option>
              {tree
                .filter((r) => r.id !== id)
                .map((r) => (
                  <option value={r.id}>{r.title}</option>
                ))}
            </select>
          )}
          <select id="insert" aria-label="Insert a fill-in field, a list or another page">
            <option value="">Insert…</option>
            <option value="{{field}}">Fill-in field</option>
            <option value="{{toc}}">Table of contents</option>
            <option value="{{children}}">Pages under this one</option>
            <option value="{{recent}}">Recently changed pages</option>
            {inUse.length > 0 && (
              <optgroup label="Pages with a label">
                {inUse.slice(0, 40).map((l) => (
                  <option value={`{{label ${l.label}}}`}>{l.label}</option>
                ))}
              </optgroup>
            )}
            {embeddable.length > 0 && (
              <optgroup label="Embed a page">
                {embeddable.slice(0, 100).map((p) => (
                  <option value={`{{include /a/${p.id}}}`}>{p.title}</option>
                ))}
              </optgroup>
            )}
          </select>
          <span class="status" id="status" aria-live="polite">
            Editing v{version.version}
          </span>
          <span class="who" id="who" aria-live="polite" hidden />
          <a class="btn" href={`/a/${id}`}>
            Cancel
          </a>
          <button type="button" id="save" class="primary">
            Save
          </button>
        </div>
        <iframe
          id="editor"
          src={`/c/${token}/${EDITOR_PATH}`}
          sandbox={SANDBOX_FLAGS}
          title="Editor"
          name={freshName()}
        />
        <script nonce={nonce}>{raw(START_FRESH_FRAME)}</script>
        <script nonce={nonce}>
          {raw(`
${TAKE_LINE}const frame = document.getElementById("editor"), status = document.getElementById("status");
const titles = ${jsonInScript(Object.fromEntries(tree.map((r) => [r.id, r.title])))};
let base = ${version.version}, waiting = null;
const tell = takeLine(frame, ${JSON.stringify(token)}, (d) => {
  if (d.type === "artifact:markdown" && waiting && typeof d.markdown === "string") { waiting(d.markdown); waiting = null; }
});
const markdown = () => new Promise((ok, fail) => {
  waiting = ok;
  tell({ type: "artifact:get" });
  setTimeout(() => { if (waiting) { waiting = null; fail(new Error("The editor did not answer.")); } }, 5000);
});
// A macro goes on a line of its own; the page fills it in when it is shown. A fill-in field goes
// where the cursor is, in a sentence or a table cell.
const insert = document.getElementById("insert");
insert.addEventListener("change", () => {
  if (!insert.value) return;
  const text = insert.value === "{{field}}" ? insert.value : "\\n" + insert.value + "\\n";
  tell({ type: "artifact:insert", text });
  insert.value = "";
});
const link = document.getElementById("link");
if (link) link.addEventListener("change", () => {
  if (!link.value) return;
  tell({ type: "artifact:link", href: "/a/" + link.value, text: titles[link.value] });
  link.value = "";
});
const headers = { "content-type": "application/json", "x-csrf": ${JSON.stringify(viewer.csrf)} };
${NEW_TITLE}const presence = ${JSON.stringify(`/a/${id}/presence`)};
// While this editor is open it says so, and hears who else edits and what was saved meanwhile.
const who = document.getElementById("who");
const beat = async () => {
  try {
    const res = await fetch(presence, { method: "POST", credentials: "same-origin", headers, body: "{}" });
    if (!res.ok) return;
    const s = await res.json();
    const parts = [];
    if (s.editing.length) parts.push(s.editing.join(", ") + (s.editing.length === 1 ? " is" : " are") + " editing too");
    if (s.version > base) parts.push("v" + s.version + " was saved meanwhile: saving merges your changes into it");
    who.textContent = parts.join(" · ");
    who.hidden = parts.length === 0;
  } catch {}
};
beat();
setInterval(beat, ${BEAT_SECONDS * 1000});
addEventListener("pagehide", () => { fetch(presence, { method: "DELETE", credentials: "same-origin", headers, keepalive: true }).catch(() => {}); });
document.getElementById("save").addEventListener("click", async () => {
  status.className = "status"; status.textContent = "Saving…";
  try {
    const body = JSON.stringify({ base_version: base, title: newTitle(), markdown: await markdown(), merge: true });
    const res = await fetch(location.pathname, { method: "POST", credentials: "same-origin", headers, body });
    const out = await res.json().catch(() => ({}));
    if (res.ok) { location.href = ${JSON.stringify(`/a/${id}`)}; return; }
    status.className = "status error";
    if (res.status === 409 && typeof out.merged === "string") {
      // Both changed the same lines: the merge, with both sides marked, goes into the editor.
      base = out.current_version;
      tell({ type: "artifact:set", markdown: out.merged, mode: "markdown" });
      status.textContent = (out.conflicts === 1 ? "1 part" : out.conflicts + " parts") + " changed both by you and in v" + out.current_version + " by " + out.by
        + ". Both are marked in the text: keep what should stay, delete the <<<<<<<, ======= and >>>>>>> lines, and save.";
      who.hidden = true;
      return;
    }
    status.textContent = res.status === 409
      ? "Version " + out.current_version + " was saved meanwhile by " + (out.by || "someone") + " and could not be merged. Copy your text, reload, and add your change to it."
      : (out.error || "Saving failed.");
  } catch (e) { status.className = "status error"; status.textContent = e.message; }
});`)}
        </script>
      </body>
    </html>,
  );
});

editScreen.post("/a/:id/edit", passkeyed, fromScript, async (c) => {
  const edited = await pageToEdit(c.var.work, c.req.param("id"));
  return c.json(await saveEdit(c.var.work, edited, checked(saveSchema, await sentJson(c))));
});

async function sentJson(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new Refusal(400, "bad_request", "The request is not JSON.");
  }
}

/** An open editor says it is still open; the answer says who else edits and the latest version. */
editScreen.post("/a/:id/presence", passkeyed, fromScript, async (c) => {
  const page = await pageToChange(c.var.work, c.req.param("id"));
  const viewer = c.get("viewer");
  await beat(c.env.DB, page.id, viewer);
  return c.json({
    version: page.current_version,
    editing: await editing(c.env.DB, page.id, viewer.userId),
    every: BEAT_SECONDS,
  });
});

editScreen.delete("/a/:id/presence", passkeyed, fromScript, async (c) => {
  await leave(c.env.DB, c.req.param("id"), c.get("viewer").userId);
  return c.json({ ok: true });
});
