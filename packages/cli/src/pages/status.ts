import { type ArtifactDetail, type Source, sourceText } from "@artifact/shared";
import { artifactIdFromUrl, session, signedJson } from "../client.ts";

/** A page as `artifact status <url>` shows it. */
export interface PageStatus {
  id: string;
  url: string;
  title: string;
  project: string | null;
  version: number;
  updated_at: string;
  /** What the current version says it was made from; null: nothing. Absent when the site does not say (older servers). */
  source?: Source | null;
  /** The bar's words, "from <repo> <commit>" with " + changes" when the build had changes not committed; null: it says nothing. Absent like source. */
  bar?: string | null;
}

export async function pageStatus(url: string): Promise<PageStatus> {
  const s = session();
  const page = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${artifactIdFromUrl(s, url)}`);
  const { id, title, project, version, updated_at } = page;
  const source = page.versions.find((v) => v.version === version)?.source;
  const said = source === undefined ? {} : { source, bar: sourceText(source) ? `from ${sourceText(source)}` : null };
  return { id, url: page.url, title, project, version, updated_at, ...said };
}

export function formatPageStatus(p: PageStatus): string {
  const lines = [
    p.title,
    `${p.url} (version ${p.version}, updated ${p.updated_at}${p.project ? `, in ${p.project}` : ""})`,
  ];
  if (p.bar) lines.push(`Its bar says: ${p.bar}${p.source?.generator ? ` (made by ${p.source.generator})` : ""}`);
  else if (p.bar === null) lines.push("Its bar says nothing of what it was made from.");
  return lines.join("\n");
}
