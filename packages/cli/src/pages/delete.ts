import { pageIdFrom, session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { forgetPage } from "../profile.ts";

export const remove = operation({
  name: "delete",
  command: {
    help: "  rolltop delete <url>              Move to the trash (restorable for 30 days)",
    words: [1, 1],
    usage: "delete <url>",
    input: ({ words: [url] }) => ({ url }),
  },
  tool: {
    title: "Delete a page",
    description:
      "Move a page to the trash; the user can restore it from Settings for 30 days. Only do this when they asked for this page to be deleted.",
    annotations: { destructiveHint: true },
    input: (z) => ({ url: z.string() }),
  },
  run: async ({ url }) => {
    const s = session();
    const id = await pageIdFrom(s, url);
    const r = await signedJson<{ restore: string }>(s, "DELETE", `/api/v1/artifacts/${id}`);
    await forgetPage(id);
    return r;
  },
  text: {
    person: (r) => `Moved to the trash. Restore it at ${r.restore}`,
    agent: (r) => `Moved to the trash. It can be restored at ${r.restore}`,
  },
});
