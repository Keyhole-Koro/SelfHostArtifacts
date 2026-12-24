import { Hono } from "hono";
import { raw } from "hono/html";
import { canSeePage } from "../../access/access.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { DIFF_STYLES } from "../../ui/diff.ts";
import { Page } from "../../ui/layout.tsx";
import { getArtifact, listVersions } from "../store.ts";

export const diffScreen = new Hono<AppEnv>();

/**
 * Two versions' text as one list of lines: removed, added, and the unchanged ones around them.
 * The browser compares them; the Worker only hands out the texts.
 */
diffScreen.get("/a/:id/diff", signedIn, async (c) => {
  const id = c.req.param("id");
  const artifact = await getArtifact(c.env.DB, id);
  const viewer = c.get("viewer");
  if (!artifact || !(await canSeePage(c.env.DB, viewer, artifact))) return c.notFound();
  const versions = await listVersions(c.env.DB, id);
  const pick = (q: string | undefined, fallback: number) =>
    versions.some((v) => v.version === Number(q)) ? Number(q) : fallback;
  const to = pick(c.req.query("to"), artifact.current_version);
  const from = pick(c.req.query("from"), versions.find((v) => v.version < to)?.version ?? to);
  return c.html(
    <Page title={`${artifact.title} · Compare`} viewer={viewer}>
      <style>{raw(DIFF_STYLES)}</style>
      <div class="page-head">
        <div>
          <h1>{artifact.title}</h1>
          <p class="lead">
            What changed in the page's text. <a href={`/a/${id}`}>Back to the page</a>
          </p>
        </div>
      </div>
      <form class="diff-pick" method="get">
        <label>
          From{" "}
          <select name="from">
            {versions.map((v) => (
              <option value={String(v.version)} selected={v.version === from}>
                v{v.version}
              </option>
            ))}
          </select>
        </label>
        <label>
          to{" "}
          <select name="to">
            {versions.map((v) => (
              <option value={String(v.version)} selected={v.version === to}>
                v{v.version}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Compare</button>
      </form>
      <div class="diff" id="diff" aria-live="polite">
        <div class="gap">Comparing…</div>
      </div>
      <script nonce={c.get("nonce")}>
        {raw(`
const from = ${from}, to = ${to}, base = ${JSON.stringify(`/a/${id}/text?v=`)};
const box = document.getElementById("diff");
const row = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; };
// Longest common subsequence of lines; a text is at most 100,000 characters.
function diff(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 4e6) return [...a.map((t) => ["del", t]), ...b.map((t) => ["add", t])];
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push(["same", a[i]]); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push(["del", a[i++]]);
    else out.push(["add", b[j++]]);
  }
  while (i < n) out.push(["del", a[i++]]);
  while (j < m) out.push(["add", b[j++]]);
  return out;
}
(async () => {
  const [x, y] = await Promise.all([from, to].map(async (v) => { const r = await fetch(base + v, { credentials: "same-origin" }); return r.ok ? (await r.json()).text : null; }));
  box.replaceChildren();
  if (x === null || y === null) {
    box.append(row("gap", "No text was recorded for v" + (x === null ? from : to) + ": it was published before versions kept their text, or by an older artifact CLI."));
    return;
  }
  const lines = diff(x.split("\\n"), y.split("\\n"));
  if (!lines.some(([k]) => k !== "same")) { box.append(row("gap", "The text did not change.")); return; }
  // Unchanged lines more than 2 away from a change fold into one row.
  const near = lines.map((_, k) => lines.slice(Math.max(0, k - 2), k + 3).some(([t]) => t !== "same"));
  let skipped = 0;
  const flush = () => { if (skipped) { box.append(row("gap", skipped + " unchanged line" + (skipped === 1 ? "" : "s"))); skipped = 0; } };
  lines.forEach(([kind, text], k) => {
    if (kind === "same" && !near[k]) { skipped++; return; }
    flush();
    box.append(row(kind, text));
  });
  flush();
})();`)}
      </script>
    </Page>,
  );
});
