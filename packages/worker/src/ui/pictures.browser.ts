import { drawnSize } from "../core/pictures.ts";
import { make } from "./dom.browser.ts";

/**
 * A picture in a kind that all browsers show. What only this one can read, as HEIC on an iPad, becomes a JPEG. Nothing for
 * a file that is no picture.
 */
export async function showable(file: Blob): Promise<Blob | null> {
  if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return file;
  try {
    const picture = await createImageBitmap(file);
    const canvas = make("canvas", drawnSize(picture));
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  } catch {
    return null;
  }
}

/** The pictures among what is pasted or dropped. An office program gives one of the text beside the text, which is what is wanted. */
export const picturesIn = (data: DataTransfer | null): File[] =>
  data?.getData("text/plain") ? [] : [...(data?.files ?? [])].filter(({ type }) => type.startsWith("image/"));
