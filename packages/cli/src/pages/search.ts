import type { SearchResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { numberOf, value } from "../options.ts";

export const search = operation({
  name: "search",
  command: {
    help: `  artifact search <words…> [--limit n]
                                    Pages whose title or text has every word; label:<name> narrows to a label`,
    words: [0, Infinity],
    usage: "search <words…>",
    options: { limit: value },
    input: ({ words, options: { limit }, usage }) => {
      const query = words.join(" ").trim();
      if (!query) throw usage();
      return { query, limit: numberOf(limit, "limit") };
    },
  },
  tool: {
    title: "Search pages",
    description:
      "Find published pages by their words (every word of the query, any part of a word, Japanese included) and by meaning " +
      '(pages that say something close in other words, marked "by meaning"). label:<name> in the query keeps only pages with that ' +
      "label. Use it before writing a page, to link to what exists instead of repeating it.",
    input: (z) => ({
      query: z.string().describe("Words to find, separated by spaces"),
      limit: z.number().int().positive().max(100).optional(),
    }),
  },
  run: ({ query, limit = 20 }) =>
    signedJson<SearchResponse>(session(), "GET", `/api/v1/search?q=${encodeURIComponent(query)}&limit=${limit}`),
  text: {
    person: (r) =>
      r.results
        .map(
          (h) =>
            `${h.url}  ${h.project ? `[${h.project}] ` : ""}${h.title}${h.match === "meaning" ? "  (by meaning)" : ""}\n    ${h.snippet.replace(/\s+/g, " ")}`,
        )
        .join("\n") || "No page matches.",
    agent: (r) =>
      r.results
        .map(
          (h) =>
            `${h.title} — ${h.url}${h.project ? ` (${h.project})` : ""}${h.match === "meaning" ? " [by meaning]" : ""}\n  ${h.snippet.replace(/\s+/g, " ")}`,
        )
        .join("\n") || "No page has every one of these words.",
  },
});
