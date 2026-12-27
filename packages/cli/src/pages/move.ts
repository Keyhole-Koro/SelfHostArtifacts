import type { MoveRequest, MoveResponse } from "@rolltop/shared";
import { pageIdFrom, session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { flag, numberOf, value } from "../options.ts";

export const move = operation({
  name: "move",
  command: {
    help: `  rolltop move <url> <project>      Move a page, with the pages under it, to another project (--none: out of any project)
  rolltop move <url> --parent <url|top> [--position n]
                                    Put a page under another page of its project, or at the top, at place n`,
    words: [0, 2],
    usage: "move <url> <project> | --none | --parent <url|top> [--position n]",
    options: { project: value, none: flag, parent: value, position: value },
    input: ({ words: [url, project], options: o, usage }) => {
      const to = {
        project: o.none ? null : (project ?? o.project),
        parent: o.parent === "top" ? null : o.parent,
        position: numberOf(o.position, "position"),
      };
      if (!url || Object.values(to).every((x) => x === undefined)) throw usage();
      return { url, ...to };
    },
  },
  tool: {
    title: "Move a page",
    description:
      "Move a page without making a new version: to another project (the pages under it go along; null for none), under another page " +
      "of its project (parent; null for the top), or to a place among its siblings (position, from 1). It stays closed to whomever it was closed to.",
    input: (z) => ({
      url: z.string().describe("The page URL"),
      project: z.string().nullable().optional().describe("Another project, or null for none"),
      parent: z
        .string()
        .nullable()
        .optional()
        .describe("URL of the page to put it under, or null for the top of its project"),
      position: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Its place among the pages with the same parent, from 1"),
    }),
  },
  run: async ({ url, project, parent, position }) => {
    const s = session();
    const id = await pageIdFrom(s, url);
    const to: MoveRequest = { project, parent: parent && (await pageIdFrom(s, parent)), position };
    return signedJson<MoveResponse>(s, "PATCH", `/api/v1/artifacts/${id}`, to);
  },
  text: ({ restriction, ...r }) =>
    `Now ${r.project ? `in ${r.project}` : "without a project"}${r.parent ? `, under ${r.parent}` : ", at the top"}, place ${r.position}.${
      restriction
        ? ` Only the people whom the owner let in can ${restriction === "view" ? "see" : "change"} it. The owner decides that, on the page.`
        : ""
    }`,
});
