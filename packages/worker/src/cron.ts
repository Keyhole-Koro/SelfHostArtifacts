import { purgeAccessStatements } from "./access/access.ts";
import { attempt } from "./core/attempt.ts";
import { AUDIT_RETENTION_DAYS } from "./core/audit.ts";
import { type Config, type Env, semanticEnv } from "./core/env.ts";
import { purgeIssueStatements } from "./issues/changes.ts";
import { unusedFilesStatement } from "./issues/files.ts";
import { hookCleanup } from "./issues/hooks.ts";
import { cleanupStatements as activityCleanup, purgeActivityStatements } from "./pages/activity.ts";
import { blobKey } from "./pages/api.ts";
import { purgeCommentStatements } from "./pages/comments.ts";
import { purgeLabelStatements } from "./pages/labels.ts";
import { leaseCleanup } from "./pages/leases.ts";
import { presenceCleanup } from "./pages/presence.ts";
import { purgeStatements } from "./pages/search.ts";
import { forgetPages, indexPending, semanticOn } from "./pages/semantic.ts";
import { SECRET_HISTORY_DAYS } from "./secrets/store.ts";

/** Blobs younger than this are kept even when unreferenced: their publish may still be running. */
const BLOB_GRACE_MS = 24 * 60 * 60 * 1000;

export interface CleanupReport {
  expired: number;
  purgedArtifacts: number;
  prunedVersions: number;
  deletedBlobs: number;
  /** Pages embedded for search by meaning. */
  indexedPages: number;
}

/** Daily housekeeping. Every step is idempotent: one that fails is logged, leaves the others to run, and is simply repeated the next day. */
export async function cleanup(env: Env, config: Config, now = new Date()): Promise<CleanupReport> {
  const iso = now.toISOString();
  const db = env.DB;
  const report: CleanupReport = { expired: 0, purgedArtifacts: 0, prunedVersions: 0, deletedBlobs: 0, indexedPages: 0 };

  await attempt("cleanup: what has expired", async () => {
    const expired = await db.batch([
      db.prepare("delete from nonces where expires_at <= ?").bind(iso),
      db.prepare("delete from sessions where expires_at <= ?").bind(iso),
      db.prepare("delete from pairings where expires_at <= ?").bind(new Date(now.getTime() - 864e5).toISOString()),
      db.prepare("delete from login_links where expires_at <= ?").bind(iso),
      db.prepare("delete from invites where expires_at <= ?").bind(iso),
      db
        .prepare("delete from audit_events where event_at <= ?")
        .bind(new Date(now.getTime() - AUDIT_RETENTION_DAYS * 864e5).toISOString()),
      // Secret requests: drop the ciphertext of expired ones, then forget old ones entirely.
      db
        .prepare(
          "update secrets set ciphertext = null, finished_at = ?, finished_by = 'expiry' where finished_at is null and expires_at <= ?",
        )
        .bind(iso, iso),
      db
        .prepare("delete from secrets where finished_at <= ?")
        .bind(new Date(now.getTime() - SECRET_HISTORY_DAYS * 864e5).toISOString()),
      ...activityCleanup(db, now),
      presenceCleanup(db, now),
      leaseCleanup(db, now),
      hookCleanup(db, now),
    ]);
    report.expired = expired.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  });

  // Empty the trash.
  const cutoff = new Date(now.getTime() - config.trashDays * 864e5).toISOString();
  await attempt("cleanup: the trash", async () => {
    const purged = await db.batch([
      ...purgeStatements(db, cutoff),
      ...purgeCommentStatements(db, cutoff),
      ...purgeLabelStatements(db, cutoff),
      ...purgeAccessStatements(db, cutoff),
      ...purgeActivityStatements(db, cutoff),
      ...purgeIssueStatements(db, cutoff),
      db
        .prepare(
          "delete from versions where artifact_id in (select id from artifacts where deleted_at is not null and deleted_at <= ?)",
        )
        .bind(cutoff),
      db.prepare("delete from artifacts where deleted_at is not null and deleted_at <= ?").bind(cutoff),
    ]);
    report.purgedArtifacts = purged[purged.length - 1]?.meta.changes ?? 0;
  });
  await attempt("cleanup: pictures", () => unusedFilesStatement(db, cutoff).run());

  // The vectors of pages that are gone: those of today, and any that could not be forgotten before.
  await attempt("cleanup: vectors", async () => {
    const gone = await db
      .prepare("select artifact_id as id from page_vectors where artifact_id not in (select id from artifacts)")
      .all<{ id: string }>();
    await forgetPages(
      semanticEnv(env),
      gone.results.map((r) => r.id),
    );
  });

  // Keep only the newest KEEP_VERSIONS versions of each artifact (0 keeps all). The current
  // version is always the newest, so it is never pruned.
  await attempt("cleanup: versions", async () => {
    if (config.keepVersions <= 0) return;
    const r = await db
      .prepare(
        `delete from versions where rowid in (
           select rowid from (
             select rowid, row_number() over (partition by artifact_id order by version desc) as rank from versions
           ) where rank > ?
         )`,
      )
      .bind(config.keepVersions)
      .run();
    report.prunedVersions = r.meta.changes ?? 0;
  });

  // Delete blobs that no version and no issue references.
  await attempt("cleanup: files", async () => {
    const referenced = new Set<string>();
    const { results } = await db.prepare("select files from versions").all<{ files: string }>();
    for (const row of results) {
      for (const file of Object.values(JSON.parse(row.files) as Record<string, { sha256: string }>))
        referenced.add(blobKey(file.sha256));
    }
    const pictures = await db.prepare("select distinct sha256 from issue_files").all<{ sha256: string }>();
    for (const p of pictures.results) referenced.add(blobKey(p.sha256));
    let cursor: string | undefined;
    do {
      const page = await env.BLOBS.list({ prefix: "blobs/", cursor, limit: 1000 });
      const unused = page.objects
        .filter((o) => !referenced.has(o.key) && now.getTime() - o.uploaded.getTime() > BLOB_GRACE_MS)
        .map((o) => o.key);
      if (unused.length) {
        await env.BLOBS.delete(unused);
        report.deletedBlobs += unused.length;
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  });

  // Search by meaning: a few of the pages not indexed yet (those from before it, or that failed).
  await attempt("cleanup: semantic index", async () => {
    const semantic = semanticEnv(env);
    if (semanticOn(semantic)) report.indexedPages = (await indexPending(semantic)).indexed;
  });

  return report;
}
