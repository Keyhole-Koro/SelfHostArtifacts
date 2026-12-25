import type { Context } from "hono";
import { raw } from "hono/html";
import type { AppEnv } from "../../core/app.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { freshName, START_FRESH_FRAME, TAKE_LINE } from "../../render/frame.ts";
import { editableFiles, SOURCE_PATH } from "../../render/source.ts";
import { TOKENS } from "../../ui/layout.tsx";
import { BEAT_SECONDS } from "../presence.ts";
import type { ArtifactRow, VersionRow } from "../store.ts";
import { EDIT_STYLES, NEW_TITLE } from "./editor.ts";

/** An HTML page's source, in the sandbox, with the files to choose from and a preview. */
export async function sourceEditor(c: Context<AppEnv>, page: ArtifactRow, version: VersionRow) {
  const id = page.id;
  const viewer = c.var.viewer;
  const files = editableFiles(version.files, version.entry);
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, viewer.userId);
  const nonce = c.var.nonce;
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
          {files.length > 1 && (
            <select id="file" aria-label="File to change">
              {files.map((f) => (
                <option value={f}>{f}</option>
              ))}
            </select>
          )}
          <button type="button" id="preview-toggle" aria-pressed="false" title="Show the page as it is being edited">
            Preview
          </button>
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
          src={`/c/${token}/${SOURCE_PATH}`}
          sandbox={SANDBOX_FLAGS}
          title="Source"
          name={freshName()}
        />
        <script nonce={nonce}>{raw(START_FRESH_FRAME)}</script>
        <script nonce={nonce}>
          {raw(`
${TAKE_LINE}const frame = document.getElementById("editor"), status = document.getElementById("status"), who = document.getElementById("who");
const headers = { "content-type": "application/json", "x-csrf": ${JSON.stringify(viewer.csrf)} };
${NEW_TITLE}const presence = ${JSON.stringify(`/a/${id}/presence`)}, tokenUrl = ${JSON.stringify(`/a/${id}/token?v=${version.version}`)};
// base: the version the files were read from. bases: the later one a file goes on from, after its merge.
// newest: the last version this page has told of.
const base = ${version.version}, bases = {};
let newest = base, waiting = null;
const pick = document.getElementById("file");
const tell = takeLine(frame, ${JSON.stringify(token)}, (d) => {
  if (d.type === "artifact:files" && waiting) { waiting(d.files || {}); waiting = null; }
  if (d.type === "artifact:opened" && pick && typeof d.path === "string") pick.value = d.path;
});
const changed = () => new Promise((ok, fail) => {
  waiting = ok;
  tell({ type: "artifact:get-files" });
  setTimeout(() => { if (waiting) { waiting = null; fail(new Error("The editor did not answer.")); } }, 5000);
});
if (pick) pick.addEventListener("change", () => tell({ type: "artifact:open", path: pick.value }));
const toggle = document.getElementById("preview-toggle");
toggle.addEventListener("click", () => {
  const on = toggle.getAttribute("aria-pressed") !== "true";
  toggle.setAttribute("aria-pressed", String(on));
  tell({ type: "artifact:preview", on });
});
// The editor's link to the page's files lasts ten minutes: hand it a fresh one before then.
setInterval(async () => {
  try {
    const res = await fetch(tokenUrl, { credentials: "same-origin" });
    if (!res.ok) return;
    const { src } = await res.json();
    tell({ type: "artifact:root", root: new URL(src.slice(0, src.indexOf("/", 3) + 1), location.href).href });
  } catch {}
}, 8 * 60 * 1000);
const beat = async () => {
  try {
    const res = await fetch(presence, { method: "POST", credentials: "same-origin", headers, body: "{}" });
    if (!res.ok) return;
    const s = await res.json();
    const parts = [];
    if (s.editing.length) parts.push(s.editing.join(", ") + (s.editing.length === 1 ? " is" : " are") + " editing too");
    if (s.version > newest) parts.push("v" + s.version + " was saved meanwhile: saving merges your changes into it");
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
    const body = JSON.stringify({ base_version: base, file_bases: bases, title: newTitle(), files: await changed(), merge: true });
    const res = await fetch(location.pathname, { method: "POST", credentials: "same-origin", headers, body });
    const out = await res.json().catch(() => ({}));
    if (res.ok) { location.href = ${JSON.stringify(`/a/${id}`)}; return; }
    status.className = "status error";
    if (res.status === 409 && out.merged_files) {
      // Both changed the same lines: the merged files, with both sides marked, go into the editor. The
      // others stay as they were read, so what someone else changed in them is still merged later.
      newest = out.current_version;
      for (const p of Object.keys(out.merged_files)) bases[p] = newest;
      tell({ type: "artifact:set-files", files: out.merged_files });
      status.textContent = (out.conflicts === 1 ? "1 part" : out.conflicts + " parts") + " changed both by you and in v" + out.current_version + " by " + out.by
        + ". Both are marked in the source: keep what should stay, delete the <<<<<<<, ======= and >>>>>>> lines, and save.";
      who.hidden = true;
      return;
    }
    status.textContent = res.status === 409
      ? "Version " + out.current_version + " was saved meanwhile by " + (out.by || "someone") + " and could not be merged. Copy your changes, reload, and make them again."
      : (out.error || "Saving failed.");
  } catch (e) { status.className = "status error"; status.textContent = e.message; }
});`)}
        </script>
      </body>
    </html>,
  );
}
