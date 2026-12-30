import { OWNERS_LABELS } from "@codesk/shared";
import { isOwner } from "../access/access.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { inLanguages } from "../ui/lang.ts";
import { type Clock, dateNow } from "../ui/when.ts";
import { readText } from "./blobs.ts";
import { DESIGN_TEMPLATE } from "./design.ts";
import { labelsOf } from "./labels.ts";
import { findPage } from "./pages.ts";
import { getVersion } from "./store.ts";

/**
 * What a new page written in the browser starts from: a built-in template, in the language of its writer, or a Markdown
 * page of the same project labeled "template" (its text, under the new title, with its other labels).
 */
export interface Template {
  id: string;
  name: string;
  /** Labels the new page gets. */
  labels: string[];
  body: (title: string, today: string) => string;
}

export const TEMPLATE_LABEL = "template";

const KINDS = [
  { id: "blank", labels: [] },
  { id: "meeting", labels: ["meeting"] },
  { id: "decision", labels: ["decision"] },
  { id: "howto", labels: ["howto"] },
  { id: "overview", labels: [] },
] as const;

type Said = Record<(typeof KINDS)[number]["id"], Pick<Template, "name" | "body">>;
const templatesOf = (said: Said): Template[] =>
  KINDS.map(({ id, labels }) => ({ id, labels: [...labels], ...said[id] }));

export const BUILT_IN_TEMPLATES = inLanguages({
  en: templatesOf({
    blank: { name: "Blank page", body: (t) => `# ${t}\n\n` },
    meeting: {
      name: "Meeting notes",
      body: (t, d) =>
        `# ${t}\n\n**Date:** ${d}\n\n**Attendees:**\n\n## Agenda\n\n- \n\n## Notes\n\n## Action items\n\n- [ ]\n`,
    },
    decision: {
      name: "Decision record",
      body: (t, d) =>
        `# ${t}\n\n**Status:** Proposed\n\n**Date:** ${d}\n\n## Context\n\nWhat is the problem, and why decide it now?\n\n## Options\n\n### Option A\n\n### Option B\n\n## Decision\n\n## Consequences\n`,
    },
    howto: {
      name: "How-to",
      body: (t) => `# ${t}\n\n{{toc}}\n\n## Before you start\n\n## Steps\n\n1. \n\n## If something goes wrong\n`,
    },
    overview: {
      name: "Overview of a section",
      body: (t) =>
        `# ${t}\n\nWhat this part of the project is for.\n\n## Pages\n\n{{children}}\n\n## Recently changed\n\n{{recent}}\n`,
    },
  }),
  ja: templatesOf({
    blank: { name: "白紙", body: (t) => `# ${t}\n\n` },
    meeting: {
      name: "議事録",
      body: (t, d) => `# ${t}\n\n**日付：** ${d}\n\n**出席者：**\n\n## 議題\n\n- \n\n## メモ\n\n## やること\n\n- [ ]\n`,
    },
    decision: {
      name: "決定の記録",
      body: (t, d) =>
        `# ${t}\n\n**状態：** 提案\n\n**日付：** ${d}\n\n## 背景\n\n何が問題で、なぜいま決めるのか。\n\n## 選択肢\n\n### 案A\n\n### 案B\n\n## 決定\n\n## 決めたあとに変わること\n`,
    },
    howto: {
      name: "手順書",
      body: (t) => `# ${t}\n\n{{toc}}\n\n## 始める前に\n\n## 手順\n\n1. \n\n## うまくいかないとき\n`,
    },
    overview: {
      name: "章の入口",
      body: (t) => `# ${t}\n\nここで扱うこと。\n\n## ページ\n\n{{children}}\n\n## 最近の更新\n\n{{recent}}\n`,
    },
  }),
});

/** The text and the labels that a page starts with. `chosen` is a built-in template, or "page:" and a page's id. */
export async function startingFrom(
  work: Work,
  chosen: string,
  { title, project, clock }: { title: string; project: string | null; clock: Clock },
): Promise<{ markdown: string; labels: string[] }> {
  if (chosen.startsWith("page:")) return startingFromPage(work, chosen.slice("page:".length), title, project);
  const builtIn = BUILT_IN_TEMPLATES[clock.lang];
  // Only the owner tells agents how to make pages.
  const templates = isOwner(work.actor) ? [...builtIn, DESIGN_TEMPLATE[clock.lang]] : builtIn;
  const template = templates.find(({ id }) => id === chosen) ?? builtIn[0]!;
  return { markdown: template.body(title, dateNow(clock)), labels: template.labels };
}

async function startingFromPage(work: Work, id: string, title: string, project: string | null) {
  const page = await findPage(work, id);
  const version = page?.project === project ? await getVersion(work.db, id, page.current_version) : undefined;
  const text = version?.entry.endsWith(".md") ? await readText(work.blobs, version.files[version.entry]!) : undefined;
  if (text === undefined)
    throw new Refusal(400, "bad_template", "That template is not a Markdown page of this project.");
  const labels = (await labelsOf(work.db, [id])).get(id) ?? [];
  const left: readonly string[] = [TEMPLATE_LABEL, ...OWNERS_LABELS];
  return { markdown: fromTemplatePage(text, title), labels: labels.filter((label) => !left.includes(label)) };
}

/** A template page's text for a new page: its first heading becomes the new title. */
export function fromTemplatePage(md: string, title: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first >= 0 && /^#\s/.test(lines[first]!)) lines[first] = `# ${title}`;
  else lines.unshift(`# ${title}`, "");
  return lines.join("\n");
}
