import type { VersionFile } from "@artifact/shared";
import { sha256Hex, utf8 } from "../core/encoding.ts";

/** A file is kept once, under the hash of its bytes, however many versions have it. */
export const blobKey = (sha256: string) => `blobs/${sha256}`;

/** Keeps a text as a file. */
export async function storeText(blobs: R2Bucket, text: string, type: string): Promise<VersionFile> {
  const bytes = utf8(text);
  const sha256 = await sha256Hex(bytes);
  if (!(await blobs.head(blobKey(sha256)))) await blobs.put(blobKey(sha256), bytes, { sha256 });
  return { sha256, size: bytes.length, type };
}

/** The text of a file, or undefined where the bucket has lost its bytes. */
export async function readText(blobs: R2Bucket, file: VersionFile): Promise<string | undefined> {
  return (await blobs.get(blobKey(file.sha256)))?.text();
}
