import type { Child } from "hono/jsx";

/** The words of the start page, a project's pages, label lists and the feeds, kept in one place. */
export const LIST = {
  site: "Artifacts",
  directoryLead: (projects: number, pages: number) =>
    `${projects} ${projects === 1 ? "project" : "projects"} · ${pages} ${pages === 1 ? "page" : "pages"}`,
  pages: (n: number) => `${n} ${n === 1 ? "page" : "pages"}`,
  openIssues: (n: number) => `${n} open ${n === 1 ? "issue" : "issues"}`,
  updated: (when: Child): Child => <>updated {when}</>,
  noProject: "Pages without a project",
  noProjectNote: "Pages that are in no project yet",
  projects: "Projects",
  recent: "Recently changed",
  allActivity: "All activity",
  allPages: (n: number) => `All ${n} pages, newest first →`,
  labels: "Labels",
  backToProjects: "← All projects",
  filter: "Filter by title",
  noMatch: "No page matches.",
  allTitle: "All pages",
  allLead: (n: number) => `${n} ${n === 1 ? "page" : "pages"}, newest first`,
  labelTitle: (l: string) => `Pages labeled ${l}`,
  labelLead: (n: number, project: string | null | undefined) =>
    `${n} ${n === 1 ? "page" : "pages"}${project === undefined ? "" : project === null ? " without a project" : ` in ${project}`}`,
  clearLabel: "Take the label off",
  clearLabelTitle: "Show every page again",
  labeled: (l: string) => `Pages labeled ${l}`,
  projectPages: (p: string) => `Pages in ${p}`,
  front: (p: string) => `${p} front page`,
  everyone: "Everyone can see it",
  members: "Members only",
  settings: "Settings",
  watch: "Watch this project",
  watching: "✓ Watching this project",
  watchTitle: "Hear about every new page, change and comment in this project",
  stopTitle: "Stop hearing about this project",
  newPage: "+ New page",
  newTitle: "Title of the new page",
  under: "Put it under",
  top: (p: string) => `Top of ${p}`,
  startWriting: "Start writing",
  readOnly: "You can read and comment here. To write pages, ask the owner to make you an editor of this project.",
  nothingYet: "Nothing published yet",
  nothingBody: (code: Child): Child => (
    <>
      Ask an agent for a page, for example “turn this CSV into a dashboard page”. It publishes with the {code} tool and
      the page appears here.
    </>
  ),
  noPageHere: "No page here.",
  showAll: "Show all pages",
  recentActivity: "Recent activity",
  external: "external",
  externalTitle: (hosts: string) => `May connect to ${hosts}`,
  publicBadge: "public link",
  publicTitle: (until: string) => `Anyone with the link can read it until ${until}`,
  threads: (n: number) => `${n} ${n === 1 ? "comment" : "comments"}`,
  openTitle: "Open comment threads",
  // Feeds
  activityTitle: "Activity",
  activityLead: "What changed lately, on every page you can see.",
  activityProjectLead: (p: string) => `What changed lately in ${p}.`,
  everything: "Everything",
  older: "Older →",
  notificationsTitle: "Notifications",
  notificationsLead: "What happened on pages you watch, in threads you wrote in, and where someone mentioned you.",
  markAll: "Mark all as read",
  nothingNotified: "Nothing yet. Watch a page or a project to hear about its changes and comments.",
  reason: { mentioned: "mentioned you", thread: "in your thread", watching: "you watch it" } as Record<string, string>,
  did: {
    created: (who: string, page: Child): Child => (
      <>
        {who} made {page}
      </>
    ),
    updated: (who: string, page: Child): Child => (
      <>
        {who} changed {page}
      </>
    ),
    commented: (who: string, page: Child): Child => (
      <>
        {who} commented on {page}
      </>
    ),
    replied: (who: string, page: Child): Child => (
      <>
        {who} replied on {page}
      </>
    ),
    resolved: (who: string, page: Child): Child => (
      <>
        {who} resolved a thread on {page}
      </>
    ),
  },
  changes: "see changes",
};
