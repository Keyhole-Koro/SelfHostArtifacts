import { describe, expect, it } from "@rolltop/testing";
import { hybridSearch } from "../src/pages/search.ts";
import {
  chunksOf,
  type Embedder,
  forgetGonePages,
  indexPage,
  indexPending,
  nearestPassages,
  type VectorStore,
} from "../src/pages/semantic.ts";
import {
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

// Agents see every page.
const agent = { type: "device", id: "d1", name: "claude" } as const;

// Stand-ins: words that mean the same thing point the same way, so meaning differs from wording.
const CONCEPTS = [
  ["passkey", "パスキー", "ログインの鍵", "sign-in key"],
  ["ring", "リング", "queue", "待ち行列"],
  ["deploy", "デプロイ", "本番に出す", "release"],
  ["banana", "バナナ"],
];
function embed(text: string): number[] {
  const v = CONCEPTS.map((words) =>
    words.reduce((n, w) => n + text.toLowerCase().split(w.toLowerCase()).length - 1, 0),
  );
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
function fakeAI(fail = false): Embedder & { calls: number } {
  return {
    calls: 0,
    async run(_model, input) {
      this.calls++;
      if (fail) throw new Error("4006: you have used up your daily free allocation");
      return { shape: [input.text.length, CONCEPTS.length], data: input.text.map(embed) };
    },
  };
}
function fakeIndex(): VectorStore & { vectors: Map<string, number[]> } {
  const vectors = new Map<string, number[]>();
  return {
    vectors,
    async upsert(vs) {
      for (const v of vs) vectors.set(v.id, v.values);
    },
    async deleteByIds(ids) {
      for (const id of ids) vectors.delete(id);
    },
    async query(q, { topK }) {
      const dot = (a: number[]) => a.reduce((n, x, k) => n + x * q[k]!, 0);
      return {
        matches: [...vectors]
          .map(([id, v]) => ({ id, score: dot(v) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, topK),
      };
    },
  };
}

describe("search by meaning", () => {
  it("cuts a page into passages: lines packed together, a long line cut where a sentence ends, sixteen at most", () => {
    expect(chunksOf("Title\nshort one\nshort two")).toEqual(["Title\nshort one\nshort two"]);
    const long = "これは長い文です。".repeat(150);
    const parts = chunksOf(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 800 && p.endsWith("。"))).toBe(true);
    expect(chunksOf(Array.from({ length: 100 }, (_, k) => `line ${k} `.repeat(60)).join("\n")).length).toBe(16);
  });

  it("indexes a page once per version and forgets passages a shorter version no longer has", async () => {
    const device = await createDevice();
    const AI = fakeAI(),
      VECTORS = fakeIndex();
    const sem = { DB: env.DB, AI, VECTORS };
    const long = {
      title: "Long page",
      text: Array.from({ length: 3 }, (_, k) => `paragraph ${k} `.repeat(70)).join("\n"),
    };
    const page = await publish(device, { "index.html": "<p>x</p>" }, long);
    expect(await indexPage(sem, page.body.id)).toBe(true);
    const first = [...VECTORS.vectors.keys()].filter((k) => k.startsWith(page.body.id));
    expect(first.length).toBeGreaterThan(1);
    expect(await indexPage(sem, page.body.id)).toBe(false);
    await publish(device, { "index.html": "<p>y</p>" }, { id: page.body.id, title: "Long page", text: "short now" });
    expect(await indexPage(sem, page.body.id)).toBe(true);
    expect([...VECTORS.vectors.keys()].filter((k) => k.startsWith(page.body.id))).toEqual([`${page.body.id}:0`]);
    // The same when the text of a version is read again.
    await publish(device, { "index.html": "<p>x</p>" }, { id: page.body.id, ...long });
    await indexPage(sem, page.body.id);
    const again = { version: 3, text: "short after all", links: [] };
    await signedJson(device, "PUT", `/api/v1/artifacts/${page.body.id}/text`, again);
    expect(await indexPage(sem, page.body.id)).toBe(true);
    expect([...VECTORS.vectors.keys()].filter((k) => k.startsWith(page.body.id))).toEqual([`${page.body.id}:0`]);
    await env.DB.prepare("delete from artifacts where id = ?").bind(page.body.id).run();
    await forgetGonePages(sem);
    expect([...VECTORS.vectors.keys()].filter((k) => k.startsWith(page.body.id))).toEqual([]);
  });

  it("finds a page that says the same thing in other words, merged with the pages that have the words", async () => {
    const device = await createDevice();
    const AI = fakeAI(),
      VECTORS = fakeIndex();
    const sem = { DB: env.DB, AI, VECTORS };
    const worded = await publish(
      device,
      { "index.html": "<p>x</p>" },
      { title: "Passkey setup", text: "Register a passkey on each laptop" },
    );
    const reworded = await publish(
      device,
      { "index.html": "<p>x</p>" },
      { title: "Adding a device", text: "ログインの鍵をもう 1 つ足す手順" },
    );
    const unrelated = await publish(device, { "index.html": "<p>x</p>" }, { title: "Fruit", text: "バナナは黄色い" });
    for (const p of [worded, reworded, unrelated]) await indexPage(sem, p.body.id);
    const hits = await hybridSearch(sem, agent, "passkey", { limit: 20 });
    const byId = new Map(hits.map((h) => [h.id, h]));
    expect(byId.get(worded.body.id)?.match).toBe("both");
    expect(byId.get(reworded.body.id)?.match).toBe("meaning");
    expect(byId.get(reworded.body.id)?.snippet).toContain("ログインの鍵");
    expect(byId.has(unrelated.body.id)).toBe(false);
    expect(hits[0]!.id).toBe(worded.body.id);
    // A page in the trash is not found by meaning either.
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${reworded.body.id}`);
    expect((await hybridSearch(sem, agent, "passkey", { limit: 20 })).map((h) => h.id)).not.toContain(reworded.body.id);
  });

  it("finds a page beside others of which many passages are closer", async () => {
    const device = await createDevice();
    const sem = { DB: env.DB, AI: fakeAI(), VECTORS: fakeIndex() };
    const add = async (title: string, text: string) => {
      const page = await publish(device, { "index.html": "<p>x</p>" }, { title, text });
      await indexPage(sem, page.body.id);
      return page.body.id;
    };
    const chapters = Array.from({ length: 16 }, () => "A passkey, once more. ".repeat(30)).join("\n");
    for (const n of [1, 2, 3, 4]) await add(`Volume ${n}`, chapters);
    expect(sem.VECTORS.vectors.size).toBeGreaterThan(60);
    const short = await add("Spare", "ログインの鍵、または待ち行列");
    expect((await nearestPassages(sem, "passkey")).map(({ id }) => id)).toContain(short);
  });

  it("reads a page again after each way to change it", async () => {
    const read: string[] = [];
    const reading = fakeAI();
    const run = reading.run.bind(reading);
    reading.run = (model, input) => {
      read.push(input.text.join().split("\n").at(-1)!);
      return run(model, input);
    };
    Object.assign(env, { AI: reading, VECTORS: fakeIndex() });
    try {
      const [device, owner] = [await createDevice(), await sessionCookie("root")];
      const page = await publish(device, { "index.md": "one" }, { entry: "index.md", text: "one" });
      const { id } = page.body;
      await publish(device, { "index.md": "two" }, { id, entry: "index.md", text: "two" });
      await SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
        method: "POST",
        headers: { cookie: owner.cookie, origin: ORIGIN, "x-csrf": owner.csrf, "content-type": "application/json" },
        body: JSON.stringify({ base_version: 2, title: "T", markdown: "three" }),
      });
      await signedJson(device, "PUT", `/api/v1/artifacts/${id}/text`, { version: 3, text: "four", links: [] });
      await browserPost("/new", owner.cookie, { csrf: owner.csrf, title: "five" });
    } finally {
      Object.assign(env, { AI: undefined, VECTORS: undefined });
    }
    expect(read).toEqual(["one", "two", "three", "four", "# five"]);
  });

  it("answers from words alone when Workers AI refuses, and indexes what is pending a batch at a time", async () => {
    const device = await createDevice();
    const page = await publish(device, { "index.html": "<p>x</p>" }, { title: "Deploy notes", text: "how to deploy" });
    const refusing = { DB: env.DB, AI: fakeAI(true), VECTORS: fakeIndex() };
    const hits = await hybridSearch(refusing, agent, "deploy", { limit: 20 });
    expect(hits.find((h) => h.id === page.body.id)?.match).toBe("words");
    const working = { DB: env.DB, AI: fakeAI(), VECTORS: fakeIndex() };
    const before = await indexPending(working);
    expect(before.indexed).toBeGreaterThan(0);
    expect(before.indexed).toBeLessThanOrEqual(10);
    expect(before.total).toBeGreaterThan(0);
  });
});
