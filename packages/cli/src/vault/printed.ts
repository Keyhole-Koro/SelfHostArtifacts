import { ArtifactError } from "../error.ts";
import type { Ran } from "../program.ts";

/**
 * What a tool printed, as others may see it. It can repeat the value that the tool was given, and it goes to an agent, a
 * terminal and the records on the site: so the value is looked for first, and what holds it is not shown.
 */

export const WITHHELD = "(not shown: it contained the value)";

/** Any 16 characters in a row of a form give the value away in part, as a cut-short message would. */
const PIECE = 16;

/**
 * The value as a tool might print it: as is, without its white space, one line of it, JSON- or
 * URL-escaped, in hex, in base64 at each byte offset. However short the value is, it is looked for:
 * a PIN of three digits is a secret too, and a message withheld for nothing costs little.
 */
function valueForms(value: Uint8Array): { form: string; anyCase: boolean }[] {
  const bytes = Buffer.from(value);
  const text = bytes.toString("utf8");
  const forms = new Map<string, boolean>();
  const add = (form: string, min = 4, anyCase = false) => {
    if (form.length >= min) forms.set(anyCase ? form.toLowerCase() : form, anyCase);
  };
  add(text.trim(), 1);
  add(text.replace(/\s+/g, ""));
  // The longer lines of a value are found as pieces of it.
  for (const line of text.split("\n")) if (line.trim().length < PIECE) add(line.trim(), 8);
  const json = JSON.stringify(text).slice(1, -1);
  add(json);
  add(json.replace(/\//g, "\\/"));
  add(encodeURIComponent(text), 4, true);
  add(encodeURIComponent(text).replace(/%20/g, "+"), 4, true);
  add(bytes.toString("hex"), 4, true);
  // Inside a longer base64 text the value can start at any of three byte offsets; keep the characters
  // that depend on the value alone.
  for (let shift = 0; shift < 3; shift++) {
    const b64 = Buffer.concat([Buffer.alloc(shift), bytes]).toString("base64");
    const core = b64.slice(Math.ceil((shift * 8) / 6), Math.floor(((shift + bytes.length) * 8) / 6));
    add(core);
    add(core.replace(/\+/g, "-").replace(/\//g, "_"));
  }
  return [...forms].map(([form, anyCase]) => ({ form, anyCase }));
}

/**
 * Whether `text` holds the value, or 16 characters in a row of it, in any of the forms above. The
 * text is also searched with its white space taken out, for a value broken into lines.
 */
export function containsValue(text: string, value: Uint8Array): boolean {
  if (!text) return false;
  const texts = [text, text.replace(/\s+/g, "")];
  const lowered = texts.map((t) => t.toLowerCase());
  for (const { form, anyCase } of valueForms(value)) {
    const haystacks = anyCase ? lowered : texts;
    const count = form.length > PIECE ? form.length - PIECE + 1 : 1;
    for (let i = 0; i < count; i++) {
      const piece = form.length > PIECE ? form.slice(i, i + PIECE) : form;
      if (haystacks.some((h) => h.includes(piece))) return true;
    }
  }
  return false;
}

/** Half of the value can be in each of the two outputs. */
const readTogether = (stdout: string, stderr: string, value: Uint8Array): boolean =>
  containsValue(`${stdout}\n${stderr}`, value) || containsValue(`${stderr}\n${stdout}`, value);

const shortened = (printed: string, max: number) => printed.trim().replace(/\s+/g, " ").slice(0, max);

/**
 * What a tool printed, shortened for a message, or WITHHELD when any of it holds the value. It is
 * checked before it is shortened: a cut can leave part of the value that no longer matches it whole.
 */
export function said(printed: string, value: Uint8Array): string {
  return containsValue(printed, value) ? WITHHELD : shortened(printed, 120);
}

/** `value`: what the tool had or may have printed, if there is one. */
export function toolFailed(what: string, { code, stdout, stderr }: Ran, value?: Uint8Array): ArtifactError {
  const held = value && readTogether(stdout, stderr, value);
  const printed = held ? WITHHELD : shortened(stderr || stdout, 300) || "(no output)";
  return new ArtifactError(`${what} exited with ${code}: ${printed}`, "command_failed");
}

const MAX_OUTPUT = 64 * 1024;
const SHOWN_OUTPUT = 2000;

/** Both outputs, each cut short. One that holds the value is withheld; both are when it shows only in the two read together. */
export function shownOutputs(ran: Ran, value: Uint8Array): { stdout: string; stderr: string } {
  // Of what is longer, which is not shown, no more is searched.
  const [stdout, stderr] = [ran.stdout.slice(0, MAX_OUTPUT), ran.stderr.slice(0, MAX_OUTPUT)];
  const inOut = containsValue(stdout, value);
  const inErr = containsValue(stderr, value);
  const inBoth = !inOut && !inErr && readTogether(stdout, stderr, value);
  const shown = (printed: string, held: boolean) => {
    if (held || inBoth) return WITHHELD;
    if (Buffer.byteLength(printed) > MAX_OUTPUT) return `(not shown: more than ${MAX_OUTPUT / 1024} KiB of output)`;
    return printed.trim().slice(0, SHOWN_OUTPUT);
  };
  return { stdout: shown(ran.stdout, inOut), stderr: shown(ran.stderr, inErr) };
}
