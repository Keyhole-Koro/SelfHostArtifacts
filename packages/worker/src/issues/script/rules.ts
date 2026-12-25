/** What the script of the issues' pages decides without the page. */

/** What the person is told when the site refuses: its own words, but no page that something on the way has sent. */
export function refusalWords(status: number, answer: string): string {
  let words = answer;
  if (answer.startsWith("{")) {
    try {
      words = JSON.parse(answer).error || answer;
    } catch {
      // It only looks like JSON.
    }
  }
  if (words && words.length < 600 && !words.startsWith("<")) return words;
  return `It did not work (${status}). Try again.`;
}

/** A key for a project that the site does not know: what its name begins with. A key begins with a letter. */
export const keyFor = (project: string): string =>
  project
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]/g, "")
    .replace(/^\d+/, "")
    .slice(0, 3)
    .toUpperCase();

/** What a picture is called in the text: its file's name without what would end the link too early. */
export const pictureName = (file: string): string => file.replace(/[[\]()\\\s]+/g, " ").trim() || "picture";

/** Stands in the text for a picture that is on its way. */
export const pictureMark = (name: string, nth: number): string => `![Uploading ${name} (${nth})…]()`;

export const pictureLink = (name: string, path: string): string =>
  `![${name.replace(/ ?\.[a-z0-9]{2,5}$/i, "")}](${path})`;

/** The largest square that Safari on an iPad can draw on. */
const LARGEST = 4096;

/** The size at which a picture is drawn: its own, or as large as can be. */
export function drawnSize({ width, height }: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(1, LARGEST / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
