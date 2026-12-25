import type { SecretCreate, SecretCreateResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { operation } from "../operation.ts";
import { numberOf, value } from "../options.ts";
import { hours, label } from "./input.ts";

/** Handing over in two steps: the recipient's browser makes a key first, and `secret send` encrypts for it. */
export const request = operation({
  name: "secret request",
  command: {
    help: "  artifact secret request --label <l> [--hours n]   Make a link for the recipient (72 h by default, at most 168)",
    usage: "secret request --label <what it is> [--hours n]",
    options: { label: value, hours: value },
    input: ({ options: o, usage }) => {
      if (!o.label) throw usage();
      return { label: o.label, expires_in_hours: numberOf(o.hours, "hours") };
    },
  },
  tool: {
    title: "Ask for a secret handoff link",
    description:
      "Start handing a secret (a password, an API key) to someone. Returns a link for the recipient; the user sends it to them by any " +
      "channel. When they open it, their browser makes a key pair, and only that browser can decrypt what you send. Then check " +
      "secret_status and call secret_send. Never put a secret in a page or in the conversation; use this instead.",
    input: (z) => ({ label: label(z), expires_in_hours: hours(z) }),
  },
  run: (request) =>
    signedJson<SecretCreateResponse>(session(), "POST", "/api/v1/secrets", request satisfies SecretCreate),
  text: {
    person: (r) => `Request ${r.id}. Give this link to the recipient:\n${r.url}\nIt works until ${r.expires_at}.`,
    agent: (r) =>
      `Created secret request ${r.id} ("${r.label}"). Give this link to the recipient: ${r.url}\n` +
      `It works until ${r.expires_at}. The link alone never reveals the secret. After the recipient opens it, check secret_status, then call secret_send.`,
  },
});
