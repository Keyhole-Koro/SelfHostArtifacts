/** Pictures that somebody puts into the text of a page. */
import { MAX_FILE_BYTES } from "@artifact/shared";
import { HEAD, kindOf } from "../core/pictures.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { keepBytes } from "./blobs.ts";

/**
 * Keeps a picture for a version of a page that is about to be saved, and gives the hash by which that names it. `size` is
 * what the request says of it, so that a large one is not read.
 */
export async function keepPicture(work: Work, size: number, read: () => Promise<ArrayBuffer>): Promise<string> {
  const bytes = size > MAX_FILE_BYTES ? undefined : new Uint8Array(await read());
  if (!bytes || bytes.length > MAX_FILE_BYTES)
    throw new Refusal(413, "large_picture", `A picture is at most ${MAX_FILE_BYTES / 1048576} MB.`);
  if (!kindOf(bytes.subarray(0, HEAD)))
    throw new Refusal(400, "bad_picture", "A picture is a PNG, JPEG, WebP or GIF file.");
  return keepBytes(work, bytes);
}
