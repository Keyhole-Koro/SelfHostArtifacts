import type { SecretListResponse, SecretSummary } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { fingerprint } from "../crypto.ts";
import { command, tool } from "../operation.ts";
import { numberOf, value } from "../options.ts";
import { secretId } from "./input.ts";

interface SecretState extends SecretSummary {
  /** Computed here from the public key, so a site that swapped the key cannot fake it. */
  fingerprint: string | null;
}

async function secretStatus(id: string): Promise<SecretState> {
  const secret = await signedJson<SecretSummary>(session(), "GET", `/api/v1/secrets/${secretId(id)}`);
  return { ...secret, fingerprint: secret.public_key ? await fingerprint(secret.public_key) : null };
}

const recentSecrets = (limit = 25) =>
  signedJson<SecretListResponse>(session(), "GET", `/api/v1/secrets?limit=${limit}`);

const NEXT_STEP: Record<string, string> = {
  waiting: "Nobody has opened the link yet. Make sure the recipient got it.",
  claimed: "Ready to send with secret_send.",
  sealed: "Sent; waiting for the recipient to finish.",
  received: "The recipient received it and deleted it from the server.",
  deleted: "Deleted.",
  expired: "Expired. Make a new request if it is still needed.",
};

const NEXT_STEP_OF_SHARE: Record<string, string> = {
  ...NEXT_STEP,
  waiting: "Nobody has pressed Show yet. Make sure the recipient got the whole link.",
  sealed: "Opened: only that browser can read it now. If that was not the recipient, delete it and make a new link.",
};

/** What the browser says of itself. Whoever opened the link could have written anything there, so it is quoted. */
const browserOf = ({ claim_user_agent: says }: SecretState) =>
  says ? JSON.stringify(says.length > 160 ? `${says.slice(0, 159)}…` : says) : "unknown browser";

function formatSecret(x: SecretState): string {
  const share = x.mode === "share";
  return [
    `${x.label} — ${x.status}${share ? " (share link)" : ""}`,
    `Created ${x.created_at}, works until ${x.expires_at}`,
    x.claimed_at && `Opened ${x.claimed_at} from ${x.claim_ip ?? "unknown IP"} (${browserOf(x)})`,
    x.fingerprint && !share && `Key fingerprint: ${x.fingerprint} (the recipient's page shows the same digits)`,
    x.opened_at && `Recipient fetched the secret ${x.opened_at}`,
    (share ? NEXT_STEP_OF_SHARE : NEXT_STEP)[x.status],
  ]
    .filter(Boolean)
    .join("\n");
}

export const status = {
  command: command({
    name: "secret status",
    help: "  artifact secret status [id] [--limit n]           Who opened it and the key fingerprint; without id, recent requests",
    words: [0, 1],
    options: { limit: value },
    run: async ({ words: [id], options: { limit } }) =>
      id ? secretStatus(id) : recentSecrets(numberOf(limit, "limit")),
    text: (r) =>
      "secrets" in r
        ? r.secrets.map((x) => `${x.id}  ${x.status.padEnd(8)}  ${x.label}`).join("\n") || "No secret requests yet."
        : formatSecret(r),
  }),

  tool: tool({
    name: "secret_status",
    title: "Check a secret handoff",
    description:
      "Show whether the recipient has opened the link (when, from which IP and browser) and the fingerprint of their key. Without id, " +
      "list recent requests. Before secret_send, make sure the open looks like the intended person; if in doubt, ask the user to compare " +
      "the fingerprint with the 12 digits on the recipient's page.",
    input: (z) => ({ id: z.string().optional().describe("The request id from secret_request") }),
    run: async ({ id }) => {
      if (id) return formatSecret(await secretStatus(id));
      const { secrets } = await recentSecrets();
      return (
        secrets
          .map((x) => `${x.id}  ${x.status}  ${x.label}  (created ${x.created_at}, expires ${x.expires_at})`)
          .join("\n") || "No secret requests yet."
      );
    },
  }),
};
