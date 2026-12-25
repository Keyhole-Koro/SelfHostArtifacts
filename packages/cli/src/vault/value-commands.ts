import { buffer } from "node:stream/consumers";
import { ArtifactError, badArgs } from "../error.ts";
import { command, operation, tool } from "../operation.ts";
import { flag, numberOf, orEmpty, value } from "../options.ts";
import { ALLOWED_TOOLS, ALLOWED_USES } from "./pipes/check.ts";
import { type PutResult, vaultDestroy, vaultLedger, vaultPut, vaultSecret } from "./secrets.ts";
import { shellQuote } from "./shell-quote.ts";
import { type ValueSink, vaultUse } from "./use.ts";
import { type ValueSource, valueAsText, withoutNewline } from "./value.ts";

/** A value is opened only on this computer and goes to a file or a command, never into an argument or a conversation. */

export const show = command({
  name: "vault show",
  help: "  artifact vault show <collection> <name>              Versions of a secret",
  words: [2, 2],
  usage: "vault show <collection> <name>",
  run: ({ words: [collection, name] }) => vaultSecret(collection, name),
  text: (r) =>
    `${r.collection}/${r.name}  v${r.current_version}${r.description ? `  ${r.description}` : ""}${r.used_by ? `\nUsed by: ${r.used_by}` : ""}\n` +
    r.versions
      .map(
        (v) =>
          `  v${v.version}  ${v.created_at}  by ${v.created_by}${v.destroyed_at ? `  destroyed ${v.destroyed_at}` : ""}`,
      )
      .join("\n"),
});

/** Of several options that exclude each other: a second one that did nothing would look as if it had worked. */
function onlyOne(options: Record<string, unknown>, names: string[]): void {
  const given = names.filter((name) => options[name] !== undefined).map((name) => `--${name}`);
  const last = given.pop();
  if (given.length) throw badArgs(`Give only one of ${given.join(", ")} and ${last}.`);
}

/** Where `vault put` takes the value from. */
async function sourceFrom(o: {
  from?: string;
  generate?: boolean;
  bytes?: string;
  stdin?: boolean;
}): Promise<ValueSource> {
  onlyOne(o, ["from", "generate", "stdin"]);
  if (o.bytes !== undefined && !o.generate)
    throw badArgs("--bytes goes with --generate: it says how many random bytes to make.");
  if (o.from) return { file: o.from };
  if (o.generate) return { generate: numberOf(o.bytes, "bytes") ?? 0 };
  if (o.stdin) return { bytes: withoutNewline(await buffer(process.stdin)) };
  throw badArgs(
    "Say where the value comes from: --from <file>, --generate, or --stdin. Do not pass the value as an argument.",
  );
}

const formatStored = (r: PutResult) =>
  `Stored ${r.collection}/${r.name} as version ${r.version} (${r.bytes} bytes${r.generated ? ", generated" : ""}).`;

export const put = {
  command: command({
    name: "vault put",
    help: `  artifact vault put <collection> <name> (--from <file> | --generate [--bytes n] | --stdin)
      [--description <d>] [--used-by <what reads it>]  Encrypt a value here and store it as a new version`,
    words: [2, 2],
    usage:
      "vault put <collection> <name> (--from <file> | --generate [--bytes n] | --stdin) [--description <d>] [--used-by <w>]",
    options: {
      from: value,
      generate: flag,
      bytes: value,
      stdin: flag,
      description: orEmpty(value),
      "used-by": orEmpty(value),
    },
    run: async ({ words: [collection, name], options: o }) =>
      vaultPut(collection, name, await sourceFrom(o), { description: o.description, usedBy: o["used-by"] }),
    text: formatStored,
  }),

  tool: tool({
    name: "vault_put",
    title: "Store a secret value in the vault",
    description:
      "Encrypt a value on this computer and store it as a new version of `name` in `collection`. The value comes from a local file " +
      "(`file_path`) or is generated here (`generate`: random bytes, base64url). Never write a secret value into the arguments or the " +
      "conversation. Say what uses it (`used_by`) so the ledger stays useful. Needs no read access to the collection.",
    input: (z) => ({
      collection: z.string(),
      name: z.string().describe("Letters, digits, - _ . — e.g. MAIL_API_KEY"),
      file_path: z
        .string()
        .optional()
        .describe("Absolute path of a file whose whole content is the value (a trailing newline is dropped)"),
      generate: z.boolean().optional().describe("Make a new random value here instead of reading a file"),
      bytes: z.number().int().min(16).max(128).optional().describe("How many random bytes to generate (32 by default)"),
      description: z.string().optional().describe("What it is, one line"),
      used_by: z
        .string()
        .optional()
        .describe('What reads it, e.g. "Cloud Run harbor-web (MAIL_API_KEY), CircleCI context harbor-prod"'),
    }),
    run: async ({ collection, name, file_path, generate, bytes = 0, description, used_by }) => {
      if (!file_path === !generate)
        throw badArgs(
          "Pass either file_path (a file holding the value) or generate: true. Never pass the value itself.",
        );
      const source = file_path ? { file: file_path } : { generate: bytes };
      return formatStored(await vaultPut(collection, name, source, { description, usedBy: used_by }));
    },
  }),
};

/** Where `vault use` puts the value. */
function sinkFrom(o: { out?: string; run?: boolean; reveal?: boolean }, words: string[]): ValueSink {
  onlyOne(o, ["out", "run", "reveal"]);
  if (words.length && !o.run)
    throw badArgs("Only --run takes a command: artifact vault use <collection> <name> --run -- <command…>");
  if (o.out) return { file: o.out };
  if (o.run) return { command: words };
  if (o.reveal) return { reveal: true };
  throw badArgs(
    `Say where the value goes: --out <file>, --reveal (prints it), or --run -- one of:\n${ALLOWED_USES.map((u) => `  ${u}`).join("\n")}`,
  );
}

export const use = {
  command: command({
    name: "vault use",
    help: `  artifact vault use <collection> <name> (--out <file> | --run -- <command> | --reveal) [--version n]
                                    Open a value and write it to a 0600 file, pipe it into a command that stores it
                                    (gcloud secrets versions add, gh secret set, wrangler secret put or
                                    circleci context store-secret; no other), or print it`,
    words: [2, Infinity],
    usage: "vault use <collection> <name> (--out <file> | --run -- <command…> | --reveal) [--version n]",
    options: { out: value, run: flag, reveal: flag, version: value },
    run: ({ words: [collection, name, ...words], options: o }) => {
      const sink = sinkFrom(o, words);
      return vaultUse(collection, name, sink, numberOf(o.version, "version"));
    },
    raw: true,
    text: ({ collection, name, version, delivered }) => {
      if ("value" in delivered)
        return process.stdout.isTTY ? `${valueAsText(delivered.value, "a terminal")}\n` : delivered.value;
      const what = `${collection}/${name} v${version}`;
      if ("file" in delivered) return `Wrote ${what} to ${delivered.file} (0600).\n`;
      const said = delivered.stdout.trim();
      return `Piped ${what} into ${delivered.command}.${said ? `\n${said}` : ""}\n`;
    },
    json: (r) => ("value" in r.delivered ? { ...r, delivered: { value: valueAsText(r.delivered.value, "JSON") } } : r),
  }),

  tool: tool({
    name: "vault_use",
    title: "Use a secret value without seeing it",
    description:
      "Open a vault value on this computer and pipe it into the standard input of a command that stores it where it is needed. " +
      "Only these uses are allowed; each word and flag is checked and anything else is refused:\n" +
      ALLOWED_USES.map((u) => `- ${u}`).join("\n") +
      "\nThe command runs without a shell, outside your project in an empty directory, with the tool's own login on this computer. " +
      "You get the exit status and the tool's short message, never the value: output that contains it is withheld. " +
      "Writing a value to a file is not available to you (a file is a plaintext copy you could read); if a tool really needs a file, " +
      "ask the user to run `artifact vault use <collection> <name> --out <path>` in a terminal. For a value that must reach the same " +
      "place again, prefer vault_target and vault_push. The read is recorded in the audit log.",
    input: (z) => ({
      collection: z.string(),
      name: z.string(),
      version: z.number().int().min(1).optional().describe("A past version; the latest by default"),
      into: z
        .union([
          z.object({
            command: z
              .array(z.string())
              .min(1)
              .describe(
                `One of the allowed uses as words, e.g. ["gcloud", "secrets", "versions", "add", "mail-api-key", "--data-file=-", "--project", "my-project"]. First word: ${ALLOWED_TOOLS.join(", ")}. The value goes to its standard input, never into an argument`,
              ),
          }),
          z.object({
            file_path: z.string().describe("Not available to agents: refused, with what to ask the user instead"),
          }),
        ])
        .describe("Where the value goes"),
    }),
    run: async ({ collection, name, version, into }) => {
      if ("file_path" in into)
        throw new ArtifactError(
          "vault_use does not write files for agents: a file is a plaintext copy that you, or anything you run, could read. Pipe the value " +
            `into one of the allowed commands instead, or, if a file is really needed, ask the user to run \`artifact vault use ${shellQuote(collection)} ${shellQuote(name)} --out ${shellQuote(into.file_path)}\` in a terminal.`,
          "file_refused",
        );
      const r = await vaultUse(collection, name, { command: into.command }, version);
      if (!("command" in r.delivered)) return `Opened ${r.collection}/${r.name} v${r.version}.`;
      const said = [r.delivered.stdout, r.delivered.stderr].filter(Boolean).join("\n");
      return `Piped ${r.collection}/${r.name} v${r.version} into ${r.delivered.command} (exit 0).${said ? `\n${said}` : ""}`;
    },
  }),
};

export const ledger = command({
  name: "vault ledger",
  help: "  artifact vault ledger <collection> <name> [--description <d>] [--used-by <w>]",
  words: [2, 2],
  usage: "vault ledger <collection> <name> [--description <d>] [--used-by <w>]",
  options: { description: orEmpty(value), "used-by": orEmpty(value) },
  run: ({ words: [collection, name], options: o }) =>
    vaultLedger(collection, name, { description: o.description, usedBy: o["used-by"] }),
  text: (r) => `${r.name}: ${r.description ?? "(no description)"}${r.used_by ? ` — used by ${r.used_by}` : ""}`,
});

export const destroy = operation({
  name: "vault destroy",
  command: {
    help: `  artifact vault destroy <collection> <name> [--version n]
                                    Destroy one version's value, or the whole secret`,
    words: [2, 2],
    usage: "vault destroy <collection> <name> [--version n]",
    options: { version: value },
    input: ({ words: [collection, name], options: { version } }) => ({
      collection,
      name,
      version: numberOf(version, "version"),
    }),
  },
  tool: {
    title: "Destroy a secret value",
    description:
      "Destroy one version's value for good, or delete a whole secret with all its versions. Only when the user asks for it.",
    annotations: { destructiveHint: true },
    input: (z) => ({
      collection: z.string(),
      name: z.string(),
      version: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Destroy only this version; without it, the whole secret is deleted"),
    }),
  },
  run: ({ collection, name, version }) => vaultDestroy(collection, name, version),
  text: (r, { collection, name }) => {
    if (r.deleted) return `Deleted ${collection}/${name} and all its versions.`;
    if (r.destroyed) return `Destroyed version ${r.version} of ${collection}/${name}.`;
    return `Version ${r.version} was already destroyed.`;
  },
});
