/** The screen on which somebody writes in a page: what stands there without a script, and what the site answers to that. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { ORIGIN, publish, sessionCookie, signedFetch } from "./support/helpers.ts";
import { agent, begin, did, guest, hiddenIn, owner, page, partOf, see, send, wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const JA = { "accept-language": "ja" };
type Who = typeof owner;
let editor: Who;

beforeAll(async () => {
  await begin();
  editor = await sessionCookie("viewer");
  await page("Harbor", "Letters");
  await env.DB.prepare("insert into space_members (space, user_id, role) values ('Harbor', ?, 'editor')")
    .bind(editor.userId)
    .run();
});

const text = async (title: string, body: string, more: object = {}): Promise<string> =>
  (await publish(agent, { "index.md": body }, { entry: "index.md", project: "Harbor", title, ...more })).body.id;
const read = async (id: string, path = "index.md"): Promise<string> =>
  (await signedFetch(agent, "GET", `/api/v1/artifacts/${id}/files/${path}`)).text();
const filesOf = async (id: string): Promise<string[]> => {
  const row = await env.DB.prepare(
    "select files from versions where artifact_id = ? order by version desc limit 1",
  ).bind(id);
  return Object.keys(JSON.parse((await row.first<{ files: string }>())!.files)).sort();
};

/** What the browser shows in the field: it takes off the first line break. */
const field = (html: string): string => {
  const [, inner = ""] = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html) ?? [];
  const plain = inner
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
  return plain.replace(/^\n/, "");
};
const strip = (html: string): string => wordsOf(partOf(html, 'class="strip"'));
/** Sends the form as it is drawn, with what somebody has written in it. */
async function save(id: string, html: string, written: { markdown: string; title?: string }, who = owner) {
  const title = /<input name="title"[^>]* value="([^"]*)"/.exec(html)![1]!;
  return send(`/a/${id}/edit`, { ...hiddenIn(html, `/a/${id}/edit`), title, ...written }, who);
}
/** Asks as our script does. */
const ask = (path: string, body?: BodyInit, who = owner) =>
  SELF.fetch(ORIGIN + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf },
    ...(body !== undefined && { body }),
  });

describe("where somebody writes in a page", () => {
  it("has the title in the way there, the text as it is, and nothing around it that comes or goes", async () => {
    const top = await text("Plans", "# Plans\n");
    const body = '\n# Voyage\n\n- a < b & "c"\n</textarea><b>no end</b>\n';
    const id = await text("Voyage", body, { parent: top });
    const { status, html } = await see(`/a/${id}/edit`);
    expect(status).toBe(200);
    expect(html).toContain("<title>Editing Voyage – Harbor – ");
    expect(wordsOf(partOf(html, 'class="trail"').split("</nav>")[0]!)).toBe("Pages Plans");
    expect(html).toContain('<h1 id="here"><input name="title" form="edit" value="Voyage"');
    expect(field(html)).toBe(body);
    expect(html).toContain('class="proj writing has-left folded-left"');
    expect(html).not.toContain('class="dock"');
    expect(html).not.toContain("data-pulse");
    expect(wordsOf(partOf(html, '<div class="acts').split("</header>")[0]!)).toBe("Cancel Save");
  });

  it("speaks the writer's language, and knows what the pages are called that the text shows", async () => {
    const tides = await text("Tides", "# Tides\n", { labels: ["sea"] });
    const secret = await text("Secret", "# Secret\n");
    await send(`/a/${secret}/access`, { restriction: "view" });
    const id = await text("Shows", `{{include /a/${tides}}}\n\n{{include ${secret}}}\n`);
    const { html } = await see(`/a/${id}/edit`, editor, JA);
    expect(html).toContain('role="toolbar" aria-label="道具"');
    expect(html).toContain('aria-label="太字"');
    expect(html).toContain("{{label sea}}");
    const titles = /data-titles="([^"]*)"/.exec(html)![1]!.replaceAll("&quot;", '"');
    // No more of a page than who may see it is told.
    expect(JSON.parse(titles)).toEqual({ [tides]: "Tides" });
  });

  it("does not open what is no text that one can read, as a save would destroy it", async () => {
    const old = new Uint8Array([0x23, 0x20, 0x93, 0xfa, 0x96, 0x7b]);
    const { id } = (await publish(agent, { "index.md": old }, { entry: "index.md", project: "Harbor", title: "Old" }))
      .body;
    const refused = await see(`/a/${id}/edit`, owner, { ...JA, accept: "text/html" });
    expect(refused.status).toBe(410);
    expect(wordsOf(partOf(refused.html, "<body"))).toContain("読み込めませんでした");
  });

  it("is not there for whoever may not change the page", async () => {
    const id = await text("Theirs", "# Theirs\n");
    const refused = await see(`/a/${id}/edit`, guest, { ...JA, accept: "text/html" });
    expect(refused.status).toBe(403);
    expect(wordsOf(partOf(refused.html, "<body"))).toContain("開けません");
    expect((await ask(`/a/${id}/links?q=`, undefined, guest)).status).toBe(403);
    expect((await ask(`/a/${id}/files`, "x", guest)).status).toBe(403);
  });
});

describe("a page saved without a script", () => {
  it("is saved as it stands in the field, and says so", async () => {
    const id = await text("Plain", "# Plain\n");
    const { html } = await see(`/a/${id}/edit`);
    const saved = await save(id, html, { markdown: "# Plain\r\n\r\nMore\r\n" });
    expect([saved.status, saved.to]).toEqual([303, `/a/${id}?${did("saved")}`]);
    expect(await read(id)).toBe("# Plain\n\nMore\n");
    expect(wordsOf(partOf((await see(saved.to)).html, 'class="toast"'))).toBe("Saved");
    // Nothing new is no version, and nothing that one is told.
    const again = await save(id, (await see(`/a/${id}/edit`)).html, { markdown: "# Plain\r\n\r\nMore\r\n" });
    expect(again.to).toBe(`/a/${id}`);
  });

  it("goes on with the line ends that its text has", async () => {
    const id = await text("Windows", "# Windows\r\n\r\nOne\r\n");
    const { html } = await see(`/a/${id}/edit`);
    expect(html).toContain(" data-wide-ends");
    await save(id, html, { markdown: "# Windows\r\n\r\nTwo\r\n" });
    expect(await read(id)).toBe("# Windows\r\n\r\nTwo\r\n");
    // One that has both is as it is sent: with the ends of all others.
    const mixed = await text("Mixed", "one\r\ntwo\n");
    expect((await see(`/a/${mixed}/edit`)).html).not.toContain(" data-wide-ends");
  });

  it("has the changes of others in it, and shows both where they have changed the same", async () => {
    const id = await text("Both", "one\n\ntwo\n\nthree\n");
    const { html } = await see(`/a/${id}/edit`);
    await publish(agent, { "index.md": "ONE\n\ntwo\n\nthree\n" }, { id, entry: "index.md", title: "Both" });
    const joined = await save(id, html, { markdown: "one\n\ntwo\n\nTHREE\n" });
    expect(joined.to).toBe(`/a/${id}?${did("joined")}`);
    expect(await read(id)).toBe("ONE\n\ntwo\n\nTHREE\n");
    expect(wordsOf(partOf((await see(joined.to)).html, 'class="toast"'))).toContain("with what others have changed");

    const clash = await save(id, html, { markdown: "mine\n\ntwo\n\nthree\n", title: "Mine too" });
    expect(clash.status).toBe(200);
    expect(field(clash.text)).toMatch(/^<<<<<<< your text\nmine\n=======\nONE\n>>>>>>> v3 by .*\n\ntwo\n/);
    expect(strip(clash.text)).toContain("have changed the same place");
    // It goes on from the version of the others, with the title that was written.
    expect(clash.text).toContain('value="Mine too"');
    const settled = await save(id, clash.text, { markdown: "mine\n\ntwo\n\nTHREE\n" });
    expect(settled.to).toBe(`/a/${id}?${did("saved")}`);
    expect(await read(id)).toBe("mine\n\ntwo\n\nTHREE\n");
    // With the marks still in it, it is not saved.
    const { html: once } = await see(`/a/${id}/edit`, owner, JA);
    const marks = { markdown: "<<<<<<< your text\na\n=======\nb\n>>>>>>> v3 by Sam\n" };
    expect((await save(id, once, marks)).text).toContain("<<<<<<<");
    expect(await read(id)).toBe("mine\n\ntwo\n\nTHREE\n");
  });
});

describe("what the editor asks the site for", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  const saveWith = async (id: string, more: object) => {
    const answer = await SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
      method: "POST",
      headers: { cookie: owner.cookie, origin: ORIGIN, "x-csrf": owner.csrf, "content-type": "application/json" },
      body: JSON.stringify({ merge: true, ...more }),
    });
    type Saved = { version: number; merged?: boolean; markdown?: string; to?: string; error?: string };
    return { status: answer.status, ...((await answer.json()) as Saved) };
  };

  it("keeps a picture for the page, which has it as long as its text shows it", async () => {
    const id = await text("Pictures", "# Pictures\n");
    const kept = await ask(`/a/${id}/files`, PNG);
    expect(kept.status).toBe(201);
    const { sha256 } = (await kept.json()) as { sha256: string };
    const path = `pictures/boat-${sha256.slice(0, 6)}.png`;
    const added = { [path]: sha256, "pictures/other-123456.png": sha256 };
    const first = await saveWith(id, { base_version: 1, markdown: `# Pictures\n\n![Boat](${path})\n`, added });
    expect(first).toMatchObject({ status: 200, version: 2 });
    expect(await filesOf(id)).toEqual(["index.md", path]);
    expect(await saveWith(id, { base_version: 2, markdown: "# Pictures\n" })).toMatchObject({ version: 3 });
    expect(await filesOf(id)).toEqual(["index.md"]);
    // It takes no other place among the files, and no file that never came.
    const wrong = { base_version: 3, markdown: "![x](index.md)\n", added: { "index.md": sha256 } };
    expect((await saveWith(id, wrong)).status).toBe(400);
    const lost = { [path]: "0".repeat(64) };
    const missing = await saveWith(id, { base_version: 3, markdown: `![Boat](${path})\n`, added: lost });
    expect(missing.status).toBe(400);
  });

  it("takes a title alone, and leaves in the page what is there by now", async () => {
    const id = await text("Tilte", "# Harbour\n");
    expect(await saveWith(id, { base_version: 1, title: "Title" })).toMatchObject({ version: 2, merged: false });
    await publish(agent, { "index.md": "# Lighthouse\n" }, { id, entry: "index.md", title: "Title" });
    // Whoever has opened it before that has not seen the other text, and is told that it is there.
    const { version, merged, markdown, to } = await saveWith(id, { base_version: 2, title: "A title" });
    expect({ version, merged, markdown, to }).toEqual({ version: 4, merged: true, to: `/a/${id}?${did("joined")}` });
    expect(await read(id)).toBe("# Lighthouse\n");
    const found = await signedFetch(agent, "GET", "/api/v1/search?q=lighthouse");
    expect(((await found.json()) as { results: object[] }).results).toMatchObject([{ id, title: "A title" }]);
    // Nothing at all is no version.
    expect(await saveWith(id, { base_version: 4 })).toMatchObject({ version: 4, to: `/a/${id}` });

    const drawn = await publish(agent, { "index.html": "<p>Mole</p>" }, { project: "Harbor", title: "Tilte" });
    const { id: html } = drawn.body;
    expect(await saveWith(html, { base_version: 1, title: "Drawn" })).toMatchObject({ version: 2, merged: false });
    expect(await read(html, "index.html")).toBe("<p>Mole</p>");
  });

  it("takes no file that could do something in the page", async () => {
    const id = await text("No scripts", "# No scripts\n");
    const svg = await ask(`/a/${id}/files`, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(svg.status).toBe(400);
    expect(((await svg.json()) as { error: string }).error).toContain("PNG");
  });

  it("offers the pages that some words mean, those of the same project first", async () => {
    const offered = async (query: string, who = owner) =>
      (
        (await (await ask(`/a/${id}/links?${query}`, undefined, who)).json()) as { pages: { title: string }[] }
      ).pages.map((one) => one.title);
    const id = await text("Links", "# Links\n");
    await page("Elsewhere", "Rope from elsewhere");
    await page("Harbor", "Rope and sail");
    await text("Rope in Markdown", "# Rope\n");
    expect(await offered("q=rope")).toEqual(["Rope in Markdown", "Rope and sail", "Rope from elsewhere"]);
    expect(await offered("q=sail+ROPE")).toEqual(["Rope and sail"]);
    // What can be shown in the page itself: a text of the same project.
    expect(await offered("q=rope&show=1")).toEqual(["Rope in Markdown"]);
    // Before one has written anything, those that changed last. The page itself is none of them.
    const latest = await offered("q=");
    expect(latest).toHaveLength(8);
    expect(latest[0]).toBe("Rope in Markdown");
    expect(latest).not.toContain("Links");
    // Nobody hears of a page that they do not see.
    await env.DB.prepare("update spaces set access = 'members' where name = 'Elsewhere'").run();
    expect(await offered("q=rope", editor)).toEqual(["Rope in Markdown", "Rope and sail"]);
  });
});
