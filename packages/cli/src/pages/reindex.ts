import type { ListResponse, PageDetail } from "@rolltop/shared";
import { type Session, session, signedJson } from "../client.ts";
import { command } from "../operation.ts";
import { contentsOf } from "./contents.ts";
import { fetchFile } from "./read.ts";

/** Reads a page's current files again and sends their text and links, without making a version. */
async function reindexPage(s: Session, id: string): Promise<string> {
  const page = await signedJson<PageDetail>(s, "GET", `/api/v1/artifacts/${id}`);
  const { version, entry, files } = page.versions.find((v) => v.version === page.version)!;
  const markdown = entry.endsWith(".md");
  // The other files of a page in a set are other pages, which may be closed to its readers.
  const alone = markdown || page.in_set;
  const others = alone ? [] : Object.keys(files).filter((path) => path !== entry && path.endsWith(".html"));
  const sources = await Promise.all(
    [entry, ...others].map(async (path) => (await fetchFile(s, id, path, version)).text()),
  );
  const contents = contentsOf(sources, markdown, s.origins);
  await signedJson(s, "PUT", `/api/v1/artifacts/${id}/text`, { version, ...contents });
  return `${contents.text.length} characters, ${contents.links.length} links`;
}

/** For pages published before versions kept their text and links, or by an older command. */
export const reindex = command({
  name: "reindex",
  help: "  rolltop reindex                   Send every page's text and links again, for search (no new versions)",
  run: async () => {
    const s = session();
    const { artifacts } = await signedJson<ListResponse>(s, "GET", "/api/v1/artifacts?limit=200");
    let updated = 0;
    for (const { id, title } of artifacts) {
      try {
        console.error(`  ${title}: ${await reindexPage(s, id)}`);
        updated++;
      } catch (e) {
        console.error(`  ${title}: skipped: ${(e as Error).message}`);
      }
    }
    return { pages: artifacts.length, updated };
  },
  text: (r) =>
    `Sent the text of ${r.updated} of ${r.pages} pages. They are searchable now, and by meaning within a minute.`,
});
