// Search by meaning, for a site that has Workers AI and Vectorize.

import { Terminal } from "../commands.mjs";
import { clock } from "../fixed.mjs";
import { DAY, PUBLIC } from "../site.mjs";

/** Words that mean the same thing. A text points in the direction of those that it has. */
const MEANINGS = [["oil", "fuel", "油"], ["crane", "hoist"], ["night", "dark", "夜"], ["bread"]];

function direction(text) {
  const counts = MEANINGS.map((words) => words.reduce((n, word) => n + text.toLowerCase().split(word).length - 1, 0));
  const length = Math.hypot(...counts) || 1;
  return counts.map((count) => count / length);
}

/** Stand-ins for the two. Workers AI refuses when the free allowance of the day is used up. */
function stands() {
  const vectors = new Map();
  /** What they were asked for, since each of that is paid. */
  const asked = [];
  const AI = {
    refuses: false,
    fails: false,
    async run(model, { text }) {
      asked.push(`${model} ${JSON.stringify(text)}`);
      if (this.refuses) throw new Error("4006: you have used up your daily free allocation");
      if (this.fails) return { shape: [0], data: text };
      return { shape: [text.length, MEANINGS.length], data: text.map(direction) };
    },
  };
  const VECTORS = {
    async upsert(those) {
      asked.push(`keep ${those.map(({ id }) => id).join(" ")}`);
      for (const { id, values } of those) vectors.set(id, values);
    },
    async deleteByIds(ids) {
      asked.push(`forget ${ids.join(" ")}`);
      for (const id of ids) vectors.delete(id);
    },
    async query(wanted, { topK }) {
      asked.push(`the nearest ${topK}`);
      const near = [...vectors].map(([id, values]) => ({
        id,
        score: values.reduce((sum, x, n) => sum + x * wanted[n], 0),
      }));
      return { matches: near.sort((a, b) => b.score - a.score).slice(0, topK) };
    },
  };
  return { AI, VECTORS, vectors, asked };
}

export default async function meaning(open, version) {
  const { AI, VECTORS, vectors, asked } = stands();
  const site = open({ ...PUBLIC, more: { AI, VECTORS } });
  const { alex, sam, robin, laptop } = await site.everybody();
  const kept = (when) =>
    version.notes.addState(
      "search by meaning",
      when,
      [...vectors]
        .map(([id, values]) => `${id} ${values.map((x) => x.toFixed(3)).join(" ")}`)
        .concat("--- asked for", asked.splice(0))
        .join("\n"),
    );
  const page = (title, text, more) => laptop.publish(title, { "index.html": `<p>${text}</p>\n` }, { text, ...more });
  const index = (who = alex) => who.call("POST", "/settings/search/index", {});

  // Pages that come while Workers AI refuses wait for the owner, or for the night.
  AI.refuses = true;
  const oil = await page("Lantern", "Where the oil comes from.\n".repeat(40) + "And where it goes. ".repeat(90), {
    project: "Harbor",
    labels: ["supplies"],
  });
  for (let n = 1; n <= 10; n++) await page(`Bread ${n}`, `How to bake bread, part ${n}`);
  await alex.get("/settings/search");
  await index();
  await alex.get("/search?q=fuel");
  AI.refuses = false;
  await alex.get("/search?q=fuel");
  await index();
  await alex.get("/settings/search");
  await index();
  await index();
  await index(sam);
  await alex.get("/settings/search");
  kept("after the pages from before");

  // Changed, written in the browser, and seen by some only: each is indexed again.
  const crane = await page("Crane", "It lifts at night.", { project: "Harbor", labels: ["supplies", "machines"] });
  await page("Crane", "It lifts.", { id: crane });
  await page("Lantern", "Oil is gone.", { id: oil });
  await laptop.send("PUT", `/api/v1/artifacts/${crane}/text`, { version: 2, text: "It lifts the bread.", links: [] });
  await page("Without a space", `${"oilandcrane".repeat(1500)}. And more.`);
  const secret = await page("Kept back", "Fuel in the dark: 油 and 夜.");
  await alex.post(`/a/${secret}/access`, { restriction: "view" });
  const written = /\/a\/(\w+)/.exec(
    (await alex.post("/new", { title: "Hoist", project: "Harbor", template: "blank" })).headers.get("location"),
  )?.[1];
  await alex.call("POST", `/a/${written}/edit`, {
    title: "Hoist",
    base_version: 1,
    markdown: "# Hoist\n\nIn the dark.\n",
  });
  kept("after changes");
  const words = [
    "fuel",
    "oil",
    "hoist",
    "dark crane",
    "夜",
    "bread",
    "part",
    "nothing alike",
    "label:supplies",
    "label:supplies fuel",
    "label:machines hoist",
    " ",
  ];
  for (const q of words) {
    for (const who of [alex, sam, robin]) await who.get(`/search?q=${encodeURIComponent(q)}`);
    await laptop.get(`/api/v1/search?q=${encodeURIComponent(q)}&limit=5`);
  }
  for (const wrong of ["refuses", "fails"]) {
    AI[wrong] = true;
    await laptop.get("/api/v1/search?q=fuel");
    AI[wrong] = false;
  }
  const at = new Terminal(site, version, "new-laptop");
  await at.pair(alex);
  await at.run("search fuel");
  const agent = await at.mcp();
  await agent.call("search", { query: "fuel" });
  await agent.close();

  // What is gone for good is forgotten, and the nights do the rest.
  await laptop.send("DELETE", `/api/v1/artifacts/${oil}`);
  await alex.get("/search?q=fuel");
  AI.refuses = true;
  await page("At night", "A dark crane.");
  await site.cleanUp();
  AI.refuses = false;
  clock.now += 31 * DAY;
  await site.cleanUp();
  kept("after a month");
  await site.noteTables("at the end");

  // One of the two alone is not enough.
  const half = open({ ...PUBLIC, more: { AI } });
  const owner = await half.owner("Alex Kim");
  await index(owner);
  await owner.get("/settings/search");
}
