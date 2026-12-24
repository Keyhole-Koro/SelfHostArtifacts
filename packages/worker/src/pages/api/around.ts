import type { ActivityResponse, DesignResponse, ProjectListResponse, SearchResponse } from "@artifact/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { semanticEnv } from "../../core/env.ts";
import { projectNamed } from "../../projects/projects.ts";
import { listActivity } from "../activity.ts";
import { blobKey } from "../blobs.ts";
import { designPages, MAX_DESIGN_CHARS } from "../design.ts";
import { labeledSearch } from "../labels.ts";
import { artifactUrl } from "../links.ts";
import { listProjects } from "../lists.ts";
import { MARK_END, MARK_START } from "../search.ts";

export const aroundApi = new Hono<AppEnv>();

/** Pages whose title, description or text has every word of `q`. An agent sees every project. */
aroundApi.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").slice(0, 200);
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 20) || 20, 1), 100);
  const hits = await labeledSearch(semanticEnv(c.env), c.var.work.actor, q, limit);
  return c.json<SearchResponse>({
    results: hits.map((h) => ({
      id: h.id,
      url: artifactUrl(c, h.id),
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
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 30) || 30, 1), 200);
  const rows = await listActivity(c.var.work, {
    project: (await projectNamed(c.env.DB, c.req.query("project"))) || undefined,
    artifactId: c.req.query("page") || undefined,
    limit,
  });
  return c.json<ActivityResponse>({
    activity: rows.map((a) => ({
      at: a.at,
      kind: a.kind,
      actor: a.actor_name,
      by_agent: a.actor_device !== null,
      page: { id: a.artifact_id, url: artifactUrl(c, a.artifact_id), title: a.title, project: a.project },
      version: a.version,
      comment_id: a.comment_id,
    })),
  });
});

/** The owner's own design instructions: for every page, and for the pages of ?project=. */
aroundApi.get("/design", async (c) => {
  const found = await designPages(c.env.DB, {
    project: (await projectNamed(c.env.DB, c.req.query("project")?.trim())) || null,
  });
  const pages = await Promise.all(
    found
      .filter((p) => !p.unused)
      .map(async (p) => {
        const text = (await (await c.env.BLOBS.get(blobKey(p.file.sha256)))?.text()) ?? "";
        return {
          id: p.id,
          url: artifactUrl(c, p.id),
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
    left_out: found.flatMap((p) => (p.unused ? [{ url: artifactUrl(c, p.id), why: p.unused }] : [])),
  });
});

aroundApi.get("/projects", async (c) => {
  const projects = await listProjects(c.var.work);
  return c.json<ProjectListResponse>({ projects: projects.map(({ project, count }) => ({ project, count })) });
});
