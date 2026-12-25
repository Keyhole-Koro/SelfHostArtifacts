import { VAULT_TARGET_KINDS, type VaultStatusResponse } from "@artifact/shared";
import { ArtifactError } from "../error.ts";
import { utcMinute } from "../format.ts";
import { command, operation, tool } from "../operation.ts";
import { flag, orEmpty, value } from "../options.ts";
import { vaultImport } from "./import.ts";
import { isPlaintextTarget } from "./plaintext.ts";
import { formatPush, vaultPush } from "./push.ts";
import { shellQuote } from "./shell-quote.ts";
import { formatStatus, vaultStatus, vaultStatusAll } from "./status.ts";
import { vaultTargetAdd, vaultTargetRemove, vaultTargets } from "./targets.ts";

export const addTarget = command({
  name: "vault target add",
  help: `  artifact vault target add <collection> <name> <kind://address> [--plaintext-ok]
                                    Where the value must go: gcp://<project>/<secret>, circleci://<gh>/<org>/<context>/<VAR>[?token=<col>/<name>],
                                    github://<owner>/<repo>/<NAME>[?environment=…], wrangler://<worker>/<NAME>, envfile:///path/.env#KEY`,
  words: [3, 3],
  usage: "vault target add <collection> <name> <kind://address> [--plaintext-ok]",
  options: { "plaintext-ok": flag },
  run: ({ words: [collection, name, address], options: o }) =>
    vaultTargetAdd(collection, name, address, { plaintextOk: o["plaintext-ok"] }),
  text: (r, { words: [collection, name] }) =>
    `${collection}/${name} will be delivered to ${r.address}. \`artifact vault push ${collection} ${name}\` delivers it.`,
});

/** One entry of the help tells of both. */
const REMOVE_OR_LIST = "  artifact vault target remove|list <collection> <name> [<address|id>]";

export const removeTarget = command({
  name: "vault target remove",
  help: REMOVE_OR_LIST,
  words: [3, 3],
  usage: "vault target remove <collection> <name> <address|id>",
  run: ({ words: [collection, name, addressOrId] }) => vaultTargetRemove(collection, name, addressOrId),
  text: (r, { words: [collection, name] }) =>
    r.removed
      ? `Removed ${r.address} from ${collection}/${name}. Its delivery records stay.`
      : `${r.address} was already removed.`,
});

export const listTargets = command({
  name: "vault target list",
  help: REMOVE_OR_LIST,
  words: [2, 2],
  usage: "vault target list <collection> <name>",
  run: ({ words: [collection, name] }) => vaultTargets(collection, name),
  text: (r, { words: [collection, name] }) =>
    r
      .map(
        (t) =>
          `${t.id}  ${t.address}${t.delivered ? `  v${t.delivered.version} delivered ${utcMinute(t.delivered.delivered_at)}` : "  not delivered"}${t.plaintext_ok ? "  [plaintext]" : ""}`,
      )
      .join("\n") || `${collection}/${name} has no targets.`,
});

/** The three above in one. An agent may not add a target that leaves a plaintext copy. */
export const targetTool = tool({
  name: "vault_target",
  title: "Say where a vault value must be delivered",
  description:
    "Lists, adds or removes a secret's delivery targets. A target is `kind://address`: gcp://<project>/<secret id> (Secret Manager), " +
    "circleci://<gh|bb>/<org>/<context>/<VARIABLE>[?token=<collection>/<name>] (the token is itself a vault secret), " +
    "github://<owner>/<repo>/<NAME>[?environment=<env>], wrangler://<worker>/<NAME>[?config=…&cwd=…]. An envfile:///absolute/path/.env#KEY " +
    "target (a plaintext copy on this computer, which you could read) is added only by the user in a terminal. " +
    "Adding a target delivers nothing by itself: call vault_push.",
  input: (z) => ({
    collection: z.string(),
    name: z.string(),
    add: z.string().optional().describe("A target address to add"),
    remove: z.string().optional().describe("A target address or id to remove"),
  }),
  run: async ({ collection, name, add, remove }) => {
    if (add) {
      if (isPlaintextTarget(add))
        throw new ArtifactError(
          `${add.trim()} would leave a plaintext copy on this computer that you could read, so only the user adds it: ask them to run ` +
            `\`artifact vault target add ${shellQuote(collection)} ${shellQuote(name)} ${shellQuote(add.trim())} --plaintext-ok\` in a terminal. vault_push keeps it up to date afterwards.`,
          "plaintext_refused",
        );
      const { address } = await vaultTargetAdd(collection, name, add);
      return `${collection}/${name} will be delivered to ${address}. vault_push delivers it.`;
    }
    if (remove) {
      const { address, removed } = await vaultTargetRemove(collection, name, remove);
      return removed
        ? `Removed ${address} from ${collection}/${name}; its delivery records stay.`
        : `${address} was already removed.`;
    }
    const targets = await vaultTargets(collection, name);
    return (
      targets
        .map(
          (t) =>
            `${t.address}${t.delivered ? ` — v${t.delivered.version} delivered ${t.delivered.delivered_at}` : " — not delivered"}${t.plaintext_ok ? " [plaintext]" : ""}`,
        )
        .join("\n") || `${collection}/${name} has no targets.`
    );
  },
});

const formatStatuses = (all: VaultStatusResponse[]) =>
  all
    .map((r) => {
      const lines = formatStatus(r).split("\n");
      return [r.collection, ...lines.map((l) => `  ${l}`)].join("\n");
    })
    .join("\n\n") || "No readable collections.";

export const status = operation({
  name: "vault status",
  command: {
    help: "  artifact vault status [collection]   Each target: delivered at the current version, stale, or never delivered",
    words: [0, 1],
    input: ({ words: [collection] }) => ({ collection }),
  },
  tool: {
    title: "Where each vault value has been delivered",
    description:
      "For each secret of a collection (or of every readable collection), its delivery targets and whether the current version arrived there: " +
      'delivered, STALE (an older version is there), NOT DELIVERED, or FAILED. Use it before vault_push, and to answer "is X up to date in CircleCI?".',
    annotations: { readOnlyHint: true },
    input: (z) => ({ collection: z.string().optional() }),
  },
  run: async ({ collection }) => (collection ? vaultStatus(collection) : vaultStatusAll()),
  text: (r) => (Array.isArray(r) ? formatStatuses(r) : formatStatus(r)),
});

export const push = {
  command: command({
    name: "vault push",
    help: `  artifact vault push <collection> [name] [--dry-run] [--force] [--only gcp,github] [--no-verify]
                                    Deliver the current version where it is stale; records what arrived`,
    words: [1, 2],
    usage: "vault push <collection> [name] [--dry-run] [--force] [--only gcp,github] [--no-verify]",
    options: { "dry-run": flag, force: flag, only: value, "no-verify": flag },
    run: ({ words: [collection, name], options: o }) =>
      vaultPush(collection, {
        name,
        dryRun: o["dry-run"],
        force: o.force,
        only: o.only?.split(",").map((kind) => kind.trim()),
        verify: !o["no-verify"],
      }),
    text: (r) => formatPush(r, "Run without --dry-run to deliver."),
    failed: (r) => r.counts.failed > 0,
  }),

  /** It shows only the plan until it is told to apply it. */
  tool: tool({
    name: "vault_push",
    title: "Deliver vault values to their targets",
    description:
      "Delivers each stale value of a collection (or of one secret) to its targets: a new Secret Manager version through gcloud, a CircleCI context " +
      "variable, a GitHub Actions secret through gh, a Worker secret through wrangler, or a KEY in a 0600 env file. Values are opened on this " +
      "computer and go only to the tool's standard input or an HTTPS body; nothing is returned to you. By default this only shows the plan; " +
      "pass apply: true when the user asked to deliver. Secret Manager deliveries are read back and compared. An env file is written only " +
      "if the user confirmed that target on this computer.",
    annotations: { destructiveHint: true },
    input: (z) => ({
      collection: z.string(),
      name: z.string().optional().describe("One secret; all of the collection by default"),
      apply: z.boolean().optional().describe("Actually deliver. Without it, only the plan is shown"),
      force: z.boolean().optional().describe("Deliver even where the current version is recorded as delivered"),
      only: z.array(z.enum(VAULT_TARGET_KINDS)).optional().describe("Only these kinds of targets"),
    }),
    run: async ({ collection, apply, ...options }) =>
      formatPush(await vaultPush(collection, { ...options, dryRun: !apply }), "Pass apply: true to deliver."),
  }),
};

export const importValue = command({
  name: "vault import",
  help: `  artifact vault import <collection> <name> gcp://<project>/<secret id> [--description <d>] [--used-by <w>]
                                    Bring a Secret Manager value into the vault and record it as delivered`,
  words: [3, 3],
  usage: "vault import <collection> <name> gcp://<project>/<secret id> [--description <d>] [--used-by <w>]",
  options: { description: orEmpty(value), "used-by": orEmpty(value) },
  run: ({ words: [collection, name, address], options: o }) =>
    vaultImport(collection, name, address, { description: o.description, usedBy: o["used-by"] }),
  text: (r) =>
    `Imported ${r.collection}/${r.name} as version ${r.version} (${r.bytes} bytes) from ${r.target} (${r.remote_ref}), recorded as delivered there.`,
});
