import { Hono } from "hono";
import { accountSettings, DevicesSection, PeopleSection } from "../accounts/screens/settings.tsx";
import { onlyOwner } from "../accounts/session.ts";
import { countWorkingInvites, listDevices, listUsers } from "../accounts/store.ts";
import type { AppEnv } from "../core/app.ts";
import { type AuditEventRow, listRecentAuditEvents } from "../core/audit.ts";
import { designPages } from "../pages/design.ts";
import { listArtifacts, listProjects, listTrash } from "../pages/lists.ts";
import {
  DesignSection,
  ExternalSection,
  indexState,
  pageSettings,
  SearchSection,
  TrashSection,
} from "../pages/screens/settings.tsx";
import { SecretsSection } from "../secrets/settings.tsx";
import { newestSecrets } from "../secrets/store.ts";
import { Page, Time } from "../ui/layout.tsx";

/**
 * What the owner sees and changes of the whole site. Each part is in the folder of what it is about, next to what its
 * buttons do. Only the owner with a passkey gets here: the key of a computer, which may be stolen, is not enough.
 */
export const settingsScreen = new Hono<AppEnv>();
settingsScreen.route("/settings", accountSettings);
settingsScreen.route("/settings", pageSettings);

settingsScreen.get("/settings", onlyOwner, async (c) => {
  const { work, viewer, config } = c.var;
  const { csrf } = viewer;
  const { DB: db } = c.env;
  const [users, invites, devices, design, projects, secrets, connecting, index, trash, events] = await Promise.all([
    listUsers(db),
    countWorkingInvites(db, new Date().toISOString()),
    listDevices(db),
    designPages(db),
    listProjects(work),
    newestSecrets(db, 50),
    listArtifacts(work, { connecting: true, limit: 1000 }),
    indexState(c.env),
    listTrash(db),
    listRecentAuditEvents(db, 50),
  ]);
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
      <PeopleSection users={users} invites={invites} viewer={viewer} />
      <DevicesSection devices={devices} csrf={csrf} />
      <DesignSection pages={design} projects={projects} csrf={csrf} />
      <SecretsSection secrets={secrets} csrf={csrf} />
      <ExternalSection pages={connecting} csrf={csrf} />
      <SearchSection index={index} csrf={csrf} nonce={c.var.nonce} />
      <TrashSection pages={trash} days={config.trashDays} csrf={csrf} />
      <ActivitySection events={events} />
    </Page>,
  );
});

const ActivitySection = ({ events }: { events: AuditEventRow[] }) => (
  <section class="section" id="audit">
    <div class="section-head">
      <div>
        <h2>Recent security activity</h2>
        <p>Sign-ins, account and device changes, and publishing actions. The newest 50 events are shown.</p>
      </div>
    </div>
    <ul class="rows">
      {events.length === 0 && <li class="empty">No security activity has been recorded yet.</li>}
      {events.map((event) => (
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
);
