import { contentTypeFor, hashOf, MAX_VERSION_BYTES, type Manifest, type VersionFile } from "@artifact/shared";
import type { Context } from "hono";
import { apiError } from "../core/api-error.ts";
import type { AppEnv } from "../core/app.ts";
import { blobKey } from "./blobs.ts";
import { type ArtifactRow, getArtifact, listProjectPages, subtreeOf } from "./store.ts";

/** Looks up every file of the manifest in R2 and returns the version's file table. */
export async function resolveFiles(
  c: Context<AppEnv>,
  manifest: Pick<Manifest, "files">,
): Promise<{ ok: true; files: Record<string, VersionFile> } | { ok: false; res: Response }> {
  const files: Record<string, VersionFile> = {};
  let total = 0;
  const missing: string[] = [];
  await Promise.all(
    Object.entries(manifest.files).map(async ([path, ref]) => {
      const sha256 = hashOf(ref);
      const head = await c.env.BLOBS.head(blobKey(sha256));
      if (!head) {
        missing.push(path);
        return;
      }
      total += head.size;
      files[path] = { sha256, size: head.size, type: contentTypeFor(path)! };
    }),
  );
  if (missing.length) {
    return {
      ok: false,
      res: apiError(c, 400, "missing_blobs", `These files were not uploaded: ${missing.sort().join(", ")}`, {
        missing,
      }),
    };
  }
  if (total > MAX_VERSION_BYTES) {
    return {
      ok: false,
      res: apiError(
        c,
        413,
        "too_large",
        `A version may hold at most 100MB; this one is ${Math.ceil(total / 1048576)}MB.`,
      ),
    };
  }
  return { ok: true, files };
}

/**
 * Checks that `parentId` can hold `page` (undefined: a new page) in `project`: it exists, is in that
 * project and is not the page or under it. Returns the error response, or undefined.
 */
export async function parentProblem(
  c: Context<AppEnv>,
  parentId: string,
  project: string | null,
  page?: ArtifactRow,
): Promise<Response | undefined> {
  const parent = await getArtifact(c.env.DB, parentId);
  if (!parent) return apiError(c, 400, "bad_parent", "The parent page does not exist (or it is in the trash).");
  if (parent.project !== project) {
    return apiError(
      c,
      400,
      "bad_parent",
      `The parent page is in ${parent.project ? `the project ${parent.project}` : "no project"}; a page and its parent share one.`,
    );
  }
  if (page && subtreeOf(await listProjectPages(c.env.DB, project), page.id).has(parentId)) {
    return apiError(c, 400, "bad_parent", "A page cannot go under itself or a page below it.");
  }
  return undefined;
}

export function conflict(c: Context<AppEnv>, current: number) {
  return apiError(
    c,
    409,
    "version_conflict",
    `Version ${current} is the latest. Read it, merge your changes into it, and publish again.`,
    { current_version: current },
  );
}
