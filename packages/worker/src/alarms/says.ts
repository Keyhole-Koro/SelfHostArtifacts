import { shortened } from "../core/text.ts";

/** What a question asks, in a line, without the marks of its Markdown. */
export const firstLine = (markdown: string): string => {
  const line = markdown.split("\n").find((one) => /[\p{L}\p{N}]/u.test(one)) ?? "";
  const words = line
    .replace(/^[\s#>*-]+/, "")
    .replace(/(?<!\\)\[([^\]]*)\]\([^)]*\)/g, "$1")
    // A mark after a backslash is a letter like any other.
    .replace(/\\([!-/:-@[-`{-~])|[*`_]+/g, "$1");
  return shortened(words, 140);
};
