/** Kinds of diagram that the owner has added: which count, and who gets their scripts. browser/ has how they draw. */
import { type DesignResponse, DIAGRAM_LABEL } from "@codesk/shared";
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { MAX_KIND_BYTES, writtenIn } from "../src/pages/diagram-kinds.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  publicLinkOf,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

type Who = Awaited<ReturnType<typeof sessionCookie>>;
let device: TestDevice;
let owner: Who;
let editor: Who;
beforeAll(async () => {
  device = await createDevice();
  owner = await sessionCookie("root");
  editor = await sessionCookie("viewer");
});

const draws = (what: string) => `export default () => ({ sketch: "${what}" });`;

/** An agent publishes a page with these files beside it. Returns its id. */
async function page(files: Record<string, string>, more: Record<string, unknown> = {}): Promise<string> {
  const all = { entry: "index.md", title: "A kind", labels: [DIAGRAM_LABEL], ...more };
  const { status, body } = await publish(device, { "index.md": "# A kind", ...files }, all);
  if (status >= 300) throw new Error(JSON.stringify(body));
  return body.id as string;
}
const trash = (id: string) => signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);

/** The scripts that a screen gets for these names. */
async function scripts(names: string, who = editor): Promise<Record<string, string>> {
  const answer = await browserGet(`/diagrams?kinds=${names}`, who.cookie);
  expect(answer.status).toBe(200);
  return (await answer.json()) as Record<string, string>;
}
async function listed(): Promise<NonNullable<DesignResponse["diagrams"]>> {
  const answer = (await (await signedFetch(device, "GET", "/api/v1/design")).json()) as DesignResponse;
  return answer.diagrams!;
}

describe("a kind of diagram", () => {
  it("is a script beside a page with the label, for whoever is signed in", async () => {
    const files = { "tides.js": draws("tides"), "moon.js": draws("moon"), "lib/deep.js": draws("deep") };
    const id = await page(files, { title: "Tides", description: "The sea by the hour" });
    await page({ "plain.js": draws("plain") }, { labels: [] });
    expect(await scripts("moon,tides,deep,plain,ts,constructor")).toEqual({
      tides: draws("tides"),
      moon: draws("moon"),
    });
    expect(await scripts("")).toEqual({});
    const about = { url: `${ORIGIN}/a/${id}`, title: "Tides", description: "The sea by the hour" };
    const { kinds, left_out } = await listed();
    expect(left_out).toEqual([]);
    expect(kinds.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "moon", ...about },
      { name: "tides", ...about },
    ]);
    const nobody = await SELF.fetch(`${ORIGIN}/diagrams?kinds=tides`, { redirect: "manual" });
    expect(nobody.status).toBe(302);
    await trash(id);
    expect(await scripts("moon,tides")).toEqual({});
  });

  it("keeps its name while its page is there, and takes none of those that every site has", async () => {
    const first = await page({ "buoys.js": draws("first") });
    const second = await page({ "buoys.js": draws("second"), "sketch.js": draws("mine") });
    expect(await scripts("buoys,sketch")).toEqual({ buoys: draws("first") });
    expect((await listed()).left_out).toEqual([{ url: `${ORIGIN}/a/${second}`, why: "script" }]);
    await trash(first);
    expect(await scripts("buoys")).toEqual({ buoys: draws("second") });
    await trash(second);
  });

  it("is none when its page is not in Markdown, has no script of the kind, or too long a one", async () => {
    const html = await publish(
      device,
      { "index.html": "<p>x</p>", "ropes.js": draws("ropes") },
      {
        title: "HTML",
        labels: [DIAGRAM_LABEL],
      },
    );
    const empty = await page({ "Ropes.js": draws("ropes"), "r.js": draws("r") });
    const long = await page({ "ropes.js": "/".repeat(MAX_KIND_BYTES + 1) });
    expect(await scripts("ropes,r")).toEqual({});
    const at = (id: string) => `${ORIGIN}/a/${id}`;
    expect((await listed()).left_out).toEqual([
      { url: at(html.body.id), why: "format" },
      { url: at(empty), why: "script" },
      { url: at(long), why: "script" },
    ]);
    const settings = await (await browserGet("/settings/design", owner.cookie)).text();
    expect(settings).toContain("The page of a kind has to be in Markdown.");
    expect(settings).toContain("It has no script that draws, such as berths.js, or the name is taken already.");
    for (const id of [html.body.id, empty, long]) await trash(id);
  });

  it("is the owner's alone: an editor of the project neither adds nor changes one", async () => {
    await publish(device, { "index.html": "<p>x</p>" }, { project: "Mine", title: "First" });
    await browserPost("/projects/Mine/members", owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      role: "editor",
    });
    const save = (who: Who, id: string, markdown: string, base_version: number) =>
      SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
        method: "POST",
        headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
        body: JSON.stringify({ base_version, title: "Ropes", markdown, merge: true }),
      });
    const notes = await page({ "ropes.js": draws("ropes") }, { project: "Mine", labels: [] });
    const refused = await browserPost(`/a/${notes}/labels`, editor.cookie, {
      csrf: editor.csrf,
      labels: DIAGRAM_LABEL,
    });
    expect([refused.status, await refused.text()]).toEqual([
      403,
      "Diagrams are drawn by pages labeled diagram-kind, so only the owner adds that label.",
    ]);

    // One that they saved last draws once the owner has saved it.
    expect((await save(editor, notes, "# Ropes", 1)).status).toBe(200);
    await signedJson(device, "POST", `/api/v1/artifacts/${notes}/labels`, { add: [DIAGRAM_LABEL] });
    expect(await scripts("ropes")).toEqual({});
    expect((await listed()).left_out).toEqual([{ url: `${ORIGIN}/a/${notes}`, why: "author" }]);
    const about = async () => (await browserGet(`/a/${notes}?about=1`, owner.cookie)).text();
    expect(await about()).toContain("Viewer saved it last. Look at it, and save it yourself if it is to be used.");
    expect((await save(owner, notes, "# Ropes", 2)).status).toBe(200);
    expect(await scripts("ropes")).toEqual({ ropes: draws("ropes") });
    expect(await about()).toContain("Shows code in ropes as a picture, in every text");

    const change = await save(editor, notes, "# Mine", 3);
    expect([change.status, await change.json()]).toEqual([
      403,
      { error: "Diagrams are drawn by this page, so only the owner can change it." },
    ]);
    await trash(notes);
  });

  it("goes to whoever has a public link only if the page is written in it", async () => {
    const kinds = await page({ "tides.js": draws("tides"), "moon.js": draws("moon") });
    const text = "# Sea\n\n```tides\nnoon\n```\n";
    const id = await page({ "index.md": text }, { labels: [], title: "Sea" });
    await browserPost(`/a/${id}/share`, owner.cookie, { csrf: owner.csrf });
    const frameOf = async (address: string, cookie = "") => {
      const screen = await (await SELF.fetch(ORIGIN + address, { headers: { cookie } })).text();
      return /\/c\/[^/"]+\/!artifact\//.exec(screen)![0];
    };
    const inPage = async (frame: string) =>
      (await SELF.fetch(`${ORIGIN}${frame}diagrams.json?kinds=tides,moon`)).json();
    expect(await inPage(await frameOf(await publicLinkOf(id, owner)))).toEqual({ tides: draws("tides") });
    expect(await inPage(await frameOf(`/a/${id}`, editor.cookie))).toEqual({
      tides: draws("tides"),
      moon: draws("moon"),
    });
    await trash(kinds);
  });

  it("is found in a text wherever a block of code can begin", () => {
    const text = "- a\n  ````Tides\n  x\n  ````\n> ~~~ moon\n> ~~~\n\nThe word ropes, and `buoys`.";
    expect(writtenIn(text, ["tides", "moon", "ropes", "buoys"])).toEqual(["tides", "moon"]);
  });
});
