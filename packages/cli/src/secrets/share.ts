import type { SecretCreate, SecretCreateResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { plural } from "../format.ts";
import { operation } from "../operation.ts";
import { numberOf, value, values } from "../options.ts";
import { encryptForLink } from "./encrypt.ts";
import { file, hours, keys, keysFrom, label } from "./input.ts";
import { readSecretItems } from "./items.ts";

/** The first browser that opens the link and presses Show reads the values; no further step is needed. */
export const share = operation({
  name: "secret share",
  command: {
    help: `  artifact secret share <file> --label <l> [--key NAME[=Shown name]]... [--hours n]
                                    Encrypt values now and print a link; the first browser that opens it reads them`,
    words: [1, 1],
    usage: "secret share <file> --label <what it is> [--key NAME[=Shown name]]... [--hours n]",
    options: { label: value, key: values, hours: value },
    input: ({ words: [path], options: o, usage }) => {
      if (!o.label) throw usage();
      return {
        label: o.label,
        file_path: path,
        keys: keysFrom(o.key),
        expires_in_hours: numberOf(o.hours, "hours"),
      };
    },
  },
  tool: {
    title: "Make a link that hands a secret to the first browser that opens it",
    description:
      "Hand a secret (a password, an API key) to someone in one step. Encrypts values from a local file here, stores only the " +
      "ciphertext, and returns a link whose key is after the # (browsers never send that part to the server). The first browser " +
      "that opens the link and presses Show reads the values; from then on no other browser can, even with the link. The file can be " +
      '.env (KEY=VALUE), JSON ({"NAME": "value"}) or any text file (one item). Never write a secret value into the arguments or ' +
      "the conversation. The link itself lets whoever opens it first read the secret: give it only to the user to pass on, and " +
      "check secret_status afterwards to see who opened it. Prefer this to secret_request unless the user wants to compare key fingerprints.",
    input: (z) => ({ label: label(z), file_path: file(z), keys: keys(z), expires_in_hours: hours(z) }),
  },
  run: async ({ label, file_path, keys, expires_in_hours }) => {
    const items = readSecretItems(file_path, keys);
    // The site gets the ciphertext; the secret that opens it is only in the link.
    const { linkSecret, envelope } = await encryptForLink({ items });
    const s = session();
    const made = await signedJson<SecretCreateResponse>(s, "POST", "/api/v1/secrets", {
      label,
      share: envelope,
      expires_in_hours,
    } satisfies SecretCreate);
    if (made.mode !== "share") {
      // A site from before share links ignores `share` and makes an ordinary request: undo it.
      await signedJson(s, "DELETE", `/api/v1/secrets/${made.id}`).catch(() => undefined);
      throw new ArtifactError(
        "This deployment does not support share links yet. Update the Worker (pnpm run deploy), then try again.",
        "unsupported",
      );
    }
    return { ...made, url: `${made.url}#${linkSecret}`, names: items.map((i) => i.name) };
  },
  text: {
    person: (r) =>
      `Share link ${r.id} (${r.names.join(", ")}). Give this whole link, including the part after #, to the recipient:\n${r.url}\n` +
      `The first browser that opens it and presses Show is the only one that can read it. It works until ${r.expires_at}.`,
    agent: (r) =>
      `Created share link ${r.id} ("${r.label}") with ${plural(r.names.length, "item")} (${r.names.join(", ")}). ` +
      `Give this whole link, including the part after #, to the user to pass on: ${r.url}\n` +
      `It works until ${r.expires_at}. The first browser that opens it and presses Show is the only one that can read it.`,
  },
});
