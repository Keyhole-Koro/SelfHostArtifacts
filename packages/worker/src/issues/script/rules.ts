/** What the script of an issue's screens decides without the page. */

/** What a picture is called in the text: its file's name without what would end the link too early. */
export const pictureName = (file: string): string => file.replace(/[[\]()\\\s]+/g, " ").trim() || "picture";

export const pictureLink = (name: string, path: string): string =>
  `![${name.replace(/ ?\.[a-z0-9]{2,5}$/i, "")}](${path})`;

/** The largest square that Safari on an iPad can draw on. */
const LARGEST = 4096;

/** The size at which a picture is drawn: its own, or as large as can be. */
export function drawnSize({ width, height }: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, LARGEST / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
