/** Changing the files of a page in HTML in the browser: what stands there to write in, and what becomes of a save. */
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { ORIGIN, publish, sessionCookie, signedFetch, uploadBlob } from "./support/helpers.ts";
import { agent, begin, did, guest, hiddenIn, json, owner, partOf, see, send, wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const JA = { "accept-language": "ja", accept: "text/html" };
const HTML =
  '<!doctype html><html><head><title>Status</title><link rel="stylesheet" href="style.css"></head><body><h1>Status</h1>\n<p>All good</p>\n<p>Footer</p>\n</body></html>';
const FILES = {
  "index.html": HTML,
  "data/ports.json": "[]\n",
  "style.css": "h1 { color: red; }",
  "logo.png": "PNG",
  "a.txt": "a",
};
/** A text that is no UTF-8, as an old editor has written it. */
const OLD = new Uint8Array([0x70, 0x7b, 0x7d, 0x2f, 0x2a, 0x93, 0xfa, 0x2a, 0x2f]);

type Files = Parameters<typeof publish>[1];
type Who = typeof owner;

beforeAll(begin);

const page = async (files: Files = FILES, more: object = {}): Promise<string> =>
  (await publish(agent, files, { project: "Harbor", title: "Status", ...more })).body.id;
const read = async (id: string, path: string): Promise<string> =>
  (await signedFetch(agent, "GET", `/api/v1/artifacts/${id}/files/${path}`)).text();
const fileAt = (id: string, query: string, who: Who = owner) =>
  SELF.fetch(`${ORIGIN}/a/${id}/files?${query}`, { headers: { cookie: who.cookie } });
/** Saves as our script does. */
const save = (id: string, body: object, who: Who = owner) =>
  SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
    method: "POST",
    headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
    body: JSON.stringify(body),
  });

/** The files that one can choose from, with the one that is open in brackets. */
const choices = (html: string): string[] =>
  [...html.matchAll(/<a class="row" href="\?file=[^"]*" data-file="([^"]*)"([^>]*)>/g)].map(([, path, about]) =>
    about!.includes("aria-current") ? `[${path}]` : path!,
  );
const field = (html: string): string =>
  /<textarea[^>]* name="source"[^>]*>\n([\s\S]*?)<\/textarea>/
    .exec(html)![1]!
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");

describe("where somebody changes a page in HTML", () => {
  it("has its texts to choose from, folder by folder, and begins with what the page begins with", async () => {
    const id = await page();
    const { html } = await see(`/a/${id}/edit`);
    expect(choices(html)).toEqual(["[index.html]", "a.txt", "style.css", "data/ports.json"]);
    expect(field(html)).toBe(HTML);
    expect(html).toContain('<h1 id="here"><input name="title" form="edit" value="Status"');
    const other = await see(`/a/${id}/edit?file=data/ports.json`, owner, JA);
    expect(choices(other.html)[3]).toBe("[data/ports.json]");
    expect(field(other.html)).toBe("[]\n");
    expect(other.html).toContain('aria-label="data/ports.jsonの中身"');
    // One that is not among them is as if none had been asked for.
    expect(field((await see(`/a/${id}/edit?file=logo.png`)).html)).toBe(HTML);
    expect((await see(`/a/${id}?about=1`)).html).toContain(`href="/a/${id}/edit"`);
    // Of a single file there is nothing to choose.
    expect((await see(`/a/${await page({ "index.html": HTML })}/edit`)).html).not.toContain('data-card="files"');
  });

  it("gets the text of another file as the page had it in that version", async () => {
    const id = await page();
    await publish(agent, { ...FILES, "style.css": "h1 { color: blue; }" }, { id, title: "Status" });
    const css = async (query: string) => (await fileAt(id, `path=style.css${query}`)).json();
    expect(await css("&v=1")).toEqual({ text: FILES["style.css"] });
    expect(await css("&v=2")).toEqual({ text: "h1 { color: blue; }" });
    expect(await css("")).toEqual({ text: "h1 { color: blue; }" });
    expect((await fileAt(id, "path=logo.png&v=1")).status).toBe(410);
    expect((await fileAt(id, "path=style.css&v=1", guest)).status).toBe(403);
  });

  it("begins with nothing that a save would destroy, as it is no text that one can read", async () => {
    const id = await page({ "index.html": HTML, "old.css": OLD });
    const old = await fileAt(id, "path=old.css&v=1");
    expect([old.status, old.headers.get("x-refused")]).toEqual([410, "text_gone"]);
    const refused = await see(`/a/${id}/edit?file=old.css`, owner, JA);
    expect(refused.status).toBe(410);
    expect(wordsOf(partOf(refused.html, "<body"))).toContain("読み込めませんでした");
    // Whoever has it nevertheless loses nothing of what the others have done to it since.
    await publish(agent, { "index.html": HTML, "old.css": OLD, "new.css": "" }, { id, title: "Status" });
    const late = await save(id, { base_version: 1, files: { "old.css": "p {}" }, merge: true });
    expect(late.status).toBe(409);
  });

  it("has no file with which another page of its set begins: that one may be closed", async () => {
    const files: Record<string, string> = {};
    for (const [path, text] of Object.entries({ "index.html": HTML, "prices.html": "<h1>Seven coins</h1>" }))
      files[path] = `sha256:${await uploadBlob(agent, text)}`;
    const pages = [
      { key: "map", title: "Map", entry: "index.html" },
      { key: "prices", title: "Prices", entry: "prices.html", parent: "map" },
    ];
    const made = await json("POST", "/api/v1/sets", { key: "source", project: "Harbor", files, pages });
    const [map, prices] = made.pages.map((one: { id: string }) => one.id) as [string, string];
    const editor = await sessionCookie("viewer");
    await env.DB.prepare("insert into space_members (space, user_id, role) values ('Harbor', ?, 'editor')")
      .bind(editor.userId)
      .run();
    await send(`/a/${prices}/access`, { restriction: "view" });
    const { html } = await see(`/a/${map}/edit`, editor);
    expect([choices(html), html.includes("prices.html")]).toEqual([[], false]);
    expect((await fileAt(map, "path=prices.html", editor)).status).toBe(410);
    const written = { "prices.html": "<h1>Nothing</h1>" };
    expect((await save(map, { base_version: 1, files: written }, editor)).status).toBe(400);
    expect(choices((await see(`/a/${prices}/edit`)).html)).toEqual([]);
  });
});

describe("a save of the files that somebody has changed", () => {
  it("is a new version, with the text and links read again", async () => {
    const [id, other] = [await page(), await page({ "index.html": "<p>x</p>" }, { title: "Other" })];
    const changed = HTML.replace("All good", `Degraded, see <a href="/a/${other}">the other page</a>`);
    const saved = await save(id, {
      base_version: 1,
      title: "Status now",
      files: { "index.html": changed },
      merge: true,
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ version: 2, merged: false, to: `/a/${id}?${did("saved")}` });
    expect(await read(id, "index.html")).toBe(changed);
    expect(await read(id, "style.css")).toBe("h1 { color: red; }");
    expect(await read(id, "logo.png")).toBe("PNG");
    const found = await signedFetch(agent, "GET", "/api/v1/search?q=Degraded,+see+the+other+page");
    expect(((await found.json()) as { results: { id: string }[] }).results.map((one) => one.id)).toEqual([id]);
    const links = (await (await signedFetch(agent, "GET", `/api/v1/artifacts/${other}`)).json()) as {
      linked_from: { id: string }[];
    };
    expect(links.linked_from.map((one) => one.id)).toContain(id);
    // Only its text files can be changed, and only by those who may change the page.
    expect((await save(id, { base_version: 2, files: { "logo.png": "GIF" } })).status).toBe(400);
    expect((await save(id, { base_version: 2, files: { "new.css": "p {}" } })).status).toBe(400);
    expect((await save(id, { base_version: 2, files: { "index.html": "<p>mine</p>" } }, guest)).status).toBe(403);
  });

  it("has what was saved meanwhile in it, and tells both sides where both have changed the same", async () => {
    const id = await page();
    // One saves the style, the other (from the first version) the page: both are kept, and told to whoever goes on.
    await save(id, { base_version: 1, files: { "style.css": "h1 { color: blue; }" }, merge: true });
    const both = await save(id, {
      base_version: 1,
      files: { "index.html": HTML.replace("Footer", "Footer, v2") },
      merge: true,
    });
    const merged = { "index.html": HTML.replace("Footer", "Footer, v2") };
    expect(await both.json()).toMatchObject({ version: 3, merged: true, files: merged });
    expect(await read(id, "style.css")).toBe("h1 { color: blue; }");
    expect(await read(id, "index.html")).toContain("Footer, v2");
    // Both change the same line of the page.
    const theirs = merged["index.html"].replace("All good", "Theirs");
    await save(id, { base_version: 3, files: { "index.html": theirs }, merge: true });
    const mine = {
      "index.html": merged["index.html"].replace("All good", "Mine"),
      "style.css": "h1 { color: green; }",
    };
    const clash = await save(id, { base_version: 3, files: mine, merge: true });
    expect(clash.status).toBe(409);
    const body = (await clash.json()) as {
      merged_files: Record<string, string>;
      conflicts: number;
      parts: Record<string, unknown[]>;
    };
    expect(body.conflicts).toBe(1);
    expect(body.merged_files["index.html"]).toContain(
      "<<<<<<< your text\n<p>Mine</p>\n=======\n<p>Theirs</p>\n>>>>>>> v4 by Owner",
    );
    expect(Object.keys(body.parts)).toEqual(["index.html"]);
    expect(body.parts["index.html"]![1]).toEqual({ mine: ["<p>Mine</p>"], theirs: ["<p>Theirs</p>"] });
    // Saving the marks as they are is refused.
    expect((await save(id, { base_version: 4, files: body.merged_files, merge: true })).status).toBe(400);
  });

  it("puts each file together from the version that its text is from, which has to be one that the page had", async () => {
    const id = await page();
    const html = (words: string) => HTML.replace("All good", words);
    const theirs = { ...FILES, "index.html": html("Theirs"), "style.css": "h1 { color: green; }" };
    await publish(agent, theirs, { id, title: "Status", base_version: 1 });
    // The page is settled with version 2 already, and the styles are still those of version 1 with a change.
    const mine = { "index.html": html("Both"), "style.css": "h1 { color: blue; }" };
    const clash = await save(id, { base_version: 1, file_bases: { "index.html": 2 }, files: mine, merge: true });
    expect(clash.status).toBe(409);
    const { merged_files } = (await clash.json()) as { merged_files: Record<string, string> };
    expect(merged_files["index.html"]).toBe(mine["index.html"]);
    expect(merged_files["style.css"]).toContain(
      "<<<<<<< your text\nh1 { color: blue; }\n=======\nh1 { color: green; }\n>>>>>>> v2",
    );
    expect(await read(id, "style.css")).toBe(theirs["style.css"]);

    const wrong = await save(id, { base_version: 1, file_bases: { "style.css": 99 }, files: mine, merge: true });
    expect(wrong.status).toBe(409);
    expect(await wrong.json()).not.toHaveProperty("merged_files");
  });
});

describe("a file saved without a script", () => {
  /** Sends the form as it is drawn, with what somebody has written in it. */
  const sent = (id: string, html: string, source: string) =>
    send(`/a/${id}/edit`, { ...hiddenIn(html, `/a/${id}/edit`), title: "Status", source });

  it("is that file alone, with its lines ending as they did", async () => {
    const id = await page({ ...FILES, "style.css": "h1 {\r\n}\r\n" });
    const { html } = await see(`/a/${id}/edit?file=style.css`);
    // The browser sends each line with this end, whatever the text had.
    const saved = await sent(id, html, "h2 {\r\n}\r\n");
    expect([saved.status, saved.to]).toEqual([303, `/a/${id}?${did("saved")}`]);
    expect([await read(id, "style.css"), await read(id, "index.html")]).toEqual(["h2 {\r\n}\r\n", HTML]);
    const first = await see(`/a/${id}/edit`);
    await sent(id, first.html, "<p>\r\none\r\n");
    expect(await read(id, "index.html")).toBe("<p>\none\n");
  });

  it("comes back with marks around what both have changed", async () => {
    const id = await page();
    const { html } = await see(`/a/${id}/edit?file=style.css`);
    await publish(agent, { ...FILES, "style.css": "h1 { color: blue; }" }, { id, title: "Status" });
    const clash = await sent(id, html, "h1 { color: green; }");
    expect(clash.status).toBe(200);
    expect(choices(clash.text)).toContain("[style.css]");
    expect(field(clash.text)).toMatch(
      /^<<<<<<< your text\nh1 \{ color: green; \}\n=======\nh1 \{ color: blue; \}\n>>>>>>> v2 by laptop$/,
    );
    expect(wordsOf(partOf(clash.text, 'class="strip"'))).toContain("have changed the same place");
    expect((await sent(id, clash.text, "h1 { color: teal; }")).status).toBe(303);
    expect(await read(id, "style.css")).toBe("h1 { color: teal; }");
  });
});
