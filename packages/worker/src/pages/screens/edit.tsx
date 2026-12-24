import { DESIGN_LABEL, MAX_TEXT_CHARS, projectSchema } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { raw } from "hono/html";
import { accessFor, canEditPage, canSeePage } from "../../access/access.ts";
import { fromForm, fromScript, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { attempt } from "../../core/attempt.ts";
import { audit } from "../../core/audit.ts";
import { randomId } from "../../core/encoding.ts";
import { semanticEnv } from "../../core/env.ts";
import { hasConflictMarks, merge3, sidesOf } from "../../core/merge.ts";
import { canEditProject, canSeeProject, projectNamed } from "../../projects/spaces.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { EDITOR_PATH, markdownLinks } from "../../render/doc.ts";
import { freshName, START_FRESH_FRAME, TAKE_LINE } from "../../render/frame.ts";
import { jsonInScript } from "../../ui/inline.ts";
import { TOKENS } from "../../ui/layout.tsx";
import { pageTarget, record, refreshUpdate, setWatch } from "../activity.ts";
import { blobKey } from "../blobs.ts";
import { DESIGN_TEMPLATE } from "../design.ts";
import { labelCounts, labelsOf } from "../labels.ts";
import { BEAT_SECONDS, beat, editing, leave } from "../presence.ts";
import { indexLater } from "../semantic.ts";
import {
  type ArtifactRow,
  addVersion,
  createArtifact,
  getArtifact,
  getVersion,
  homeOf,
  listProjectPages,
  type VersionRow,
} from "../store.ts";
import { BUILT_IN_TEMPLATES, fromTemplatePage, markdownPages, TEMPLATE_LABEL } from "../templates.ts";
import { editable } from "./allowed.ts";
import { saveSource, sourceEditor } from "./edit-source.tsx";
import {
  blobText,
  browserDevice,
  NEW_TITLE,
  nothingNew,
  savedBy,
  saveSchema,
  storeMarkdown,
  titleSchema,
} from "./saving.ts";

export const editScreen = new Hono<AppEnv>();

const MAX_MARKDOWN_BYTES = 1_000_000;

/** A new Markdown page, in a project (the owner, or its editors) and optionally under a page of it. */
editScreen.post("/new", passkeyed, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const form = await c.req.parseBody();
  const title = titleSchema.safeParse(typeof form["title"] === "string" ? form["title"] : "");
  if (!title.success) return c.text(title.error.issues[0]!.message, 400);
  // "-" asks for the top of the project; no parent puts the page under the project's front page.
  const top = form["parent"] === "-";
  const named = typeof form["parent"] === "string" && form["parent"] && !top ? form["parent"] : undefined;
  const asked = typeof form["project"] === "string" ? form["project"].trim() : "";
  if (asked && !projectSchema.safeParse(asked).success) return c.text("That is not a project name.", 400);
  const chosenProject = await projectNamed(c.env.DB, asked || null);
  const parentId = named ?? (top ? undefined : (await homeOf(c.env.DB, chosenProject))?.id);
  let parent = parentId ? await getArtifact(c.env.DB, parentId) : undefined;
  if (parentId && !parent) return c.text("The page to put it under no longer exists.", 400);
  // The front page may be closed to this writer; then the page starts at the top instead.
  if (!named && parent && !(await canEditPage(c.env.DB, viewer, parent))) parent = undefined;
  const project = parent ? parent.project : chosenProject;
  if (!(await canSeeProject(c.env.DB, viewer, project)) || !(await canEditProject(c.env.DB, viewer, project))) {
    return c.text("Only the owner and this project's editors can add pages to it.", 403);
  }
  // A page under another one takes on its restrictions, so it needs a parent its writer may change.
  if (parent && !(await canEditPage(c.env.DB, viewer, parent)))
    return c.text("Only the people who may change that page can add pages under it.", 403);
  // What it starts from: a built-in template, or a template page of the same project.
  const chosen = typeof form["template"] === "string" ? form["template"] : "blank";
  let markdown: string;
  let labels: string[];
  if (chosen.startsWith("page:")) {
    const source = await getArtifact(c.env.DB, chosen.slice(5));
    const sourceVersion =
      source && source.project === project && (await canSeePage(c.env.DB, viewer, source))
        ? await getVersion(c.env.DB, source.id, source.current_version)
        : null;
    const file = sourceVersion?.entry.endsWith(".md") ? sourceVersion.files[sourceVersion.entry] : undefined;
    const text = file ? await (await c.env.BLOBS.get(blobKey(file.sha256)))?.text() : undefined;
    if (!source || text === undefined) return c.text("That template is not a Markdown page of this project.", 400);
    markdown = fromTemplatePage(text, title.data);
    labels = ((await labelsOf(c.env.DB, [source.id])).get(source.id) ?? []).filter(
      (l) => l !== TEMPLATE_LABEL && l !== DESIGN_LABEL,
    );
  } else {
    // Only the owner tells agents how to make pages.
    const template =
      [...BUILT_IN_TEMPLATES, ...(viewer.role === "root" ? [DESIGN_TEMPLATE] : [])].find((t) => t.id === chosen) ??
      BUILT_IN_TEMPLATES[0]!;
    markdown = template.body(title.data, new Date().toISOString().slice(0, 10));
    labels = template.labels;
  }
  const id = randomId();
  await createArtifact(c.env.DB, id, {
    title: title.data,
    description: undefined,
    project: project ?? undefined,
    parent: parent?.id,
    entry: "index.md",
    files: { "index.md": await storeMarkdown(c, markdown) },
    allowConnect: [],
    deviceId: await browserDevice(c),
    text: markdown,
    links: markdownLinks(markdown, c.get("config").origin),
    labels,
  });
  await audit(c.var.work, "artifact.create", { type: "artifact", id }, { metadata: { version: 1, browser: true } });
  indexLater(semanticEnv(c.env), c.executionCtx, id);
  await attempt("activity", async () => {
    await record(c.env.DB, {
      artifactId: id,
      project,
      kind: "created",
      actor: { userId: viewer.userId, name: viewer.name },
      version: 1,
    });
    await setWatch(c.env.DB, viewer.userId, pageTarget(id), true);
  });
  return c.redirect(`/a/${id}/edit`, 303);
});

export const EDIT_STYLES = `
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; background: var(--bg); color: var(--text); font: 400 var(--text-sm)/1.4 var(--font-sans); }
.bar { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border); }
.bar input[name=title] { flex: 1; min-width: 180px; font: 600 var(--text-md) var(--font-sans); padding: 6px var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
.bar select, .bar button, .bar a.btn { font: inherit; padding: 6px var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); text-decoration: none; cursor: pointer; }
.bar button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text, #fff); }
.status { color: var(--text-2); min-width: 0; }
.status.error { color: var(--negative, #c0362c); }
.who { color: var(--accent); font-weight: 600; min-width: 0; }
iframe { flex: 1; width: 100%; border: 0; background: #fff; }
@media (prefers-color-scheme: dark) { iframe { background: #1c1c1b; } }
`;

/** Who may write a page in the browser: it is Markdown, and the viewer is the owner or an editor of its project. */
async function writable(
  c: Context<AppEnv>,
  id: string,
): Promise<{ artifact: ArtifactRow; version: VersionRow } | Response> {
  const artifact = await editable(c, id);
  if (artifact instanceof Response) return artifact;
  const version = await getVersion(c.env.DB, id, artifact.current_version);
  if (!version) return c.notFound();
  if (!/\.(md|html?)$/i.test(version.entry)) return c.text("This page cannot be changed in the browser.", 400);
  return { artifact, version };
}

editScreen.get("/a/:id/edit", passkeyed, async (c) => {
  const id = c.req.param("id");
  const found = await writable(c, id);
  if (found instanceof Response) return found;
  if (!found.version.entry.endsWith(".md")) return sourceEditor(c, found.artifact, found.version);
  const { artifact, version } = found;
  const viewer = c.get("viewer");
  // Only the pages this person may see are offered, to link to, to list or to embed.
  const access = await accessFor(c.env.DB, viewer);
  const tree = artifact.project
    ? (await listProjectPages(c.env.DB, artifact.project)).filter((r) => !access.hiddenPages.has(r.id))
    : [];
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, viewer.userId);
  const [inUse, embeddable] = await Promise.all([
    labelCounts(c.env.DB, access),
    markdownPages(c.env.DB, artifact.project).then((rows) =>
      rows.filter((r) => r.id !== id && !access.hiddenPages.has(r.id)),
    ),
  ]);
  const nonce = c.get("nonce");
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`Editing ${artifact.title}`}</title>
        <style>{raw(TOKENS + EDIT_STYLES)}</style>
      </head>
      <body>
        <div class="bar">
          <input name="title" id="title" value={artifact.title} maxlength={200} autocomplete="off" aria-label="Title" />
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

/** The Markdown of a version of a page written in Markdown. */
async function markdownOf(c: Context<AppEnv>, id: string, version: number): Promise<string | undefined> {
  const row = await getVersion(c.env.DB, id, version);
  const file = row?.entry.endsWith(".md") ? row.files[row.entry] : undefined;
  return file ? await (await c.env.BLOBS.get(blobKey(file.sha256)))?.text() : undefined;
}

/** Saves a page written in the browser as a new version. */
editScreen.post("/a/:id/edit", passkeyed, fromScript, async (c) => {
  const id = c.req.param("id");
  const found = await writable(c, id);
  if (found instanceof Response)
    return found instanceof Response && found.status < 500
      ? c.json({ error: await found.text() }, found.status as 400)
      : found;
  const { artifact, version } = found;
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "The request is not JSON." }, 400);
  }
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]!.message }, 400);
  const { base_version } = parsed.data;
  // Filling in a page never changes its title.
  const title = (!parsed.data.autosave && parsed.data.title) || artifact.title;
  // The page became HTML after it was opened, or Markdown: it has no place for what was written.
  const outOfDate = async () =>
    c.json(
      {
        error: "version_conflict",
        current_version: artifact.current_version,
        by: await savedBy(c, id, artifact.current_version),
      },
      409,
    );
  if (!version.entry.endsWith(".md"))
    return parsed.data.files ? saveSource(c, found, { ...parsed.data, title }) : outOfDate();
  let markdown = parsed.data.markdown;
  if (markdown === undefined) return outOfDate();
  let base = base_version;
  let merged = false;
  if (new TextEncoder().encode(markdown).length > MAX_MARKDOWN_BYTES)
    return c.json({ error: "A page is at most 1 MB of text." }, 413);
  if (base_version !== artifact.current_version) {
    // Saved meanwhile: merge this text into the latest, when asked to and when both can be read.
    const latest = artifact.current_version;
    const [was, now] = parsed.data.merge
      ? await Promise.all([markdownOf(c, id, base_version), markdownOf(c, id, latest)])
      : [];
    const by = await savedBy(c, id, latest);
    const result = was !== undefined && now !== undefined ? merge3(was, markdown, now, sidesOf(latest, by)) : undefined;
    if (!result || result.conflicts > 0) {
      return c.json(
        {
          error: "version_conflict",
          current_version: latest,
          by,
          ...(result ? { merged: result.text, conflicts: result.conflicts } : {}),
        },
        409,
      );
    }
    markdown = result.text;
    base = latest;
    merged = true;
  }
  if (
    parsed.data.merge &&
    hasConflictMarks(markdown) &&
    !hasConflictMarks((await blobText(c, version.files[version.entry]!.sha256)) ?? "")
  ) {
    return c.json(
      { error: "The text still has conflict marks (<<<<<<< and >>>>>>>). Keep what should stay and remove them." },
      400,
    );
  }
  const file = await storeMarkdown(c, markdown);
  // Merged with a save made meanwhile: the text as saved, for the page being filled in to go on from.
  const answer = (saved: number) => c.json({ version: saved, merged, ...(merged ? { markdown } : {}) });
  if (await nothingNew(c, id, title === artifact.title && file.sha256 === version.files[version.entry]!.sha256))
    return answer(version.version);
  const added = await addVersion(c.env.DB, id, base, {
    title,
    description: artifact.description ?? undefined,
    entry: version.entry,
    files: { ...version.files, [version.entry]: file },
    allowConnect: version.allow_connect,
    deviceId: await browserDevice(c),
    text: markdown.slice(0, MAX_TEXT_CHARS),
    links: markdownLinks(markdown, c.get("config").origin),
  });
  if (!added)
    return c.json(
      { error: "version_conflict", current_version: (await getArtifact(c.env.DB, id))?.current_version ?? base + 1 },
      409,
    );
  await audit(
    c.var.work,
    "artifact.update",
    { type: "artifact", id },
    {
      metadata: {
        version: base + 1,
        browser: true,
        merged,
        ...(parsed.data.autosave ? { autosave: true } : {}),
      },
    },
  );
  indexLater(semanticEnv(c.env), c.executionCtx, id);
  const viewer = c.get("viewer");
  await attempt("activity", async () => {
    // Filling in saves at every pause: the same person's "updated" of a moment ago is brought up to date.
    if (!(parsed.data.autosave && (await refreshUpdate(c.env.DB, id, viewer.userId, base + 1)))) {
      await record(c.env.DB, {
        artifactId: id,
        project: artifact.project,
        kind: "updated",
        actor: { userId: viewer.userId, name: viewer.name },
        version: base + 1,
      });
    }
    await setWatch(c.env.DB, viewer.userId, pageTarget(id), true);
    await leave(c.env.DB, id, viewer.userId);
  });
  return answer(base + 1);
});

/** An open editor says it is still open; the answer says who else edits and the latest version. */
editScreen.post("/a/:id/presence", passkeyed, fromScript, async (c) => {
  const id = c.req.param("id");
  const found = await writable(c, id);
  if (found instanceof Response) return c.json({ error: "not allowed" }, 403);
  const viewer = c.get("viewer");
  await beat(c.env.DB, id, viewer);
  return c.json({
    version: found.artifact.current_version,
    editing: await editing(c.env.DB, id, viewer.userId),
    every: BEAT_SECONDS,
  });
});

editScreen.delete("/a/:id/presence", passkeyed, fromScript, async (c) => {
  await leave(c.env.DB, c.req.param("id"), c.get("viewer").userId);
  return c.json({ ok: true });
});
