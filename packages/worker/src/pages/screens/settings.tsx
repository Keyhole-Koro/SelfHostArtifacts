import { Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, fromScript, onlyOwner } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { audit } from "../../core/audit.ts";
import { type Env, semanticEnv } from "../../core/env.ts";
import { Refusal } from "../../core/refusal.ts";
import { DesignRows, WriteDesign } from "../../ui/design.tsx";
import { jsonInScript } from "../../ui/inline.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import type { DesignPage } from "../design.ts";
import type { ArtifactWithVersion, ProjectStats } from "../lists.ts";
import { INDEX_BATCH, indexPending, pendingPages, semanticOn } from "../semantic.ts";
import { type ArtifactRow, restoreArtifact, revokeConnect } from "../store.ts";

/** The parts about pages on the owner's settings page, and what their buttons do. At /settings. */
export const pageSettings = new Hono<AppEnv>();

export function DesignSection({
  pages,
  projects,
  csrf,
}: {
  pages: DesignPage[];
  projects: ProjectStats[];
  csrf: string;
}) {
  const names = projects.flatMap(({ project }) => project ?? []).sort((a, b) => a.localeCompare(b));
  const without = [null, ...names].filter((name) => !pages.some(({ project }) => project === name));
  return (
    <section class="section" id="design">
      <div class="section-head">
        <div>
          <h2>Design instructions</h2>
          <p>
            How you want pages to look and read, in your own words. Agents get them before they write a page, and follow
            them before the design skill that comes with <code>artifact</code>. Where they differ, a project's own
            count.
          </p>
        </div>
      </div>
      <DesignRows pages={pages} />
      <WriteDesign csrf={csrf} projects={without} />
    </section>
  );
}

export const ExternalSection = ({ pages, csrf }: { pages: ArtifactWithVersion[]; csrf: string }) => (
  <section class="section" id="external">
    <div class="section-head">
      <div>
        <h2>External access</h2>
        <p>
          Artifacts that may send requests to other hosts. Removing access lasts until the artifact is published again
          with it.
        </p>
      </div>
    </div>
    <ul class="rows">
      {pages.length === 0 && <li class="empty">No artifact talks to other hosts.</li>}
      {pages.map((page) => (
        <li>
          <div class="main">
            <a class="title" href={`/a/${page.id}`}>
              {page.title}
            </a>
            <div class="desc">{page.allow_connect.join(", ")}</div>
          </div>
          <div class="side">
            <form class="inline" method="post" action={`/settings/connect/${page.id}/revoke`}>
              <CsrfField token={csrf} />
              <button class="danger" type="submit">
                Remove access
              </button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

pageSettings.post("/connect/:id/revoke", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await revokeConnect(c.env.DB, id);
  await audit(c.var.work, "artifact.external_access_revoke", { type: "artifact", id });
  return c.redirect("/settings#external", 303);
});

/** How far the pages are indexed for search by meaning; undefined where that is off. */
export const indexState = async (env: Env) => (semanticOn(semanticEnv(env)) ? pendingPages(env.DB, 0) : undefined);

export function SearchSection({
  index,
  csrf,
  nonce,
}: {
  index: Awaited<ReturnType<typeof indexState>>;
  csrf: string;
  nonce: string;
}) {
  const left = index?.left ?? 0;
  return (
    <section class="section" id="search">
      <div class="section-head">
        <div>
          <h2>Search by meaning</h2>
          <p class="muted small" style="margin:0">
            {index
              ? `Pages are found by meaning as well as by their words. ${index.total - left} of ${index.total} pages are indexed; a page is indexed again when it changes.`
              : "Off: the Worker has no Workers AI or Vectorize binding. Search goes by words."}
          </p>
        </div>
        {left > 0 && (
          <button type="button" id="index-pages" class="primary">
            Index {left} {left === 1 ? "page" : "pages"}
          </button>
        )}
      </div>
      {left > 0 && (
        <>
          <p class="muted small" id="index-status" aria-live="polite">
            Pages published before this was added are indexed {INDEX_BATCH} at a time, and the daily cleanup indexes
            some as well. Pages from before search kept their text need <code>artifact reindex</code> first.
          </p>
          <script nonce={nonce}>
            {raw(`
const button = document.getElementById("index-pages"), status = document.getElementById("index-status");
button.addEventListener("click", async () => {
  button.disabled = true;
  for (;;) {
    const res = await fetch("/settings/search/index", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf": ${jsonInScript(csrf)} }, body: "{}" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { status.textContent = out.error || "Indexing failed."; button.disabled = false; return; }
    status.textContent = (out.total - out.left) + " of " + out.total + " pages indexed.";
    if (out.left === 0 || out.indexed === 0) { button.textContent = "Done"; return; }
  }
});`)}
          </script>
        </>
      )}
    </section>
  );
}

/** Indexes the next few pages. The script above asks again until none is left. */
pageSettings.post("/search/index", onlyOwner, fromScript, async (c) => {
  const env = semanticEnv(c.env);
  if (!semanticOn(env)) throw new Refusal(400, "off", "Search by meaning is off.");
  try {
    return c.json(await indexPending(env));
  } catch (error) {
    throw new Refusal(
      503,
      "refused",
      `Workers AI or Vectorize refused: ${String(error).slice(0, 200)}. On the free plan the daily allowance may be used up; try tomorrow.`,
    );
  }
});

export const TrashSection = ({ pages, days, csrf }: { pages: ArtifactRow[]; days: number; csrf: string }) => (
  <section class="section" id="trash">
    <div class="section-head">
      <div>
        <h2>Trash</h2>
        <p>Deleted artifacts are removed for good {days} days after deletion.</p>
      </div>
    </div>
    <ul class="rows">
      {pages.length === 0 && <li class="empty">The trash is empty.</li>}
      {pages.map((page) => (
        <li>
          <div class="main">
            <div class="title">{page.title}</div>
            <div class="desc">
              Deleted <Time iso={page.deleted_at!} />
            </div>
          </div>
          <div class="side">
            <form class="inline" method="post" action={`/settings/trash/${page.id}/restore`}>
              <CsrfField token={csrf} />
              <button class="quiet" type="submit">
                Restore
              </button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

pageSettings.post("/trash/:id/restore", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await restoreArtifact(c.env.DB, id);
  await audit(c.var.work, "artifact.restore", { type: "artifact", id });
  return c.redirect("/settings#trash", 303);
});
