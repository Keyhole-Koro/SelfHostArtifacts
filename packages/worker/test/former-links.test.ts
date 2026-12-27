/** The site was at another address before. What was written then names that one, and stays as it was written. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { signedFetch, signedJson, uploadBlob } from "./support/helpers.ts";
import { agent, begin, hiddenIn, issue, json, owner, page, see, send } from "./support/project.ts";
import { env, ORIGIN, SELF } from "./support/runtime.ts";

const BEFORE = "https://pages.example.com";
let tides: string;

beforeAll(async () => {
  env.FORMER_HOSTS = "pages.example.com, older.example.com";
  await begin();
  tides = await page("Harbor", "Tide tables");
  await issue("Harbor", "Mend the pier", { key: "HAR" });
});

const linksOf = async (key: string) =>
  ((await (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json()) as any).links;
const change = (key: string, what: object) => json("PATCH", `/api/v1/issues/${key}`, what);
const rowsOf = async (key: string) =>
  (
    await env.DB.prepare(
      `select r.url from issue_refs r join issues i on i.id = r.issue_id join issue_trackers t on t.project = i.project
        where t.key || '-' || i.number = ? order by r.url`,
    )
      .bind(key)
      .all<{ url: string }>()
  ).results.map(({ url }) => url);

/** An issue that was linked with the page while the site was at its former address. */
async function linkedBefore(title: string, more: object = {}): Promise<string> {
  const key = await issue("Harbor", title, more);
  await change(key, { links: [{ url: `${ORIGIN}/a/${tides}` }] });
  await env.DB.prepare(
    `update issue_refs set url = ? where page_id = ? and issue_id =
      (select i.id from issues i join issue_trackers t on t.project = i.project where t.key || '-' || i.number = ?)`,
  )
    .bind(`${BEFORE}/a/${tides}`, tides, key)
    .run();
  await env.DB.prepare(`update issue_events set detail = replace(detail, ?, ?) where kind = 'ref'`)
    .bind(ORIGIN, BEFORE)
    .run();
  return key;
}

describe("a text with an address from before the move", () => {
  it("shows the title of the page, and leads to where that is now", async () => {
    const key = await issue("Harbor", "Read the tables", {
      body: `See ${BEFORE}/a/${tides} and ${BEFORE}/issues/HAR-1.`,
    });
    const { html } = await see(`/issues/${key}`);
    expect(html).toContain(`<a href="${ORIGIN}/a/${tides}" title="${ORIGIN}/a/${tides}">Tide tables</a>`);
    expect(html).toContain('<a class="issue-key" href="/issues/HAR-1" title="Mend the pier">HAR-1</a>');
    expect(await linksOf(key)).toEqual([{ url: `${ORIGIN}/a/${tides}`, title: "Tide tables", kind: "page" }]);
    expect((await see(`/a/${tides}?about=1`)).html).toContain(`href="/issues/${key}"`);
  });

  it("does so in the pane beside a list, in a question and in a comment on a page", async () => {
    const key = await issue("Harbor", "Which table", {
      body: `By ${BEFORE}/issues/HAR-1.`,
      decision: `Is ${BEFORE}/issues/HAR-1 done?`,
    });
    const now = `href="${ORIGIN}/issues/HAR-1"`;
    expect((await see(`/p/Harbor/issues?open=${key}`)).html).toContain(now);
    expect((await see("/")).html).toContain(now);
    await send(`/a/${tides}/comments`, { body: `As in ${BEFORE}/a/${tides}.` });
    expect((await see(`/a/${tides}?comments=1`)).html).toContain(`<a href="${ORIGIN}/a/${tides}"`);
  });

  it("counts for the page that it names when somebody changes a page in the browser", async () => {
    const publishes = async (file: string, text: string) => {
      const files = { [file]: `sha256:${await uploadBlob(agent, text)}` };
      return (await json("POST", "/api/v1/artifacts", { title: "Boat", entry: file, files, project: "Boats" })).id;
    };
    const about = async () => (await see(`/a/${tides}?about=1`)).html;
    const saves: [file: string, body: object][] = [
      ["index.md", { markdown: `[tables](${BEFORE}/a/${tides})` }],
      ["index.html", { files: { "index.html": `<a href="https://older.example.com/a/${tides}">tables</a>` } }],
    ];
    for (const [file, body] of saves) {
      const boat = await publishes(file, "nothing yet");
      expect(await about()).not.toContain(`href="/a/${boat}"`);
      const res = await fetchAs(`/a/${boat}/edit`, { base_version: 1, ...body });
      expect([file, res.status]).toEqual([file, 200]);
      expect(await about()).toContain(`href="/a/${boat}"`);
    }
  });
});

async function fetchAs(path: string, body: object): Promise<Response> {
  return SELF.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { cookie: owner.cookie, origin: ORIGIN, "x-csrf": owner.csrf, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("a page that an issue was linked with before the move", () => {
  it("is given out at its present address, and is there once when it is linked again", async () => {
    const key = await linkedBefore("Linked twice");
    const once = [{ url: `${ORIGIN}/a/${tides}`, title: "Tide tables", kind: "page" }];
    expect(await linksOf(key)).toEqual(once);
    await change(key, { links: [{ url: `${ORIGIN}/a/${tides}` }] });
    await change(key, { links: [{ url: `https://older.example.com/a/${tides}` }] });
    await change(key, { body: `By ${ORIGIN}/a/${tides} and ${BEFORE}/a/${tides}.` });
    expect(await linksOf(key)).toEqual(once);
    // What stands in the database is as it was: the site may go back.
    expect(await rowsOf(key)).toEqual([`${BEFORE}/a/${tides}`]);
  });

  it("is once there too when a new issue names it by both addresses", async () => {
    const key = await issue("Harbor", "Both", {
      body: `${ORIGIN}/a/${tides} and ${BEFORE}/a/${tides}`,
      links: [{ url: `${BEFORE}/a/${tides}` }, { url: `${ORIGIN}/a/${tides}` }],
    });
    expect(await linksOf(key)).toHaveLength(1);
    // Linked by hand: no longer to be named in the text is no reason to go.
    await change(key, { body: "nothing" });
    expect(await linksOf(key)).toHaveLength(1);
  });

  it("is taken off by either address", async () => {
    for (const address of [ORIGIN, BEFORE]) {
      const key = await linkedBefore("Taken off");
      const { notes = [] } = await change(key, { remove_links: [`${address}/a/${tides}`] });
      expect([address, notes, await linksOf(key)]).toEqual([address, [], []]);
    }
  });

  it("is named by its title in the history, and its removal can be undone", async () => {
    const key = await linkedBefore("Off and on");
    const { html } = await see(`/issues/${key}`);
    expect(html).toContain(`linked <a href="/a/${tides}">Tide tables</a>`);
    const cross = [...html.matchAll(/<form [^>]*>[\s\S]*?<\/form>/g)]
      .map(([form]) => form)
      .find((form) => form.includes("remove_link"))!;
    const { back } = hiddenIn(cross, `/issues/${key}`);
    const { to } = await send(`/issues/${key}`, { remove_link: `${ORIGIN}/a/${tides}`, back: back! });
    const after = (await see(to)).html;
    expect(after).toContain(`name="link" value="${ORIGIN}/a/${tides}"`);
    expect(after).toContain(`took off the link to <a href="/a/${tides}">Tide tables</a>`);
  });

  it("is once there when the issue comes from Linear again", async () => {
    const bring = () =>
      signedJson(agent, "POST", "/api/v1/issues/import", {
        project: "Pier",
        from: "linear",
        key: "PIE",
        issues: [
          {
            id: "one",
            number: 1,
            title: "From there",
            body: `${BEFORE}/a/${tides}`,
            state: "todo",
            priority: 0,
            author: "Sam",
            labels: [],
            comments: [],
            refs: [BEFORE, ORIGIN].map((site) => ({ url: `${site}/a/${tides}`, kind: "link" })),
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      });
    for (const _ of [1, 2]) expect((await bring()).status).toBe(200);
    expect(await linksOf("PIE-1")).toHaveLength(1);
  });
});

describe("the frame of a page", () => {
  it("knows the former addresses, and none when there are none", async () => {
    const frame = (await see(`/a/${tides}`)).html;
    const at = /src="(\/c\/[^/]+\/)/.exec(frame.replaceAll("data-src", "src"))?.[1];
    const script = async () => (await (await signedOut(`${at}!artifact/nav.js`)).text()).split("\n")[2];
    expect(await script()).toContain('FORMER = ["pages.example.com","older.example.com"]');
    env.FORMER_HOSTS = "";
    expect(await script()).toContain("FORMER = []");
  });
});

async function signedOut(path: string): Promise<Response> {
  return SELF.fetch(ORIGIN + path);
}
