import type { CommentListResponse, CommentRequest, CommentSummary } from "@artifact/shared";
import { artifactIdFromUrl, session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { flag, value } from "../options.ts";

/** Threads as text: the quote, then each comment with its author; settled threads only with `all`. */
function formatComments(rows: CommentSummary[], all: boolean): string {
  const line = (r: CommentSummary) =>
    `  ${r.author}${r.by_agent ? " (agent)" : ""}, v${r.version}: ${r.body.replace(/\n/g, "\n    ")}`;
  return rows
    .filter((r) => !r.reply_to && (all || !r.resolved))
    .map((first) =>
      [
        `[${first.id}]${first.resolved ? " (resolved)" : ""}${first.quote ? ` on “${first.quote}”` : " on the page"}`,
        line(first),
        ...rows.filter((r) => r.reply_to === first.id).map(line),
      ].join("\n"),
    )
    .join("\n\n");
}

export const comments = operation({
  name: "comments",
  command: {
    help: "  artifact comments <url> [--all]   Open comment threads on a page (--all: settled ones too)",
    words: [1, 1],
    usage: "comments <url> [--all]",
    options: { all: flag },
    input: ({ words: [url], options: { all } }) => ({ url, all }),
  },
  tool: {
    title: "Read a page's comments",
    description:
      "The comment threads on a page: what people asked or noted, each on the whole page or on a quoted passage. " +
      "Settled threads are left out unless all is true. Reply with the comment tool, after changing the page if they asked for a change.",
    input: (z) => ({
      url: z.string().describe("The page URL"),
      all: z.boolean().optional().describe("Include settled (resolved) threads"),
    }),
  },
  run: async ({ url }) => {
    const s = session();
    return signedJson<CommentListResponse>(s, "GET", `/api/v1/artifacts/${artifactIdFromUrl(s, url)}/comments`);
  },
  text: (r, { all = false }) => formatComments(r.comments, all) || "No open comments.",
});

export const comment = operation({
  name: "comment",
  command: {
    help: `  artifact comment <url> <text…> [--reply-to <id>] [--resolve]
                                    Comment on a page, or reply in a thread and settle it`,
    words: [1, Infinity],
    usage: "comment <url> <text…> [--reply-to <id>] [--resolve]",
    options: { "reply-to": value, resolve: flag },
    input: ({ words: [url, ...words], options: o, usage }) => {
      const body = words.join(" ").trim();
      if (!body) throw usage();
      return { url, body, reply_to: o["reply-to"], resolve: o.resolve };
    },
  },
  tool: {
    title: "Comment on a page",
    description:
      "Comment on a page, or reply in a thread (reply_to: the id in brackets that the comments tool shows). With resolve, the thread is " +
      "settled after the reply: use it when you did what the thread asked.",
    input: (z) => ({
      url: z.string().describe("The page URL"),
      body: z.string().describe("The comment"),
      reply_to: z.string().optional().describe("The thread to reply in"),
      quote: z
        .string()
        .optional()
        .describe("For a new thread: the passage of the page it is about, as it appears there"),
      resolve: z.boolean().optional().describe("With reply_to: settle the thread"),
    }),
  },
  run: async ({ url, body, reply_to, quote, resolve }) => {
    const s = session();
    const request: CommentRequest = {
      body,
      reply_to: reply_to || undefined,
      quote: quote || undefined,
      resolve: resolve || undefined,
    };
    return signedJson<{ id: string; url: string }>(
      s,
      "POST",
      `/api/v1/artifacts/${artifactIdFromUrl(s, url)}/comments`,
      request,
    );
  },
  text: (r) => `Commented: ${r.url}`,
});
