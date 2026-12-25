/** What the script of an issue's screens decides without the page. */

/** What a picture is called in the text: its file's name without what would end the link too early. */
export const pictureName = (file: string): string => file.replace(/[[\]()\\\s]+/g, " ").trim() || "picture";

export const pictureLink = (name: string, path: string): string =>
  `![${name.replace(/ ?\.[a-z0-9]{2,5}$/i, "")}](${path})`;
