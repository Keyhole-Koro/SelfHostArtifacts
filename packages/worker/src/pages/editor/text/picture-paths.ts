/**
 * Where the editor puts the pictures of a page: beside its text, each with the beginning of its hash in its name, so that
 * two files of one name do not meet. The browser gives the paths, and the server knows by them which pictures it may take
 * away when the text does not show them any more (pages/editing.ts).
 */

const PUT_IN = /pictures\/[a-z0-9-]+-[0-9a-f]{6}\.(?:png|jpg|webp|gif)/g;

/** The paths of this kind that a text names. */
export const pathsPutIn = (markdown: string): string[] => markdown.match(PUT_IN) ?? [];

/** Whether the editor has given a picture this path, as the text names it. */
export const isPutIn = (path: string): boolean => pathsPutIn(path)[0] === path;

/** The path of a picture, for the text, from the name of its file. */
export function pathForPicture(file: string, sha256: string, kind: string): string {
  const words =
    file
      .replace(/\.[^.]*$/, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];
  const name = words.join("-").slice(0, 40).replace(/-$/, "") || "picture";
  return `pictures/${name}-${sha256.slice(0, 6)}.${kind}`;
}

/** The folder in which a file of a page is: "docs/" for docs/boat.md. */
export const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
