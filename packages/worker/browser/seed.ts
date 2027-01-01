/** Who and what is on the site before a test begins. */
import { crc32, deflateSync } from "node:zlib";
import { base64url, utf8 } from "../src/core/encoding.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  createTestUser,
  publicLinkOf,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
  uploadBlob,
} from "../test/support/helpers.ts";
import { ORIGIN, SELF } from "../test/support/runtime.ts";

/** Somebody who is signed in. */
export type Person = Awaited<ReturnType<typeof sessionCookie>>;

export async function person(name: string, role: "root" | "viewer" = "viewer"): Promise<Person> {
  return sessionCookie({ userId: await createTestUser(role, name) });
}

/** The same person on another device. */
export const elsewhere = ({ userId }: Person): Promise<Person> => sessionCookie({ userId });

/** The computer whose agents publish. */
let laptop: Promise<TestDevice> | undefined;
export const agent = (): Promise<TestDevice> => (laptop ??= createDevice("laptop"));

/** Another computer asks to publish. Returns the address where the owner lets it, or does not. */
export async function asksToPublish(name: string): Promise<string> {
  const { publicKey } = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const public_key = base64url(new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)));
  const response = await SELF.fetch(`${ORIGIN}/api/v1/devices/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, public_key }),
  });
  return new URL(((await response.json()) as { approve_url: string }).approve_url).pathname;
}

type Files = Record<string, string | Uint8Array<ArrayBuffer>>;

/**
 * An agent publishes a page, or a new version of the page at `over`. Text that begins with "<" is HTML, any other is
 * Markdown. `files` are what the page has beside its text. Returns the page's address.
 */
export async function published(
  title: string,
  text: string,
  { over, files = {}, ...more }: { over?: string; files?: Files; [detail: string]: unknown } = {},
): Promise<string> {
  const entry = text.startsWith("<") ? "index.html" : "index.md";
  const all = { title, entry, text, ...more, ...(over && { id: over.slice("/a/".length) }) };
  const { status, body } = await publish(await agent(), { [entry]: text, ...files }, all);
  if (status >= 300) throw new Error(JSON.stringify(body));
  return `/a/${body.id}`;
}

/** Its owner makes a public link to a page. Returns the link's address. */
export async function shared(address: string, owner: Person): Promise<string> {
  await browserPost(`${address}/share`, owner.cookie, { csrf: owner.csrf });
  return publicLinkOf(address.slice("/a/".length), owner);
}

/** What the site has of a page's file by now. */
export async function stored(address: string, file = "index.md"): Promise<string> {
  const path = `/api/v1/artifacts/${address.slice("/a/".length)}/files/${file}`;
  return (await signedFetch(await agent(), "GET", path)).text();
}

/** An agent writes an issue in the project Harbor. Returns the issue's key, such as HAR-1. */
export async function issue(title: string, more: object = {}): Promise<string> {
  const all = { project: "Harbor", key: "HAR", title, ...more };
  const response = await signedJson(await agent(), "POST", "/api/v1/issues", all);
  const body = (await response.json()) as { issue: { key: string } };
  if (response.status !== 201) throw new Error(JSON.stringify(body));
  return body.issue.key;
}

/** A picture (PNG) that is all of one colour: red, green and blue, up to 255 of each. */
export function picture(width: number, height: number, colour: [number, number, number]): Uint8Array<ArrayBuffer> {
  const number = (value: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(value);
    return bytes;
  };
  const part = (name: string, bytes: Uint8Array) => {
    const all = Buffer.concat([utf8(name), bytes]);
    return [number(bytes.length), all, number(crc32(all))];
  };
  const row = Uint8Array.from([0, ...Array.from({ length: width }, () => colour).flat()]);
  const rows = Buffer.concat(Array.from({ length: height }, () => row));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      ...part("IHDR", Buffer.concat([number(width), number(height), Uint8Array.of(8, 2, 0, 0, 0)])),
      ...part("IDAT", deflateSync(rows)),
      ...part("IEND", new Uint8Array()),
    ]),
  );
}

/** An agent gives the issues of Harbor a picture. Returns the address that shows it in their texts. */
export async function kept(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const file = { project: "Harbor", sha256: await uploadBlob(await agent(), bytes), name: "shot.png" };
  const response = await signedJson(await agent(), "POST", "/api/v1/issues/files", file);
  const { path } = (await response.json()) as { path?: string };
  if (!path) throw new Error(`The picture was not taken: ${response.status}`);
  return path;
}

/** An agent changes an issue, for example its text: { body: "Sail on Friday." }. */
export async function changed(key: string, change: object): Promise<void> {
  const response = await signedJson(await agent(), "PATCH", `/api/v1/issues/${key}`, change);
  if (!response.ok) throw new Error(await response.text());
}

/** Whoever receives an issue has tried the first thing of it that is left: it is right, or `wrong` says what is not. */
export async function tried(key: string, receiver: Person, wrong?: string): Promise<void> {
  const read = await (await browserGet(`/issues/${key}`, receiver.cookie)).text();
  const [, id = ""] =
    new RegExp(`/issues/${key}/tries/(\\w+)"[^>]*>(?:<input[^>]*>)*<input[^>]* name="good"`).exec(read) ?? [];
  const says: Record<string, string> = wrong === undefined ? { good: "1" } : { body: wrong };
  const { status } = await browserPost(`/issues/${key}/tries/${id}`, receiver.cookie, { csrf: receiver.csrf, ...says });
  if (status !== 303) throw new Error(`Nothing of ${key} was tried: ${status}`);
}

/** The laptop takes up the issues of these projects by itself, once their owner has reviewed them. */
export async function takesUp(...projects: string[]): Promise<void> {
  await signedJson(await agent(), "POST", "/api/v1/issues/takes", { projects });
}

/** The owner has read an issue, as it is now. */
export async function reviewed(key: string, owner: Person): Promise<void> {
  const read = await (await browserGet(`/issues/${key}`, owner.cookie)).text();
  const [, version = ""] = /name="version" value="(\d+)"/.exec(read) ?? [];
  const { status } = await browserPost(`/issues/${key}/reviewed`, owner.cookie, { csrf: owner.csrf, version });
  if (status !== 303) throw new Error(`${key} was not reviewed: ${status}`);
}

/** Whoever receives an issue says on its review that what was made is good, as it is now. */
export async function received(key: string, project: string, receiver: Person): Promise<void> {
  const review = await (await browserGet(`/p/${project}/review?issue=${key}`, receiver.cookie)).text();
  const [, version = ""] = /name="version" value="(\d+)"/.exec(review) ?? [];
  const { status } = await browserPost(`/issues/${key}/accept`, receiver.cookie, { csrf: receiver.csrf, version });
  if (status !== 303) throw new Error(`${key} was not received: ${status}`);
}

/** The owner starts the sprint that is planned, as the plan shows it now. */
export async function started(project: string, owner: Person): Promise<void> {
  const address = `/p/${encodeURIComponent(project)}/plan`;
  const plan = await (await browserGet(address, owner.cookie)).text();
  const seen = [...plan.matchAll(/name="seen" value="([^"]+)"/g)].map(([, one]) => ["seen", one!]);
  const { status } = await SELF.fetch(`${ORIGIN}${address}/start`, {
    method: "POST",
    headers: { cookie: owner.cookie, origin: ORIGIN },
    body: new URLSearchParams([["csrf", owner.csrf], ...seen]),
    redirect: "manual",
  });
  if (status !== 303) throw new Error(`The sprint of ${project} was not started: ${status}`);
}

/** An agent asks the question of an issue in other words. */
export async function reworded(key: string, question: string): Promise<void> {
  const api = `/api/v1/issues/${key}`;
  const { questions } = (await (await signedFetch(await agent(), "GET", api)).json()) as {
    questions: { id: string }[];
  };
  await signedJson(await agent(), "PATCH", `${api}/comments/${questions[0]!.id}`, { body: question });
}
