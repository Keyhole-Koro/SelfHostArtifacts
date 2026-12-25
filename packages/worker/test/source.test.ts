import { describe, expect, it } from "@artifact/testing";
import { changedIn, previewOf, type SourceFile } from "../src/render/source/files.ts";
import {
  browserGet,
  contentSrc,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

type Who = { cookie: string; csrf: string; userId: string };

const save = (id: string, who: Who, body: unknown) =>
  SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
    method: "POST",
    headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
    body: JSON.stringify(body),
  });

const HTML =
  '<!doctype html><html><head><title>Status</title><link rel="stylesheet" href="style.css"></head><body><h1>Status</h1>\n<p>All good</p>\n<p>Footer</p>\n</body></html>';

async function page() {
  const device = await createDevice();
  const other = await publish(device, { "index.html": "<p>x</p>" }, { title: "Other" });
  const made = await publish(
    device,
    { "index.html": HTML, "style.css": "h1 { color: red; }", "logo.png": "PNG" },
    { title: "Status" },
  );
  const read = async (path: string) =>
    (await signedFetch(device, "GET", `/api/v1/artifacts/${made.body.id}/files/${path}`)).text();
  return { device, id: made.body.id as string, other: other.body.id as string, read };
}

describe("changing an HTML page's source in the browser", () => {
  it("opens the source editor with the page's text files, read without the viewer's script", async () => {
    const { id } = await page();
    const owner = await sessionCookie("root");
    const edit = await (await browserGet(`/a/${id}/edit`, owner.cookie)).text();
    expect(edit).toContain("!artifact/source.html");
    expect(edit).toContain('<option value="style.css">style.css</option>');
    expect(edit).not.toContain("logo.png");
    const root = (await contentSrc(id, owner.cookie)).replace(/index\.html$/, "");
    const source = await (await SELF.fetch(`${ORIGIN}${root}!artifact/source.html`)).text();
    expect(source).toContain('data-files="[&#34;index.html&#34;,&#34;style.css&#34;]"');
    expect(source).toMatch(/codemirror\/5\.65\.21\/codemirror\.min\.js" integrity="sha512-/);
    const raw = await SELF.fetch(`${ORIGIN}${root}!artifact/raw/index.html`);
    expect(raw.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await raw.text()).toBe(HTML);
    expect((await SELF.fetch(`${ORIGIN}${root}!artifact/raw/logo.png`)).status).toBe(404);
    expect(await (await browserGet(`/a/${id}?about=1`, owner.cookie)).text()).toContain("Edit the HTML");
  });

  it("saves the changed files as a new version, with the text and links read again", async () => {
    const { id, other, read } = await page();
    const owner = await sessionCookie("root");
    const changed = HTML.replace("All good", `Degraded, see <a href="/a/${other}">the other page</a>`);
    const res = await save(id, owner, {
      base_version: 1,
      title: "Status now",
      files: { "index.html": changed },
      merge: true,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ version: 2, merged: false });
    expect(await read("index.html")).toBe(changed);
    expect(await read("style.css")).toBe("h1 { color: red; }");
    expect(await read("logo.png")).toBe("PNG");
    const found = await signedFetch(await createDevice(), "GET", "/api/v1/search?q=Degraded,+see+the+other+page");
    expect(((await found.json()) as { results: { id: string }[] }).results.map((one) => one.id)).toEqual([id]);
    const links = (await (await signedFetch(await createDevice(), "GET", `/api/v1/artifacts/${other}`)).json()) as {
      linked_from: { id: string }[];
    };
    expect(links.linked_from.map((l) => l.id)).toContain(id);
    // Only its text files can be changed, and only by those who may change the page.
    expect((await save(id, owner, { base_version: 2, title: "x", files: { "logo.png": "GIF" } })).status).toBe(400);
    const reader = await sessionCookie("viewer");
    expect(
      (await save(id, reader, { base_version: 2, title: "x", files: { "index.html": "<p>mine</p>" } })).status,
    ).toBe(403);
  });

  it("merges changes saved meanwhile, and marks the lines both changed", async () => {
    const { id, read } = await page();
    const owner = await sessionCookie("root");
    // One saves the style, the other (from v1) the page: both kept.
    await save(id, owner, {
      base_version: 1,
      title: "Status",
      files: { "style.css": "h1 { color: blue; }" },
      merge: true,
    });
    const clean = await save(id, owner, {
      base_version: 1,
      title: "Status",
      files: { "index.html": HTML.replace("Footer", "Footer, v2") },
      merge: true,
    });
    expect(await clean.json()).toMatchObject({ version: 3, merged: true });
    expect(await read("style.css")).toBe("h1 { color: blue; }");
    expect(await read("index.html")).toContain("Footer, v2");
    // Both change the same line of the page.
    await save(id, owner, {
      base_version: 3,
      title: "Status",
      files: { "index.html": (await read("index.html")).replace("All good", "Theirs") },
      merge: true,
    });
    const clash = await save(id, owner, {
      base_version: 3,
      title: "Status",
      files: { "index.html": HTML.replace("Footer", "Footer, v2").replace("All good", "Mine") },
      merge: true,
    });
    expect(clash.status).toBe(409);
    const body = (await clash.json()) as { merged_files: Record<string, string>; conflicts: number };
    expect(body.conflicts).toBe(1);
    expect(body.merged_files["index.html"]).toContain(
      "<<<<<<< your text\n<p>Mine</p>\n=======\n<p>Theirs</p>\n>>>>>>> v4 by Owner",
    );
    // Saving the marks as they are is refused.
    expect((await save(id, owner, { base_version: 4, files: body.merged_files, merge: true })).status).toBe(400);
  });

  it("merges each file from the version that its text is from, which has to be one that the page had", async () => {
    const { device, id, read } = await page();
    const owner = await sessionCookie("root");
    const html = (words: string) => HTML.replace("All good", words);
    const theirs = { "index.html": html("Theirs"), "style.css": "h1 { color: green; }", "logo.png": "PNG" };
    await publish(device, theirs, { id, title: "Status", base_version: 1 });
    // The page is settled with version 2 already, and the styles are still those of version 1 with a change.
    const mine = { "index.html": html("Both"), "style.css": "h1 { color: blue; }" };
    const clash = await save(id, owner, { base_version: 1, file_bases: { "index.html": 2 }, files: mine, merge: true });
    expect(clash.status).toBe(409);
    const { merged_files } = (await clash.json()) as { merged_files: Record<string, string> };
    expect(merged_files["index.html"]).toBe(mine["index.html"]);
    expect(merged_files["style.css"]).toContain(
      "<<<<<<< your text\nh1 { color: blue; }\n=======\nh1 { color: green; }\n>>>>>>> v2",
    );
    expect(await read("style.css")).toBe(theirs["style.css"]);

    const wrong = await save(id, owner, { base_version: 1, file_bases: { "style.css": 99 }, files: mine, merge: true });
    expect(wrong.status).toBe(409);
    expect(await wrong.json()).not.toHaveProperty("merged_files");
  });
});

describe("the files of a page while its source is changed", () => {
  const file = (path: string, read: string, text = read): SourceFile => ({ path, read, text });

  it("are saved when their text is another, or was put together with somebody else's", () => {
    const files = [
      file("same.html", "a"),
      file("boat.css", "a", "b"),
      { ...file("tide.js", "a"), merged: true },
      { ...file("unread.txt", "", "b"), failed: true },
    ];
    expect(changedIn(files)).toEqual({ "boat.css": "b", "tide.js": "a" });
  });

  it("are in the preview as they are now, styles and scripts in the place of the links to them", () => {
    const html = [
      '<head lang="en">',
      '<link rel="stylesheet" href="./boat.css">',
      "<link rel=stylesheet href=same.css>",
      "<script defer src='tide.js'></script>",
      "<script src=../tide.js></script>",
    ];
    const files = [
      file("sea side/index.html", "", html.join("\n")),
      file("sea side/boat.css", "", "a { color: red }"),
      file("sea side/same.css", "b { color: red }"),
      file("sea side/tide.js", "", '"</script>$&"'),
      file("tide.js", "", "another()"),
    ];
    expect(previewOf("sea side/index.html", files, "https://artifacts.example/c/tok/").split("\n")).toEqual([
      '<head lang="en"><base href="https://artifacts.example/c/tok/sea%20side/">',
      "<style>a { color: red }</style>",
      html[2],
      '<script defer >"<\\/script>$&"</script>',
      html[4],
    ]);
  });

  it("are found from the preview, which still begins with the page's doctype", () => {
    const preview = (html: string) => previewOf("index.html", [file("index.html", "", html)], "/c/tok/");
    const base = '<base href="/c/tok/">';
    expect(preview("<!DOCTYPE html>\n<h1>Boat</h1>")).toBe(`<!DOCTYPE html>${base}\n<h1>Boat</h1>`);
    expect(preview("<!doctype html><head><title>Boat</title>")).toBe(`<!doctype html><head>${base}<title>Boat</title>`);
    expect(preview("<header>Boat</header>")).toBe(`${base}<header>Boat</header>`);
  });
});
