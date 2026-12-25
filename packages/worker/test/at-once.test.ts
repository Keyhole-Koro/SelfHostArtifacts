/** What somebody else does at the very moment in which a request is about to write, or has just written. */
import { describe, expect, it } from "@artifact/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
  uploadBlob,
} from "./support/helpers.ts";
import { followedBy, overtakenBy } from "./support/overtaken.ts";
import { env } from "./support/runtime.ts";

type Send = typeof signedJson;

async function pages(project: string, ...titles: string[]) {
  const device = await createDevice();
  const ids: string[] = [];
  for (const title of titles) ids.push((await publish(device, { "index.html": title }, { project, title })).body.id);
  return { device, ids: ids as [string, string, string, string] };
}

const move = (device: TestDevice, id: string, to: object, by: Send = signedJson) =>
  by(device, "PATCH", `/api/v1/artifacts/${id}`, to);
const trash = (device: TestDevice, id: string) => signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);

async function answer(res: Response) {
  const { error } = (await res.json()) as { error?: { code: string } };
  return [res.status, error?.code];
}

const placeOf = (id: string) =>
  env.DB.prepare("select project, parent, deleted_at is not null as gone from artifacts where id = ?").bind(id).first();

describe("pages at the same moment", () => {
  it("do not go under each other, nor under one that has just gone below them", async () => {
    const { device, ids } = await pages("Loop", "A", "B", "C");
    const [a, b, c] = ids;
    await move(device, c, { parent: a });
    const first = overtakenBy(async () => expect((await move(device, b, { parent: c })).status).toBe(200));
    expect(await answer(await move(device, a, { parent: b }, first))).toEqual([409, "overtaken"]);
    expect(await placeOf(a)).toEqual({ project: "Loop", parent: null, gone: 0 });
    expect(await placeOf(b)).toEqual({ project: "Loop", parent: c, gone: 0 });
    // Once more, it is told why.
    expect(await answer(await move(device, a, { parent: b }))).toEqual([400, "bad_parent"]);
  });

  it("a page that has left the project is not put under one of its pages", async () => {
    const { device, ids } = await pages("Quay", "Left", "Stays");
    const [left, stays] = ids;
    const away = overtakenBy(() => move(device, left, { project: "Ferry" }));
    expect(await answer(await move(device, left, { parent: stays }, away))).toEqual([409, "overtaken"]);
    expect(await placeOf(left)).toEqual({ project: "Ferry", parent: null, gone: 0 });
  });

  it("a page is not put under one that has left the project", async () => {
    const { device, ids } = await pages("Pier", "Left", "Stays");
    const [left, stays] = ids;
    const away = overtakenBy(() => move(device, left, { project: "Ferry" }));
    expect(await answer(await move(device, stays, { parent: left }, away))).toEqual([409, "overtaken"]);
    expect(await placeOf(stays)).toEqual({ project: "Pier", parent: null, gone: 0 });
  });

  it("a page that has just gone to the trash is not changed there", async () => {
    const { device, ids } = await pages("Bin", "Moved", "Published", "Stays", "Read");
    const [moved, published, stays, read] = ids;
    const gone = (id: string) => overtakenBy(() => trash(device, id));
    expect(await answer(await move(device, moved, { parent: stays }, gone(moved)))).toEqual([404, "not_found"]);
    expect(await placeOf(moved)).toEqual({ project: "Bin", parent: null, gone: 1 });
    const files = { "index.html": `sha256:${await uploadBlob(device, "two")}` };
    const two = { title: "Two", entry: "index.html", files };
    expect(await answer(await gone(published)(device, "PUT", `/api/v1/artifacts/${published}`, { ...two }))).toEqual([
      404,
      "not_found",
    ]);
    expect(
      await env.DB.prepare("select version from versions where artifact_id = ?").bind(published).all(),
    ).toMatchObject({ results: [{ version: 1 }] });
    const text = { version: 1, text: "seahorse", links: [] };
    expect(await answer(await gone(read)(device, "PUT", `/api/v1/artifacts/${read}/text`, text))).toEqual([
      404,
      "not_found",
    ]);
  });

  it("a page is not made under one that has just gone to the trash: it would be open to all", async () => {
    const { device, ids } = await pages("Shut", "Closed");
    const owner = await sessionCookie("root");
    await browserPost(`/a/${ids[0]}/access`, owner.cookie, { csrf: owner.csrf, restriction: "view" });
    const files = { "index.html": `sha256:${await uploadBlob(device, "The code is 1234")}` };
    const page = { title: "Under", entry: "index.html", files, project: "Shut", parent: ids[0] };
    const make = (by: Send) => by(device, "POST", "/api/v1/artifacts", page);
    expect(await answer(await make(overtakenBy(() => trash(device, ids[0]))))).toEqual([400, "bad_parent"]);
    expect(await env.DB.prepare("select 1 from artifacts where title = 'Under'").first()).toBeNull();
  });

  it("what was read from the files of a version does not take the place of what the next one says", async () => {
    const { device, ids } = await pages("Index", "Old");
    const [id] = ids;
    const next = overtakenBy(() => publish(device, { "index.html": "two" }, { id, title: "New", text: "lighthouse" }));
    const text = { version: 1, text: "seahorse", links: [] };
    const late = await next(device, "PUT", `/api/v1/artifacts/${id}/text`, text);
    expect([late.status, await late.json()]).toMatchObject([
      409,
      { error: { code: "version_conflict" }, current_version: 2 },
    ]);
    const found = async (word: string) => {
      const res = await signedFetch(device, "GET", `/api/v1/search?q=${word}`);
      return ((await res.json()) as { results: { title: string }[] }).results.map(({ title }) => title);
    };
    expect([await found("lighthouse"), await found("seahorse")]).toEqual([["New"], []]);
  });

  it("whoever moves a page in the browser is told in their words", async () => {
    const { ids } = await pages("Words", "Top", "Under");
    const owner = await sessionCookie("root");
    const send = (id: string, parent: string) =>
      browserPost(`/a/${id}/parent`, owner.cookie, { csrf: owner.csrf, parent });
    expect((await send(ids[1], ids[0])).status).toBe(303);
    const back = await send(ids[0], ids[1]);
    expect([back.status, await back.text()]).toMatchObject([
      400,
      expect.stringContaining("That page cannot hold this one"),
    ]);
    expect((await browserGet(`/a/${ids[0]}`, owner.cookie)).status).toBe(200);
  });
});

describe("issues at the same moment", () => {
  const make = (device: TestDevice, project: string, key: string, by: Send = signedJson) =>
    by(device, "POST", "/api/v1/issues", { project, key, title: "Work" });
  const keyOf = async (res: Response) => ((await res.json()) as { issue: { key: string } }).issue.key;

  it("both get a number, when they are the first two of their project", async () => {
    const device = await createDevice();
    const first = overtakenBy(async () => expect(await keyOf(await make(device, "Slip", "SLI"))).toBe("SLI-1"));
    expect(await keyOf(await make(device, "Slip", "SLI", first))).toBe("SLI-2");
  });

  it("do not begin under a key that another project has just taken, and nothing is left of it", async () => {
    const device = await createDevice();
    const first = overtakenBy(() => make(device, "Dockyard", "DOC"));
    expect(await answer(await make(device, "Dock", "DOC", first))).toEqual([409, "key_taken"]);
    expect(await env.DB.prepare("select 1 from spaces where name = 'Dock'").first()).toBeNull();
    expect(await keyOf(await make(device, "Dock", "DOK"))).toBe("DOK-1");
  });

  it("are answered as they were written, when somebody deletes one just then", async () => {
    const [device, owner] = [await createDevice(), await sessionCookie("root")];
    const key = await keyOf(await make(device, "Sluice", "SLU"));
    const gone = () => browserPost(`/issues/${key}/delete`, owner.cookie, { csrf: owner.csrf });
    const changed = await followedBy(gone)(device, "PATCH", `/api/v1/issues/${key}`, { state: "done" });
    expect([changed.status, await changed.json()]).toMatchObject([200, { issue: { key, state: "done" } }]);
    expect((await signedFetch(device, "GET", `/api/v1/issues/${key}`)).status).toBe(404);
  });
});
