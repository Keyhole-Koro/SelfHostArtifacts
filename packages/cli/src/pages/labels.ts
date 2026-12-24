import type { ArtifactDetail, LabelRequest, LabelResponse } from "@artifact/shared";
import { artifactIdFromUrl, session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";

export const labels = operation({
  name: "labels",
  command: {
    help: `  artifact labels <url> [add|remove <label>...]
                                    A page's labels, or add and remove some`,
    words: [1, Infinity],
    usage: "labels <url> [add|remove <label>...]",
    input: ({ words: [url, verb, ...words], usage }) => {
      if (verb !== undefined && ((verb !== "add" && verb !== "remove") || !words.length)) throw usage();
      const named = words.flatMap((w) => w.split(",")).filter(Boolean);
      return { url, add: verb === "add" ? named : undefined, remove: verb === "remove" ? named : undefined };
    },
  },
  tool: {
    title: "A page's labels",
    description:
      'Read a page\'s labels, or add and remove some. Labels group pages across projects ("decision", "draft", "template"); ' +
      "list with label, or search with label:<name>, finds the pages that have one.",
    input: (z) => ({
      url: z.string().describe("The page URL"),
      add: z.array(z.string()).optional(),
      remove: z.array(z.string()).optional(),
    }),
  },
  run: async ({ url, add, remove }): Promise<LabelResponse> => {
    const s = session();
    const id = artifactIdFromUrl(s, url);
    if (!add?.length && !remove?.length) {
      const page = await signedJson<ArtifactDetail>(s, "GET", `/api/v1/artifacts/${id}`);
      return { id, labels: page.labels ?? [] };
    }
    const change: LabelRequest = { ...(add?.length ? { add } : {}), ...(remove?.length ? { remove } : {}) };
    return signedJson(s, "POST", `/api/v1/artifacts/${id}/labels`, change);
  },
  text: {
    person: (r) => r.labels.join(" ") || "No labels.",
    agent: (r) => (r.labels.length ? `Labels: ${r.labels.join(", ")}` : "No labels."),
  },
});
