/** Who and what is on the site before a test begins. */
import { base64url } from "../src/core/encoding.ts";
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

/**
 * An agent publishes a page, or a new version of the page at `over`. Text that begins with "<" is HTML, any other is
 * Markdown. `files` are what the page has beside its text. Returns the page's address.
 */
export async function published(
  title: string,
  text: string,
  { over, files = {}, ...more }: { over?: string; files?: Record<string, string>; [detail: string]: unknown } = {},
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

/** An agent changes an issue, for example its text: { body: "Sail on Friday." }. */
export async function changed(key: string, change: object): Promise<void> {
  const response = await signedJson(await agent(), "PATCH", `/api/v1/issues/${key}`, change);
  if (!response.ok) throw new Error(await response.text());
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

/** An agent asks the question of an issue in other words. */
export async function reworded(key: string, question: string): Promise<void> {
  const api = `/api/v1/issues/${key}`;
  const { questions } = (await (await signedFetch(await agent(), "GET", api)).json()) as {
    questions: { id: string }[];
  };
  await signedJson(await agent(), "PATCH", `${api}/comments/${questions[0]!.id}`, { body: question });
}
