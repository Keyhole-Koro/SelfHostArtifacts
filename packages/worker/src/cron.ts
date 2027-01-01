import { purgeAccess } from "./access/restrictions.ts";
import { expireAccounts } from "./accounts/store.ts";
import { attempt } from "./core/attempt.ts";
import { expireAudit } from "./core/audit.ts";
import { daysBefore } from "./core/days.ts";
import type { Config, Env } from "./core/env.ts";
import { batch } from "./core/sql.ts";
import { expireFronts } from "./fronts/store.ts";
import { purgePictures } from "./issues/files.ts";
import { expireHooks } from "./issues/hooks.ts";
import { expireRuns } from "./issues/run-rules.ts";
import { purgeIssues } from "./issues/trash.ts";
import { expireWork } from "./issues/work.ts";
import { expireActivity, purgeActivity } from "./pages/activity.ts";
import { deleteUnusedFiles } from "./pages/blobs.ts";
import { purgeComments } from "./pages/comments.ts";
import { purgeLabels } from "./pages/labels.ts";
import { expireLeases } from "./pages/leases.ts";
import { expirePresence } from "./pages/presence.ts";
import { purgeIndex } from "./pages/search.ts";
import { forgetGonePages, indexPending, semanticOn } from "./pages/semantic.ts";
import { purgeEntries } from "./pages/sets.ts";
import { pruneVersions, purgePages } from "./pages/store.ts";
import { expireVisits } from "./pages/visits.ts";
import { expireSecrets } from "./secrets/store.ts";

/** What has had its time, for each thing that the site keeps. */
const EXPIRE = [
  expireAccounts,
  expireAudit,
  expireSecrets,
  expireFronts,
  expireActivity,
  expirePresence,
  expireVisits,
  expireLeases,
  expireHooks,
  expireRuns,
  expireWork,
];

/** What has been in the trash long enough, and all that belongs to it. The pages come last: the others look at them. */
const PURGE = [
  purgeIndex,
  purgeComments,
  purgeLabels,
  purgeAccess,
  purgeActivity,
  purgeIssues,
  purgePictures,
  purgeEntries,
  purgePages,
];

export interface CleanupReport {
  expired: number;
  purgedPages: number;
  prunedVersions: number;
  deletedBlobs: number;
  /** Pages embedded for search by meaning. */
  indexedPages: number;
}

/** The daily cleanup. A step that fails is logged and leaves the others to run; the next day makes up for it. */
export async function cleanup(env: Env, config: Config, now = new Date()): Promise<CleanupReport> {
  const db = env.DB;
  const report: CleanupReport = { expired: 0, purgedPages: 0, prunedVersions: 0, deletedBlobs: 0, indexedPages: 0 };

  await attempt("cleanup: what has expired", async () => {
    const changed = await batch(
      db,
      EXPIRE.flatMap((expire) => expire(now)),
    );
    report.expired = changed.reduce((sum, rows) => sum + rows, 0);
  });
  await attempt("cleanup: the trash", async () => {
    const cutoff = daysBefore(now, config.trashDays);
    const changed = await batch(
      db,
      PURGE.flatMap((purge) => purge(cutoff)),
    );
    report.purgedPages = changed.at(-1) ?? 0;
  });
  await attempt("cleanup: versions", async () => {
    if (config.keepVersions > 0) report.prunedVersions = await pruneVersions(db, config.keepVersions);
  });
  // Files and vectors are outside of the database: what they belonged to is gone from it by now.
  await attempt("cleanup: files", async () => {
    report.deletedBlobs = await deleteUnusedFiles({ db, blobs: env.BLOBS }, now);
  });
  await attempt("cleanup: vectors", () => forgetGonePages(env));
  await attempt("cleanup: semantic index", async () => {
    if (semanticOn(env)) report.indexedPages = (await indexPending(env)).indexed;
  });
  return report;
}
