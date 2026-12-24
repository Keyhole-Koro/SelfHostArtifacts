import { html, raw } from "hono/html";
import type { Child } from "hono/jsx";
import { renderMarkdown } from "../../render/markdown.ts";
import { Page } from "../../ui/layout.tsx";
import { type Titles, titlesIn } from "../titles.ts";
import { Symbols } from "./icons.tsx";
import { type C, origin } from "./request.ts";
import { ISSUE_STYLES } from "./styles.ts";

export interface Names extends Pick<Titles, "page"> {
  /** `boxes`: whether the task boxes in it can be ticked. */
  render: (md: string, boxes?: boolean) => Child;
}

/** Turns these texts into HTML, with the issues and pages they name as far as the reader may see them. */
export async function namesIn(c: C, texts: string[]): Promise<Names> {
  const { issue, page } = await titlesIn(c.var.work, texts);
  return {
    page,
    render: (md, boxes = false) => raw(renderMarkdown(md, { origin: origin(c), issue, page, boxes })),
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
