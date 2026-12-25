/** Pictures that somebody puts into a text in the browser, of an issue or of a page: what the server and our scripts know of them. */

/** What a picture may be: kinds that a browser draws and that hold no scripts (so no SVG). */
export const PICTURE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** How many bytes at the beginning of a file tell its kind. */
export const HEAD = 16;

/** A picture says what it is, whatever its name says. */
export function kindOf(head: Uint8Array): string | undefined {
  const at = (i: number, text: string) => [...text].every((c, k) => head[i + k] === c.charCodeAt(0));
  if (head[0] === 0x89 && at(1, "PNG\r\n")) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  return at(0, "RIFF") && at(8, "WEBP") ? "webp" : undefined;
}

/** What a picture is called in the text: its file's name without what would end the link too early. */
export const pictureName = (file: string): string => file.replace(/[[\]()\\\s]+/g, " ").trim() || "picture";

export const pictureLink = (name: string, path: string): string => `![${withoutKind(name)}](${path})`;

/** A name without the ending that says what kind of file it is. */
export const withoutKind = (name: string): string => name.replace(/ ?\.[a-z0-9]{2,5}$/i, "");

/** The largest square that Safari on an iPad can draw on. */
const LARGEST = 4096;

/** The size at which a picture is drawn: its own, or as large as can be. */
export function drawnSize({ width, height }: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, LARGEST / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
