import { Hono } from "hono";
import { raw } from "hono/html";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { DIFF_STYLES } from "../../ui/diff.ts";
import { Page } from "../../ui/layout.tsx";
import { pageToSee } from "../pages.ts";
import { versionAuthors } from "../store.ts";

export const diffScreen = new Hono<AppEnv>();

/**
 * Two versions' text as one list of lines: removed, added, and the unchanged ones around them.
 * The browser compares them; the Worker only hands out the texts.
 */
diffScreen.get("/a/:id/diff", signedIn, async (c) => {
  const { id, title, current_version } = await pageToSee(c.var.work, c.req.param("id"));
  const versions = (await versionAuthors(c.env.DB, id)).map(({ version }) => version);
  const pick = (asked: string | undefined, usual: number) => (versions.includes(Number(asked)) ? Number(asked) : usual);
  const to = pick(c.req.query("to"), current_version);
  const from = pick(c.req.query("from"), versions.find((version) => version < to) ?? to);
  return c.html(
    <Page title={`${title} · Compare`} viewer={c.var.viewer}>
      <style>{raw(DIFF_STYLES)}</style>
      <div class="page-head">
        <div>
          <h1>{title}</h1>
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
              <option value={String(v)} selected={v === from}>
                v{v}
              </option>
            ))}
          </select>
        </label>
        <label>
          to{" "}
          <select name="to">
            {versions.map((v) => (
              <option value={String(v)} selected={v === to}>
                v{v}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Compare</button>
      </form>
      <div class="diff" id="diff" aria-live="polite">
        <div class="gap">Comparing…</div>
      </div>
      <script nonce={c.var.nonce}>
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
