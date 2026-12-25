import { Hono } from "hono";
import type { AppEnv, Viewer } from "../../core/app.ts";
import { CsrfField, Page, Time } from "../../ui/layout.tsx";
import { cancelInvites, INVITE_DAYS, inviteViewer } from "../invites.ts";
import { revoke } from "../pairing.ts";
import { fromForm, onlyOwner } from "../session.ts";
import type { DeviceRow, UserWithPasskeys } from "../store.ts";
import { removeUser } from "../users.ts";

/** The parts about people and computers on the owner's settings page, and what their buttons do. At /settings. */
export const accountSettings = new Hono<AppEnv>();

export function PeopleSection({
  users,
  invites,
  viewer,
}: {
  users: UserWithPasskeys[];
  /** How many links wait for somebody to use them. */
  invites: number;
  viewer: Viewer;
}) {
  return (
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
        {users.map((user) => (
          <li>
            <div class="main">
              <span class="title">{user.name}</span>
              {user.id === viewer.userId && <span class="muted small"> (you)</span>}{" "}
              <span class={`badge ${user.role === "root" ? "accent" : ""}`}>
                {user.role === "root" ? "Owner" : "Viewer"}
              </span>
              <div class="desc">
                {user.passkeys} passkey{user.passkeys === 1 ? "" : "s"} · joined <Time iso={user.created_at} />
              </div>
            </div>
            <div class="side">
              {user.id !== viewer.userId && (
                <form class="inline" method="post" action={`/settings/users/${user.id}/remove`}>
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
      {invites > 0 && (
        <div class="field-row" style="align-items:center;margin-top:var(--space-3)">
          <span class="muted small" style="flex:1">
            {invites} invite link{invites === 1 ? " is" : "s are"} not used yet.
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
  );
}

accountSettings.post("/invites", onlyOwner, fromForm, async (c) => {
  const { viewer } = c.var;
  const url = await inviteViewer(c.var.work, viewer.userId);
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

accountSettings.post("/invites/revoke", onlyOwner, fromForm, async (c) => {
  await cancelInvites(c.var.work);
  return c.redirect("/settings#people", 303);
});

accountSettings.post("/users/:id/remove", onlyOwner, fromForm, async (c) => {
  await removeUser(c.var.work, c.req.param("id"), c.var.viewer.userId);
  return c.redirect("/settings#people", 303);
});

export const DevicesSection = ({ devices, csrf }: { devices: DeviceRow[]; csrf: string }) => (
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
      {devices.length === 0 && <li class="empty">No devices yet.</li>}
      {devices.map((device) => (
        <li>
          <div class="main">
            <div class="title">{device.name}</div>
            <div class="desc">
              Added <Time iso={device.created_at} />
              {device.last_used_at && (
                <>
                  {" · last used "}
                  <Time iso={device.last_used_at} />
                </>
              )}
            </div>
          </div>
          <div class="side">
            <form class="inline" method="post" action={`/settings/devices/${device.id}/revoke`}>
              <CsrfField token={csrf} />
              <button class="danger" type="submit">
                Revoke
              </button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

accountSettings.post("/devices/:id/revoke", onlyOwner, fromForm, async (c) => {
  await revoke(c.var.work, c.req.param("id"));
  return c.redirect("/settings#devices", 303);
});
