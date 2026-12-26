/**
 * What somebody writes in the browser, and what somebody else has saved meanwhile (editing.ts): both are put together line by
 * line. Where they have changed the same lines, whoever comes second says what stays.
 */
import type { VersionFile } from "@artifact/shared";
import { type Merged, merge3, type Part } from "../core/merge.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { readText, readToChange } from "./blobs.ts";
import type { Save } from "./editing.ts";
import { conflict } from "./publish.ts";
import { getVersion, savedBy, type VersionRow } from "./store.ts";

/** Merges a text into the one of the current version, or refuses, with the marks where both changed the same lines. */
export async function mergeMarkdown(work: Work, version: VersionRow, save: Save, written: string): Promise<string> {
  const by = await savedBy(work.db, version.artifact_id, version.version);
  const base = save.merge ? await getVersion(work.db, version.artifact_id, save.base_version) : undefined;
  const was = base?.entry.endsWith(".md") ? base.files[base.entry] : undefined;
  const both = await mergeText(work, was, written, version.files[version.entry]!, `v${version.version} by ${by}`);
  if (both?.conflicts === 0) return both.text;
  const { text: merged, conflicts, parts } = both ?? {};
  throw conflict(work, version.version, { by, ...(both && { merged, conflicts, parts }) });
}

/** The same for each of an HTML page's changed files. Of those that cannot be put together it tells the `parts`. */
export async function mergeFiles(
  work: Work,
  version: VersionRow,
  save: Save,
  written: Record<string, string>,
): Promise<Record<string, string>> {
  const by = await savedBy(work.db, version.artifact_id, version.version);
  const versions = new Map<number, VersionRow | undefined>([[version.version, version]]);
  const versionAt = async (number: number) => {
    if (!versions.has(number)) versions.set(number, await getVersion(work.db, version.artifact_id, number));
    return versions.get(number);
  };
  if (!save.merge || !(await versionAt(save.base_version))) throw conflict(work, version.version, { by });
  const merged_files: Record<string, string> = {};
  const parts: Record<string, Part[]> = {};
  let conflicts = 0;
  for (const [path, text] of Object.entries(written)) {
    const was = (await versionAt(save.file_bases?.[path] ?? save.base_version))?.files[path];
    const both = await mergeText(work, was, text, version.files[path]!, `v${version.version} by ${by}`);
    if (!both) throw conflict(work, version.version, { by });
    merged_files[path] = both.text;
    conflicts += both.conflicts;
    if (both.conflicts) parts[path] = both.parts;
  }
  if (conflicts > 0) throw conflict(work, version.version, { by, merged_files, conflicts, parts });
  return merged_files;
}

/** Merges what somebody wrote into the file as it is `now`. `was` is the file that they started from. */
async function mergeText(
  { blobs }: Work,
  was: VersionFile | undefined,
  written: string,
  now: VersionFile,
  theirs: string,
): Promise<Merged | undefined> {
  const [before, after] = await Promise.all([was && readToChange(blobs, was), readToChange(blobs, now)]);
  if (before === undefined || after === undefined) return undefined;
  return merge3(before, written, after, { mine: "your text", theirs });
}

/** The marks that mergeText leaves. Others are the page's own: it may be about git. */
const MARKS = /^(<<<<<<< your text|>>>>>>> v\d+ by .*)$/m;

/** Refuses a text that still has the marks of a merge, unless they were in the page before. */
export async function refuseMarks(
  { blobs }: Work,
  what: "text" | "source",
  text: string,
  now: VersionFile,
): Promise<void> {
  if (!MARKS.test(text) || MARKS.test((await readText(blobs, now)) ?? "")) return;
  throw new Refusal(
    400,
    "conflict_marks",
    `The ${what} still has conflict marks (<<<<<<< and >>>>>>>). Keep what should stay and remove them.`,
  );
}
