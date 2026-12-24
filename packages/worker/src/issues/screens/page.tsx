import { isClosed, issueRef, pageIdsIn } from "@artifact/shared";
import { html, raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { Access } from "../../access/access.ts";
import { renderMarkdown } from "../../render/markdown.ts";
import { Page } from "../../ui/layout.tsx";
import { findIssues, keyOf } from "../store.ts";
import { ISSUE_STYLES, Symbols } from "../ui.tsx";
import { type C, origin } from "./request.ts";

export interface Names {
  render: (md: string, boxes?: boolean) => Child;
  /** The title of a page of this site, when the reader may see it. */
  page: (id: string) => string | undefined;
}

/** Turns these texts into HTML, with the issues and pages they name as far as the reader may see them. */
export async function namesIn(c: C, access: Access, texts: string[]): Promise<Names> {
  const text = texts.join("\n");
  const keys = new Set(
    [...text.matchAll(/(?<![A-Za-z0-9_-])([A-Z][A-Z0-9]{1,9}-\d{1,7})(?![A-Za-z0-9_])/g)].map((m) => m[1]!),
  );
  const ids = pageIdsIn(text, origin(c));
  const [issues, pages] = await Promise.all([
    findIssues(
      c.env.DB,
      [...keys].slice(0, 1000).map((k) => issueRef(k)!),
    ),
    ids.length
      ? c.env.DB.prepare(
          "select id, title, project from artifacts where deleted_at is null and id in (select value from json_each(?))",
        )
          .bind(JSON.stringify(ids))
          .all<{ id: string; title: string; project: string | null }>()
      : undefined,
  ]);
  const byKey = new Map(
    issues
      .filter((i) => !access.hiddenProjects.has(i.project))
      .map((i) => [keyOf(i), { title: i.title, closed: isClosed(i.state) }]),
  );
  const byId = new Map(pages?.results.filter((p) => access.sees(p)).map((p) => [p.id, p.title]));
  const page = (id: string) => byId.get(id);
  return {
    page,
    render: (md, boxes = false) =>
      raw(renderMarkdown(md, { origin: origin(c), issue: (k) => byKey.get(k), page, boxes })),
  };
}

export function IssuePage(props: { c: C; title: string; full?: boolean; children: Child }) {
  return (
    <Page
      title={props.title}
      viewer={props.c.get("viewer")}
      width={props.full ? "full" : "wide"}
      scripts={["/assets/issues.js"]}
    >
      <style>{raw(ISSUE_STYLES)}</style>
      <Symbols />
      {props.children}
    </Page>
  );
}

export const send = (c: C, page: Child) => c.html(html`<!doctype html>${page}`);

export const query = (params: Record<string, string | undefined>): string => {
  const q = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  return q.size ? `?${q}` : "";
};
