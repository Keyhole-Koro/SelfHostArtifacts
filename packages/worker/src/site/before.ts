import { Hono } from "hono";
import { onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { listHooks } from "../issues/hooks.ts";
import { projectAddress, settingsAddress } from "../ui/frame.ts";

/**
 * Where that is now for which earlier versions of the site had this address: pages, notes and bookmarks still name it.
 * The lists had plain names for what they were narrowed by, and one list was for all projects as well as for each.
 */
export function addressNow({ pathname, searchParams: asked }: URL): string | undefined {
  const [kind, names] =
    pathname === "/issues"
      ? (["issues", ["project", "state", "label", "milestone", "waiting", "view"]] as const)
      : (["pages", ["all", "label", "project"]] as const);
  if (!names.some((name) => asked.has(name))) return undefined;

  const project = asked.get("project")?.trim();
  const query = new URLSearchParams();
  const narrow = (field: string, value: string | null | undefined) => value && query.set(`${kind}.${field}`, value);
  narrow("label", asked.get("label"));
  if (kind === "issues") {
    const [state, milestone] = [asked.get("state"), asked.get("milestone")];
    const waits = state === "deciding" || asked.get("waiting") === "true";
    if (asked.get("view") === "board") query.set("as", "board");
    else if (waits) narrow("waiting", "true");
    else narrow("state", state);
    if (milestone !== "none") narrow("milestone", milestone);
  }
  const text = asked.get("q")?.trim();
  if (text) query.set("q", text);

  // The front of a project was the list of its pages.
  const isFront = kind === "pages" && project && !query.size;
  const place = (project ? projectAddress(project) : "") + (isFront ? "" : `/${kind}`);
  if (kind === "pages" && project === "") query.set("project", "");
  return query.size ? `${place}?${query}` : place;
}

export const oldAddresses = new Hono<AppEnv>();

/** What is set for issues is among the settings of their project. */
oldAddresses.get("/issues/settings", onlyOwner, async (c) => {
  const waiting = (await listHooks(c.env.DB)).find((hook) => hook.project && !hook.approved_at);
  const project = c.req.query("project") ?? waiting?.project;
  return c.redirect(project ? settingsAddress(project) : "/settings", 302);
});
