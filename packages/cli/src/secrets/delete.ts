import { session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { secretId } from "./input.ts";

export const remove = operation({
  name: "secret delete",
  command: {
    help: "  rolltop secret delete <id>                        End the request and delete the ciphertext",
    words: [1, 1],
    usage: "secret delete <id>",
    input: ({ words: [id] }) => ({ id }),
  },
  tool: {
    title: "Delete a secret request",
    description:
      "End a secret request and delete its ciphertext; the link stops working. Only when the user asks for it.",
    annotations: { destructiveHint: true },
    input: (z) => ({ id: z.string().describe("The request id") }),
  },
  run: ({ id }) => signedJson<{ status: string }>(session(), "DELETE", `/api/v1/secrets/${secretId(id)}`),
  text: (r) => (r.status === "deleted" ? "Deleted. The link no longer works." : `It had already ended (${r.status}).`),
});
