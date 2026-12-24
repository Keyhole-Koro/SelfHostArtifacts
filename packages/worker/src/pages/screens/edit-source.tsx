import { MAX_TEXT_CHARS, pageLinks, pageText } from "@artifact/shared";
import type { Context } from "hono";
import { raw } from "hono/html";
import type { z } from "zod";
import type { AppEnv } from "../../core/app.ts";
import { attempt } from "../../core/attempt.ts";
import { audit } from "../../core/audit.ts";
import { utf8 } from "../../core/encoding.ts";
import { semanticEnv } from "../../core/env.ts";
import { hasConflictMarks, merge3, sidesOf } from "../../core/merge.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { freshName, START_FRESH_FRAME, TAKE_LINE } from "../../render/frame.ts";
import { TOKENS } from "../../ui/layout.tsx";
import { pageTarget, record, setWatch } from "../activity.ts";
import { BEAT_SECONDS, leave } from "../presence.ts";
import { indexLater } from "../semantic.ts";
import { editableFiles, MAX_SOURCE_BYTES, SOURCE_PATH } from "../source.ts";
import { type ArtifactRow, addVersion, getArtifact, getVersion, type VersionRow } from "../store.ts";
import { EDIT_STYLES } from "./edit.tsx";
import { blobText, browserDevice, NEW_TITLE, nothingNew, savedBy, type saveSchema, storeText } from "./saving.ts";

/** An HTML page's source, in the sandbox, with the files to choose from and a preview. */
export async function sourceEditor(c: Context<AppEnv>, artifact: ArtifactRow, version: VersionRow) {
  const id = artifact.id;
  const viewer = c.get("viewer");
  const files = editableFiles(version.files, version.entry);
  const { token } = await mintContentToken(c.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, viewer.userId);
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

/**
 * Saves the changed files of an HTML page as a new version, merged into what was saved meanwhile
 * when asked; the text and links for search come from its HTML again, as the CLI reads them.
 */
export async function saveSource(
  c: Context<AppEnv>,
  found: { artifact: ArtifactRow; version: VersionRow },
  data: z.infer<typeof saveSchema> & { title: string },
) {
  const { artifact, version } = found;
  const id = artifact.id;
  const allowed = new Set(editableFiles(version.files, version.entry));
  const mine = data.files ?? {};
  for (const [path, text] of Object.entries(mine)) {
    if (!allowed.has(path)) return c.json({ error: `${path} cannot be changed here.` }, 400);
    if (utf8(text).length > MAX_SOURCE_BYTES) return c.json({ error: `${path} is over 1 MB.` }, 413);
  }
  let base = data.base_version;
  let changes = mine;
  let merged = false;
  if (base !== artifact.current_version) {
    const latest = artifact.current_version;
    const by = await savedBy(c, id, latest);
    const versions = new Map<number, VersionRow | undefined>([[latest, version]]);
    const versionAt = async (n: number) => {
      if (!versions.has(n)) versions.set(n, await getVersion(c.env.DB, id, n));
      return versions.get(n);
    };
    if (!data.merge || !(await versionAt(base)))
      return c.json({ error: "version_conflict", current_version: latest, by }, 409);
    const out: Record<string, string> = {};
    let conflicts = 0;
    for (const [path, text] of Object.entries(mine)) {
      const was = await versionAt(data.file_bases?.[path] ?? base);
      const [before, now] = await Promise.all([
        was?.files[path] && blobText(c, was.files[path].sha256),
        version.files[path] && blobText(c, version.files[path].sha256),
      ]);
      const result =
        before !== undefined && now !== undefined ? merge3(before, text, now, sidesOf(latest, by)) : undefined;
      if (!result) return c.json({ error: "version_conflict", current_version: latest, by }, 409);
      out[path] = result.text;
      conflicts += result.conflicts;
    }
    if (conflicts > 0)
      return c.json({ error: "version_conflict", current_version: latest, by, merged_files: out, conflicts }, 409);
    changes = out;
    base = latest;
    merged = true;
  }
  const files = { ...version.files };
  for (const [path, text] of Object.entries(changes)) {
    if (
      data.merge &&
      hasConflictMarks(text) &&
      !hasConflictMarks((await blobText(c, version.files[path]!.sha256)) ?? "")
    ) {
      return c.json(
        { error: "The source still has conflict marks (<<<<<<< and >>>>>>>). Keep what should stay and remove them." },
        400,
      );
    }
    files[path] = await storeText(c, text, version.files[path]!.type);
  }
  const same =
    data.title === artifact.title && Object.keys(changes).every((p) => files[p]!.sha256 === version.files[p]!.sha256);
  if (await nothingNew(c, id, same)) return c.json({ version: version.version, merged });
  // What the page says and links to, from its HTML files, the entry first.
  const pagesHtml = [version.entry, ...Object.keys(files).filter((p) => p !== version.entry && /\.html?$/i.test(p))];
  const htmls = await Promise.all(
    pagesHtml.map(async (p) => changes[p] ?? (await blobText(c, files[p]!.sha256)) ?? ""),
  );
  const origin = c.get("config").origin;
  const added = await addVersion(c.env.DB, id, base, {
    title: data.title,
    description: artifact.description ?? undefined,
    entry: version.entry,
    files,
    allowConnect: version.allow_connect,
    deviceId: await browserDevice(c),
    text: htmls.map(pageText).join("\n").slice(0, MAX_TEXT_CHARS),
    links: [...new Set(htmls.flatMap((h) => pageLinks(h, origin)))].slice(0, 1000),
  });
  if (!added)
    return c.json(
      { error: "version_conflict", current_version: (await getArtifact(c.env.DB, id))?.current_version ?? base + 1 },
      409,
    );
  const viewer = c.get("viewer");
  await audit(
    c.var.work,
    "artifact.update",
    { type: "artifact", id },
    {
      metadata: {
        version: base + 1,
        browser: true,
        merged,
        files: Object.keys(changes).length,
      },
    },
  );
  indexLater(semanticEnv(c.env), c.executionCtx, id);
  await attempt("activity", async () => {
    await record(c.env.DB, {
      artifactId: id,
      project: artifact.project,
      kind: "updated",
      actor: { userId: viewer.userId, name: viewer.name },
      version: base + 1,
    });
    await setWatch(c.env.DB, viewer.userId, pageTarget(id), true);
    await leave(c.env.DB, id, viewer.userId);
  });
  return c.json({ version: base + 1, merged });
}
