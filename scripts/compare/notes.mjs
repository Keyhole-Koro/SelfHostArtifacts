// What a session has seen, written so that two versions of the code can be compared line by line.

import { createHash, createHmac } from "node:crypto";

/** What is drawn by chance: ids, tokens, what is signed with a secret, and codes. Also hashes, which may be of a token. */
const DRAWN = new RegExp(
  [
    /(?<="proof": ")(?<proof>[\w-]{86})(?=")/, // a signature of this kind has a number drawn by chance in it
    /(?<![\w-])(?<signed>eyJ[\w-]+)\.[\w-]{43}(?![\w-])/,
    /(?:(?<![\w-])|(?<=nonce-))(?<token>[\w-]{43})(?![\w-])/,
    /(?<![0-9A-Za-z])(?<hash>[0-9a-f]{64})(?![0-9A-Za-z])/,
    /(?<![0-9A-Za-z_])(?<id>[0-9a-hjkmnp-tv-z]{16}(?:[0-9a-hjkmnp-tv-z]{4})?)(?![0-9A-Za-z_])/,
    /(?<![\w-])(?<code>[A-HJKMNP-TV-Z2-9]{4}-[A-HJKMNP-TV-Z2-9]{4})(?![\w-])/,
  ]
    .map((kind) => kind.source)
    .join("|"),
  "g",
);

/** What the sites sign with. Their owners keep these, so a signature must stay as it is from version to version. */
export const SECRETS = {
  SESSION_SECRET: "the secret of the sessions",
  CONTENT_TOKEN_SECRET: "the secret of the content",
};

export class Notes {
  /** The answers in their order: the group they are shown in (a route, a command, a tool), who asked what, and the text. */
  answers = [];
  /** The routes, commands and tools that a version has, and those that have given an answer which is no error. */
  there = new Set();
  reached = new Set();
  /** Texts that are others in each run, such as the folders of a computer, and what is written for them. */
  #others = [];
  /** What stands for something that has appeared before. */
  #names = new Map();
  #count = 0;
  /** How many names of each kind the answer at hand has given. */
  #drawn = {};

  /** From now on `name` is written for `text`, which is another one in each run. A folder comes after the one it is in. */
  callIt(name, text) {
    this.#others.unshift([text, name]);
  }

  /** Writes down what came back. `about` says who asked what. */
  add(group, about, text) {
    const number = ++this.#count;
    this.#drawn = {};
    // Most pages have the same style sheet, so it is written down once.
    const short = text.replace(/(?<=<style>)[^<]{200,}(?=<)/g, (sheet) => {
      const name = this.#names.get(sheet);
      this.#names.set(sheet, name ?? `{the style sheet of answer ${number}}`);
      return name ?? sheet;
    });
    this.answers.push({ number, group, about: this.named(about, number), text: this.named(short, number) });
  }

  /** Writes down what is there after a session, and not the answer to anybody. It shows no id that nobody was told. */
  addState(group, about, text) {
    this.answers.push({ group, about, text: this.named(text) });
  }

  /**
   * The text with a name for all that was drawn by chance: {id 12.1} is the first id that appeared in answer 12.
   * So a version that draws one number more than the other has other ids, but the same names. Without a number only
   * what has appeared before gets its name.
   */
  named(text, number) {
    for (const [other, name] of this.#others) text = text.replaceAll(other, name);
    text = text.replace(/(?<=~\/tmp\/[\w-]+-)\w{6}(?!\w)/g, "…"); // the end of a temporary folder's name falls by chance
    return text.replace(DRAWN, (found, ...rest) => {
      const { signed, hash, ...drawn } = rest.at(-1);
      if (this.#names.has(found)) return this.#names.get(found);
      if (signed) {
        const name = this.#next("signed", number);
        this.#names.set(found, `{${name}}`);
        const [secret] = Object.entries(SECRETS).find(
          ([, secret]) => found === `${signed}.${createHmac("sha256", secret).update(signed).digest("base64url")}`,
        ) ?? ["what is not a secret here"];
        return `{${name} with ${secret}: ${this.named(Buffer.from(signed, "base64url").toString(), number)}}`;
      }
      if (hash) return found;
      const [kind] = Object.entries(drawn).find(([, value]) => value);
      if (number === undefined) return `{${kind}}`;
      const name = this.#next(kind, number);
      this.#names.set(found, `{${name}}`);
      // Of some the site keeps only the hash.
      this.#names.set(sha256(found), `{hash of ${name}}`);
      return `{${name}}`;
    });
  }

  #next(kind, number = 0) {
    this.#drawn[kind] = (this.#drawn[kind] ?? 0) + 1;
    return `${kind} ${number}.${this.#drawn[kind]}`;
  }
}

/** A body with a line for each tag or value, and nothing left out. */
export function lines(type, body) {
  if (body.length === 0) return "";
  if (!/^(text\/|application\/json|image\/svg)/.test(type)) return `(${body.length} bytes, sha256 ${sha256(body)})`;
  const text = body.toString();
  if (type.startsWith("application/json")) return json(text);
  if (type.startsWith("text/html"))
    return text.replace(/>(\s*)</g, (_, space) => `>${space && JSON.stringify(space)}\n<`);
  return text;
}

/** JSON over several lines, unless it was not written the way JSON.stringify does. */
export function json(text) {
  try {
    const value = JSON.parse(text);
    if (JSON.stringify(value) === text) return JSON.stringify(value, null, 2);
  } catch {
    // It is shown as it is.
  }
  return text;
}

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
