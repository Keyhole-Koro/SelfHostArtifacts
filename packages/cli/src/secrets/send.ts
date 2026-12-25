import type { SecretSummary } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { fingerprint } from "../crypto.ts";
import { ArtifactError } from "../error.ts";
import { plural } from "../format.ts";
import { operation } from "../operation.ts";
import { values } from "../options.ts";
import { encryptForRecipient } from "./encrypt.ts";
import { file, keys, keysFrom, secretId } from "./input.ts";
import { readSecretItems } from "./items.ts";

const NOT_READY: Record<string, string> = {
  waiting: "Nobody has opened the link yet. Send it to the recipient and wait until the status is claimed.",
  sealed: "This request already holds a secret. Delete it and make a new request to send something else.",
  received: "The recipient already received and deleted this request. Make a new request.",
  deleted: "This request was deleted. Make a new request.",
  expired: "This request has expired. Make a new request.",
};

export const send = operation({
  name: "secret send",
  command: {
    help: `  artifact secret send <id> <file> [--key NAME[=Shown name]]...
                                    Encrypt values from a .env, JSON or text file and send them`,
    words: [2, 2],
    usage: "secret send <id> <file> [--key NAME[=Shown name]]...",
    options: { key: values },
    input: ({ words: [id, path], options: { key } }) => ({ id, file_path: path, keys: keysFrom(key) }),
  },
  tool: {
    title: "Send a secret to the recipient's browser",
    description:
      "Encrypt values from a local file for the recipient's browser and store only the ciphertext. The file can be .env (KEY=VALUE), " +
      'JSON ({"NAME": "value"}), or any text file (sent as one item). Never write a secret value into this tool\'s arguments or the ' +
      "conversation: pass the file path, and keys to choose or rename items. The result lists names, never values. Works once per " +
      "request, after the recipient has opened the link (status claimed).",
    input: (z) => ({
      id: z.string().describe("The request id from secret_request"),
      file_path: file(z),
      keys: keys(z),
    }),
  },
  run: async ({ id: given, file_path, keys }) => {
    const s = session();
    const id = secretId(given);
    const items = readSecretItems(file_path, keys);
    const secret = await signedJson<SecretSummary>(s, "GET", `/api/v1/secrets/${id}`);
    if (secret.mode === "share")
      throw new ArtifactError(
        "This is a share link: its values were put when it was made. Make a new one with secret_share to send something else.",
        "share_mode",
      );
    if (secret.status !== "claimed" || !secret.public_key)
      throw new ArtifactError(
        NOT_READY[secret.status] ?? `The request is ${secret.status}.`,
        `secret_${secret.status}`,
      );
    const envelope = await encryptForRecipient(id, secret.public_key, { items });
    await signedJson(s, "PUT", `/api/v1/secrets/${id}/sealed`, { envelope });
    // Names only, never values.
    return { id, names: items.map((i) => i.name), fingerprint: await fingerprint(secret.public_key) };
  },
  text: {
    person: (r) => `Sent ${r.names.join(", ")} to the browser with key fingerprint ${r.fingerprint}.`,
    agent: (r) =>
      `Sent ${plural(r.names.length, "item")} (${r.names.join(", ")}) to the browser whose key fingerprint is ${r.fingerprint}. ` +
      "The recipient's page shows them now and deletes them from the server when they are done.",
  },
});
