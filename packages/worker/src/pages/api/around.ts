import type { ActivityResponse, DesignResponse, ProjectListResponse, SearchResponse } from "@codesk/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { limitOf } from "../../core/request.ts";
import { projectNamed } from "../../projects/projects.ts";
import { listActivity } from "../activity.ts";
import { blobKey } from "../blobs.ts";
import { designPages, MAX_DESIGN_CHARS } from "../design.ts";
import { kindsPages } from "../diagram-kinds.ts";
import { pageUrl } from "../links.ts";
import { listProjects } from "../lists.ts";
import { MARK_END, MARK_START, search } from "../search.ts";

export const aroundApi = new Hono<AppEnv>();

/** Pages whose title, description or text has every word of `q`. An agent sees every project. */
aroundApi.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").slice(0, 200);
  const hits = await search(c.env, c.var.work.actor, q, limitOf(c, 20, 100));
  return c.json<SearchResponse>({
    results: hits.map((h) => ({
      id: h.id,
      url: pageUrl(c, h.id),
      title: h.title,
      project: h.project,
      updated_at: h.updated_at,
      snippet: h.snippet.replaceAll(MARK_START, "[[").replaceAll(MARK_END, "]]"),
      match: h.match,
    })),
  });
});

/** What changed lately: everywhere, in one project (?project=) or on one page (?page=). */
aroundApi.get("/activity", async (c) => {
  const rows = await listActivity(c.var.work, {
    project: (await projectNamed(c.env.DB, c.req.query("project"))) || undefined,
    pageId: c.req.query("page") || undefined,
    limit: limitOf(c, 30, 200),
  });
  return c.json<ActivityResponse>({
    activity: rows.map((a) => ({
      at: a.at,
      kind: a.kind,
      actor: a.actor_name,
      by_agent: a.actor_device !== null,
      by_owner: a.by_owner === 1,
      agent_of: a.agent_of,
      page: { id: a.artifact_id, url: pageUrl(c, a.artifact_id), title: a.title, project: a.project },
      version: a.version,
      comment_id: a.comment_id,
    })),
  });
});

/** The owner's own design instructions: for every page, and for the pages of ?project=. And their kinds of diagram. */
aroundApi.get("/design", async (c) => {
  const { DB } = c.env;
  const project = (await projectNamed(DB, c.req.query("project")?.trim())) || null;
  const [found, kinds] = await Promise.all([designPages(DB, { project }), kindsPages(DB)]);
  const leftOut = <Why>(those: readonly { id: string; unused?: Why }[]) =>
    those.flatMap(({ id, unused }) => (unused ? [{ url: pageUrl(c, id), why: unused }] : []));
  const pages = await Promise.all(
    found
      .filter((p) => !p.unused)
      .map(async (p) => {
        const text = (await (await c.env.BLOBS.get(blobKey(p.file.sha256)))?.text()) ?? "";
        return {
          id: p.id,
          url: pageUrl(c, p.id),
          title: p.title,
          project: p.project,
          version: p.version,
          updated_at: p.updated_at,
          text: text.slice(0, MAX_DESIGN_CHARS),
          ...(text.length > MAX_DESIGN_CHARS ? { cut: true as const } : {}),
        };
      }),
  );
  return c.json<DesignResponse>({
    pages,
    left_out: leftOut(found),
    diagrams: {
      kinds: kinds.flatMap(({ id, title, description, names }) =>
        names.map((name) => ({ name, url: pageUrl(c, id), title, description })),
      ),
      left_out: leftOut(kinds),
    },
  });
});

aroundApi.get("/projects", async (c) => {
  const projects = await listProjects(c.var.work);
  return c.json<ProjectListResponse>({ projects: projects.map(({ project, count }) => ({ project, count })) });
});
