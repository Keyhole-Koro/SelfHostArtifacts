import { Hono } from "hono";
import { raw } from "hono/html";
import { fromForm, fromScript, onlyOwner } from "../accounts/session.ts";
import { createInvite, deleteUser, getUser, INVITE_DAYS, listOpenInvites, listUsers } from "../accounts/users.ts";
import type { AppEnv } from "../core/app.ts";
import { audit, listRecentAuditEvents } from "../core/audit.ts";
import { semanticEnv } from "../core/env.ts";
import { batch, sql } from "../core/sql.ts";
import { designPages } from "../pages/design.ts";
import { listArtifacts, listProjects, listTrash } from "../pages/lists.ts";
import { INDEX_BATCH, indexPending, pendingPages, semanticOn } from "../pages/semantic.ts";
import { restoreArtifact, revokeConnect } from "../pages/store.ts";
import { SecretsSection } from "../secrets/settings.tsx";
import { newestSecrets } from "../secrets/store.ts";
import { DesignRows, WriteDesign } from "../ui/design.tsx";
import { jsonInScript } from "../ui/inline.ts";
import { CsrfField, Page, Time } from "../ui/layout.tsx";
import { revokeDeviceMembers } from "../vault/store/members.ts";

export const settingsScreen = new Hono<AppEnv>();

// Owner operations require a passkey-backed session (`owner`); a stolen publisher key is not enough.
settingsScreen.get("/settings", onlyOwner, async (c) => {
  const viewer = c.get("viewer");
  const [users, invitesOpen, devices, connecting, trash, auditEvents, secrets, design, projects] = await Promise.all([
    listUsers(c.env.DB),
    listOpenInvites(c.env.DB),
    c.env.DB.prepare(
      "select id, name, created_at, last_used_at from devices where revoked_at is null order by created_at desc",
    ).all<{
      id: string;
      name: string;
      created_at: string;
      last_used_at: string | null;
    }>(),
    listArtifacts(c.var.work, { connecting: true, limit: 1000 }),
    listTrash(c.env.DB),
    listRecentAuditEvents(c.env.DB, 50),
    newestSecrets(c.env.DB, 50),
    designPages(c.env.DB),
    listProjects(c.var.work),
  ]);
  const trashDays = c.get("config").trashDays;
  const semantic = semanticOn(semanticEnv(c.env));
  const pending = semantic ? await pendingPages(c.env.DB, 0) : { ids: [], left: 0, total: 0 };
  return c.html(
    <Page title="Settings" viewer={viewer}>
      <div class="page-head">
        <div>
          <h1>Settings</h1>
          <p class="lead">
            Who can see this site, which computers can publish, how agents make pages, and what was deleted.
          </p>
        </div>
      </div>

      <section class="section" id="people">
        <div class="section-head">
          <div>
            <h2>People</h2>
            <p>Viewers can open every artifact. Invite someone with a link; they create a passkey when they open it.</p>
          </div>
          <form method="post" action="/settings/invites">
            <CsrfField token={viewer.csrf} />
            <button class="primary" type="submit">
              Create invite link
            </button>
          </form>
        </div>
        <ul class="rows">
          {users.map((u) => (
            <li>
              <div class="main">
                <span class="title">{u.name}</span>
                {u.id === viewer.userId && <span class="muted small"> (you)</span>}{" "}
                <span class={`badge ${u.role === "root" ? "accent" : ""}`}>
                  {u.role === "root" ? "Owner" : "Viewer"}
                </span>
                <div class="desc">
                  {u.passkeys} passkey{u.passkeys === 1 ? "" : "s"} · joined <Time iso={u.created_at} />
                </div>
              </div>
              <div class="side">
                {u.id !== viewer.userId && (
                  <form class="inline" method="post" action={`/settings/users/${u.id}/remove`}>
                    <CsrfField token={viewer.csrf} />
                    <button class="danger" type="submit">
                      Remove
                    </button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
        {invitesOpen.length > 0 && (
          <div class="field-row" style="align-items:center;margin-top:var(--space-3)">
            <span class="muted small" style="flex:1">
              {invitesOpen.length} invite link{invitesOpen.length === 1 ? " is" : "s are"} not used yet.
            </span>
            <form class="inline" method="post" action="/settings/invites/revoke">
              <CsrfField token={viewer.csrf} />
              <button class="quiet" type="submit">
                Cancel unused links
              </button>
            </form>
          </div>
        )}
      </section>

      <section class="section" id="devices">
        <div class="section-head">
          <div>
            <h2>Devices</h2>
            <p>
              Computers whose agents can publish. Add one with <code>artifact login</code>. A device can also create a
              view-only browser session with <code>artifact open</code>, so revoke any you no longer use.
            </p>
          </div>
        </div>
        <ul class="rows">
          {devices.results.length === 0 && <li class="empty">No devices yet.</li>}
          {devices.results.map((d) => (
            <li>
              <div class="main">
                <div class="title">{d.name}</div>
                <div class="desc">
                  Added <Time iso={d.created_at} />
                  {d.last_used_at && (
                    <>
                      {" · last used "}
                      <Time iso={d.last_used_at} />
                    </>
                  )}
                </div>
              </div>
              <div class="side">
                <form class="inline" method="post" action={`/settings/devices/${d.id}/revoke`}>
                  <CsrfField token={viewer.csrf} />
                  <button class="danger" type="submit">
                    Revoke
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section class="section" id="design">
        <div class="section-head">
          <div>
            <h2>Design instructions</h2>
            <p>
              How you want pages to look and read, in your own words. Agents get them before they write a page, and
              follow them before the design skill that comes with <code>artifact</code>. Where they differ, a project's
              own count.
            </p>
          </div>
        </div>
        <DesignRows pages={design} />
        <WriteDesign
          csrf={viewer.csrf}
          projects={[
            null,
            ...projects.flatMap((p) => (p.project ? [p.project] : [])).sort((a, b) => a.localeCompare(b)),
          ].filter((p) => !design.some((d) => d.project === p))}
        />
      </section>

      <SecretsSection secrets={secrets} csrf={viewer.csrf} />

      <section class="section" id="external">
        <div class="section-head">
          <div>
            <h2>External access</h2>
            <p>
              Artifacts that may send requests to other hosts. Removing access lasts until the artifact is published
              again with it.
            </p>
          </div>
        </div>
        <ul class="rows">
          {connecting.length === 0 && <li class="empty">No artifact talks to other hosts.</li>}
          {connecting.map((a) => (
            <li>
              <div class="main">
                <a class="title" href={`/a/${a.id}`}>
                  {a.title}
                </a>
                <div class="desc">{a.allow_connect.join(", ")}</div>
              </div>
              <div class="side">
                <form class="inline" method="post" action={`/settings/connect/${a.id}/revoke`}>
                  <CsrfField token={viewer.csrf} />
                  <button class="danger" type="submit">
                    Remove access
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section class="section" id="search">
        <div class="section-head">
          <div>
            <h2>Search by meaning</h2>
            <p class="muted small" style="margin:0">
              {semantic
                ? `Pages are found by meaning as well as by their words. ${pending.total - pending.left} of ${pending.total} pages are indexed; a page is indexed again when it changes.`
                : "Off: the Worker has no Workers AI or Vectorize binding. Search goes by words."}
            </p>
          </div>
          {semantic && pending.left > 0 && (
            <button type="button" id="index-pages" class="primary">
              Index {pending.left} {pending.left === 1 ? "page" : "pages"}
            </button>
          )}
        </div>
        {semantic && pending.left > 0 && (
          <>
            <p class="muted small" id="index-status" aria-live="polite">
              Pages published before this was added are indexed {INDEX_BATCH} at a time, and the daily cleanup indexes
              some as well. Pages from before search kept their text need <code>artifact reindex</code> first.
            </p>
            <script nonce={c.get("nonce")}>
              {raw(`
const button = document.getElementById("index-pages"), status = document.getElementById("index-status");
button.addEventListener("click", async () => {
  button.disabled = true;
  for (;;) {
    const res = await fetch("/settings/search/index", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf": ${jsonInScript(viewer.csrf)} }, body: "{}" });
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

      <section class="section" id="trash">
        <div class="section-head">
          <div>
            <h2>Trash</h2>
            <p>Deleted artifacts are removed for good {trashDays} days after deletion.</p>
          </div>
        </div>
        <ul class="rows">
          {trash.length === 0 && <li class="empty">The trash is empty.</li>}
          {trash.map((a) => (
            <li>
              <div class="main">
                <div class="title">{a.title}</div>
                <div class="desc">
                  Deleted <Time iso={a.deleted_at!} />
                </div>
              </div>
              <div class="side">
                <form class="inline" method="post" action={`/settings/trash/${a.id}/restore`}>
                  <CsrfField token={viewer.csrf} />
                  <button class="quiet" type="submit">
                    Restore
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section class="section" id="audit">
        <div class="section-head">
          <div>
            <h2>Recent security activity</h2>
            <p>Sign-ins, account and device changes, and publishing actions. The newest 50 events are shown.</p>
          </div>
        </div>
        <ul class="rows">
          {auditEvents.length === 0 && <li class="empty">No security activity has been recorded yet.</li>}
          {auditEvents.map((event) => (
            <li>
              <div class="main">
                <div class="title">
                  <code>{event.action}</code>
                </div>
                <div class="desc">
                  {event.actor_label ?? event.actor_id ?? event.actor_type}
                  {event.target_id ? ` · ${event.target_type} ${event.target_id}` : ` · ${event.target_type}`}
                  {event.ip_address ? ` · ${event.ip_address}` : ""}
                </div>
              </div>
              <div class="side">
                {event.result !== "success" && <span class="badge warn">{event.result}</span>}
                <Time iso={event.event_at} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </Page>,
  );
});

/** Indexes the next pages for search by meaning; the settings page calls it until none are left. */
settingsScreen.post("/settings/search/index", onlyOwner, fromScript, async (c) => {
  const env = semanticEnv(c.env);
  if (!semanticOn(env)) return c.json({ error: "Search by meaning is off." }, 400);
  try {
    return c.json(await indexPending(env));
  } catch (e) {
    return c.json(
      {
        error: `Workers AI or Vectorize refused: ${String(e).slice(0, 200)}. On the free plan the daily allowance may be used up; try tomorrow.`,
      },
      503,
    );
  }
});

settingsScreen.post("/settings/invites", onlyOwner, fromForm, async (c) => {
  const viewer = c.get("viewer");
  const token = await createInvite(c.env.DB, "viewer", viewer.userId);
  await audit(c.var.work, "invite.create", { type: "invite", id: null }, { metadata: { role: "viewer" } });
  const url = `${c.get("config").origin}/invite/${token}`;
  return c.html(
    <Page title="Invite link" viewer={viewer}>
      <div class="narrow">
        <h1>Invite link</h1>
        <p class="muted small">
          Send this to the person you want to add. It works once and expires in {INVITE_DAYS} days.
        </p>
        <p class="link-box">{url}</p>
        <p class="muted small">The link is shown only now. Whoever opens it first becomes a viewer.</p>
        <p style="margin-top:var(--space-5)">
          <a href="/settings#people">← Back to settings</a>
        </p>
      </div>
    </Page>,
  );
});

settingsScreen.post("/settings/invites/revoke", onlyOwner, fromForm, async (c) => {
  const revoked = await c.env.DB.prepare("delete from invites where used_at is null").run();
  await audit(
    c.var.work,
    "invite.revoke_open",
    { type: "invite", id: null },
    { metadata: { count: revoked.meta.changes ?? 0 } },
  );
  return c.redirect("/settings#people", 303);
});

settingsScreen.post("/settings/users/:id/remove", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  if (id === c.get("viewer").userId) return c.text("You cannot remove yourself.", 400);
  const target = await getUser(c.env.DB, id);
  await deleteUser(c.env.DB, id);
  await audit(
    c.var.work,
    "user.remove",
    { type: "user", id },
    {
      metadata: {
        name: target?.name ?? "unknown",
        role: target?.role ?? "unknown",
      },
    },
  );
  return c.redirect("/settings#people", 303);
});

settingsScreen.post("/settings/devices/:id/revoke", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  const device = await c.env.DB.prepare("select name from devices where id = ?").bind(id).first<{ name: string }>();
  const now = new Date().toISOString();
  // What it could open in the vault it may have copied: the keys of those collections should be replaced (`artifact vault rotate`).
  await batch(c.env.DB, [
    sql`update devices set revoked_at = ${now} where id = ${id}`,
    revokeDeviceMembers(sql`${id}`, now),
  ]);
  await audit(c.var.work, "device.revoke", { type: "device", id }, { metadata: { name: device?.name ?? "unknown" } });
  return c.redirect("/settings#devices", 303);
});

settingsScreen.post("/settings/connect/:id/revoke", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await revokeConnect(c.env.DB, id);
  await audit(c.var.work, "artifact.external_access_revoke", { type: "artifact", id });
  return c.redirect("/settings#external", 303);
});

settingsScreen.post("/settings/trash/:id/restore", onlyOwner, fromForm, async (c) => {
  const id = c.req.param("id");
  await restoreArtifact(c.env.DB, id);
  await audit(c.var.work, "artifact.restore", { type: "artifact", id });
  return c.redirect("/settings#trash", 303);
});
