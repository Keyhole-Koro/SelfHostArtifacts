import { shortened } from "../core/text.ts";

/** What a question asks, in a line, without the marks of its Markdown. */
export const firstLine = (markdown: string): string => {
  const line = markdown.split("\n").find((one) => /[\p{L}\p{N}]/u.test(one)) ?? "";
  return shortened(line.replace(/^[\s#>*-]+|[*`_]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"), 140);
};
