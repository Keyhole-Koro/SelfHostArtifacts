import { describe, expect, it } from "@artifact/testing";
import {
  browserGet,
  browserPost,
  contentSrc,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

const PAGE = { "index.html": "<p>hi</p>" };

async function search(q: string): Promise<{ id: string; title: string; snippet: string }[]> {
  const res = await signedFetch(await createDevice(), "GET", `/api/v1/search?q=${encodeURIComponent(q)}`);
  return ((await res.json()) as { results: { id: string; title: string; snippet: string }[] }).results;
}

describe("search", () => {
  it("finds a page by any part of its text, Japanese included, and marks the match", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, {
      title: "IPC notes",
      text: "要求の列は 1 本だけ\nThe ring holds thirty-two slots",
    });
    expect((await search("thirty-two")).map((h) => h.id)).toContain(page.body.id);
    const ja = await search("要求の列");
    expect(ja.map((h) => h.id)).toContain(page.body.id);
    expect(ja.find((h) => h.id === page.body.id)!.snippet).toContain("[[要求の列]]");
    // Under three characters the trigram index cannot help; a scan still finds it.
    expect((await search("要求")).map((h) => h.id)).toContain(page.body.id);
    expect((await search("thirty-two 要求の列")).map((h) => h.id)).toContain(page.body.id);
    expect((await search("thirty-two nowhere-else")).map((h) => h.id)).not.toContain(page.body.id);
  });

  it("finds a long word beside a short one, whatever their bytes, letters' case or signs", async () => {
    const device = await createDevice();
    const long = "東京都交通局大江戸線環状部運行管理要領改訂版";
    const page = await publish(device, PAGE, {
      title: `${long}の案`,
      description: "Up to 100%_done \\o/",
      text: "v2 of the Harbour plan",
    });
    const found = async (q: string) => (await search(q)).map((h) => h.id);
    expect(await found(`${long} v2`)).toContain(page.body.id);
    expect(await found(`${"harbour ".repeat(6)} V2`)).toContain(page.body.id);
    expect(await found("100%_DONE \\o/ v2")).toContain(page.body.id);
    for (const other of [`${long}版 v2`, "100%xdone v2", "1%0 v2", "v3 harbour"])
      expect(await found(other)).not.toContain(page.body.id);
  });

  it("follows the current version, keeps the text when an older CLI sends none, and drops pages in the trash", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { title: "Changing", text: "first wording" });
    await publish(device, PAGE, { id: page.body.id, title: "Changing", text: "second wording" });
    expect((await search("first wording")).map((h) => h.id)).not.toContain(page.body.id);
    expect((await search("second wording")).map((h) => h.id)).toContain(page.body.id);
    await publish(device, PAGE, { id: page.body.id, title: "Renamed page" });
    expect((await search("second wording")).map((h) => h.id)).toContain(page.body.id);
    expect((await search("Renamed page")).map((h) => h.id)).toContain(page.body.id);
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${page.body.id}`);
    expect((await search("second wording")).map((h) => h.id)).not.toContain(page.body.id);
  });

  it("answers a limit that is no whole number", async () => {
    const device = await createDevice();
    for (const word of ["one", "two", "three"]) await publish(device, PAGE, { title: `Tide table ${word}` });
    const search = await signedFetch(device, "GET", "/api/v1/search?q=Tide+table&limit=2.5");
    expect(((await search.json()) as { results: unknown[] }).results.length).toBe(2);
    const activity = await signedFetch(device, "GET", "/api/v1/activity?limit=2.5");
    expect(((await activity.json()) as { activity: unknown[] }).activity.length).toBe(2);
  });

  it("shows a viewer only the pages they may see, with the matches marked and the rest escaped", async () => {
    const device = await createDevice();
    const open = await publish(device, PAGE, { title: "Open page", text: "<b>sesame</b> for everyone" });
    const shut = await publish(device, PAGE, { title: "Shut page", project: "SearchShut", text: "sesame for members" });
    const owner = await sessionCookie("root");
    await browserPost("/projects/SearchShut", owner.cookie, { csrf: owner.csrf, access: "members" });
    const viewer = await sessionCookie("viewer");
    const html = await (await browserGet("/search?q=sesame", viewer.cookie)).text();
    expect(html).toContain(`/a/${open.body.id}`);
    expect(html).not.toContain(`/a/${shut.body.id}`);
    expect(html).toContain("&#60;b&#62;<mark>sesame</mark>");
    expect(await (await browserGet("/search?q=sesame", owner.cookie)).text()).toContain(`/a/${shut.body.id}`);
  });
});

describe("the search in the browser", () => {
  it("finds issues too, but not when it is for pages with a label, however that is written", async () => {
    const device = await createDevice();
    const issue = { project: "Jetty", key: "JET", title: "What label:plan stands for" };
    await signedJson(device, "POST", "/api/v1/issues", issue);
    const { cookie } = await sessionCookie("viewer");
    const found = async (q: string) =>
      (await (await browserGet(`/search?q=${encodeURIComponent(q)}`, cookie)).text()).includes("/issues/JET-1");
    expect(await found("stands")).toBe(true);
    expect(await found("label:plan stands")).toBe(false);
    // As the keyboard of a phone begins a line.
    expect(await found("Label:plan stands")).toBe(false);
  });
});

describe("text sent after publishing", () => {
  it("sets the current version's text and links without a new version, and refuses an old version", async () => {
    const device = await createDevice();
    const target = await publish(device, PAGE, { title: "Linked later" });
    const page = await publish(device, PAGE, { title: "Old page" });
    const put = await signedJson(device, "PUT", `/api/v1/artifacts/${page.body.id}/text`, {
      version: 1,
      text: "recovered wording",
      links: [target.body.id],
    });
    expect(put.status).toBe(200);
    expect((await search("recovered wording")).map((h) => h.id)).toContain(page.body.id);
    const detail = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${page.body.id}`)).json()) as {
      version: number;
      links_to: { id: string }[];
    };
    expect(detail.version).toBe(1);
    expect(detail.links_to.map((l) => l.id)).toEqual([target.body.id]);
    await publish(device, PAGE, { id: page.body.id, title: "Old page" });
    expect(
      (await signedJson(device, "PUT", `/api/v1/artifacts/${page.body.id}/text`, { version: 1, text: "x", links: [] }))
        .status,
    ).toBe(409);
  });
});

describe("links between pages", () => {
  it("records what a page links to, and shows each page what links to it", async () => {
    const device = await createDevice();
    const target = await publish(device, PAGE, { title: "Target" });
    const source = await publish(device, PAGE, { title: "Source", links: [target.body.id] });
    const detail = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${target.body.id}`)).json()) as {
      linked_from: { id: string; title: string }[];
    };
    expect(detail.linked_from).toEqual([expect.objectContaining({ id: source.body.id, title: "Source" })]);
    const { cookie } = await sessionCookie("viewer");
    const html = await (await browserGet(`/a/${target.body.id}`, cookie)).text();
    expect(html).toContain("Linked from");
    expect(html).toContain(`href="/a/${source.body.id}"`);
    // A new version that no longer links there takes the link away.
    await publish(device, PAGE, { id: source.body.id, title: "Source", links: [] });
    const after = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${target.body.id}`)).json()) as {
      linked_from: unknown[];
    };
    expect(after.linked_from).toEqual([]);
  });

  it("names no page that is in the trash, as the feed does not, until it is back", async () => {
    const device = await createDevice();
    const read = async (path: string) => (await signedFetch(device, "GET", `/api/v1/${path}`)).json();
    const target = (await publish(device, PAGE, { title: "Tide table" })).body.id;
    const other = (await publish(device, PAGE, { title: "Ferry times", links: [target] })).body.id;
    await publish(device, PAGE, { id: target, title: "Tide table", links: [other] });
    const named = async () => {
      const { linked_from, links_to } = (await read(`artifacts/${target}`)) as Record<string, { id: string }[]>;
      const { activity } = (await read("activity")) as { activity: { page: { id: string } }[] };
      return [linked_from!, links_to!, activity.map(({ page }) => page)].map((pages) =>
        pages.some(({ id }) => id === other),
      );
    };
    expect(await named()).toEqual([true, true, true]);
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${other}`);
    expect(await named()).toEqual([false, false, false]);
    const { cookie, csrf } = await sessionCookie("root");
    await browserPost(`/settings/trash/${other}/restore`, cookie, { csrf });
    expect(await named()).toEqual([true, true, true]);
  });

  it("appends the link script to HTML opened in the viewer, and not to public links or other files", async () => {
    const device = await createDevice();
    const page = await publish(device, { "index.html": "<p>hi</p>", "data.json": "{}" }, { title: "Nav" });
    const { cookie } = await sessionCookie("root");
    const src = await contentSrc(page.body.id, cookie);
    const res = await SELF.fetch(`${ORIGIN}${src}`);
    const body = await res.text();
    expect(body.startsWith("<p>hi</p>")).toBe(true);
    expect(body).toContain(`<script src="${src.replace(/index\.html$/, "")}!artifact/nav.js"></script>`);
    expect(Number(res.headers.get("content-length"))).toBe(new TextEncoder().encode(body).length);
    const nav = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "")}!artifact/nav.js`);
    expect(nav.status).toBe(200);
    const script = await nav.text();
    expect(script).toContain("artifact:navigate");
    // The pattern must reach the browser with its backslashes (a template string drops single ones).
    expect(script).toContain("/^\\/a\\/[0-9a-z]{16}(\\/v\\/[0-9]+)?\\/?$/");
    expect(script).toContain(".replace(/\\s+/g");
    expect(await (await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "data.json")}`)).text()).toBe("{}");
  });
});

describe("comparing versions", () => {
  it("hands out each version's text to those who may see the page", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { title: "Versions", project: "CompareShut", text: "one\ntwo" });
    await publish(device, PAGE, { id: page.body.id, title: "Versions", text: "one\nthree" });
    const owner = await sessionCookie("root");
    expect(await (await browserGet(`/a/${page.body.id}/text?v=1`, owner.cookie)).json()).toEqual({
      version: 1,
      text: "one\ntwo",
    });
    // Of versions that are not asked for, or not there, it compares the latest and the one before.
    for (const [asked, compared] of [
      ["", "from = 1, to = 2"],
      ["?from=7&to=9", "from = 1, to = 2"],
      ["?from=2&to=1", "from = 2, to = 1"],
    ])
      expect(await (await browserGet(`/a/${page.body.id}/diff${asked}`, owner.cookie)).text()).toContain(compared);
    await browserPost("/projects/CompareShut", owner.cookie, { csrf: owner.csrf, access: "members" });
    const stranger = await sessionCookie("viewer");
    expect((await browserGet(`/a/${page.body.id}/text?v=1`, stranger.cookie)).status).toBe(404);
    expect((await browserGet(`/a/${page.body.id}/diff`, stranger.cookie)).status).toBe(404);
  });
});
