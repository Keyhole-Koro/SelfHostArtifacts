// Publishing from the command line: a file, a folder, a set of pages that a build makes, and what cannot be published.

import { join } from "node:path";
import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

const html = (title, body = "") => `<!doctype html>\n<title>${title}</title>\n<h1>${title}</h1>\n${body}\n`;

export default async function publish(open, version) {
  const site = open(PUBLIC);
  const alex = await site.owner("Alex Kim");
  const at = new Terminal(site, version, "work-laptop");
  const other = new Terminal(site, version, "old-desktop");
  at.write({ "plan.html": html("The plan") });
  await at.run("publish plan.html"); // before it is let in
  for (const computer of [at, other]) await computer.pair(alex);

  // What cannot be understood. What is no page is in the session of the MCP server, which says the same of it.
  at.repository("harbor");
  await at.runAll(`
    publish
    publish nowhere.html
    publish plan.html --file css/site.css
    publish plan.html --prune`);

  // A page, once more, and once more with other words around it.
  at.write({
    "harbor/plan.html": html(
      "The   plan &amp; more",
      '<p>Where the lantern goes.</p><!-- not this --><script>"nor this"</script>',
    ),
    "harbor/site.css": "h1 { color: teal }\n",
    "harbor/crane.png": PICTURE,
  });
  const plan = (await at.run("publish plan.html --json")).json?.url;
  const page = plan?.split("/").pop();
  await at.run("publish plan.html");
  await at.run(
    `publish plan.html --title "Harbor plan" --description "What is built in which order" --labels "Plan, q3 goals" --allow-connect api.example.com --allow-connect "*.example.org" --file css/site.css=site.css --file "docs/the crane.png=crane.png"`,
  );

  // From another computer, and from both.
  other.write({
    "copy.html": html("A copy of the plan", `<a href="/a/${page}">The first</a> <a href='${plan}?version=1'>it</a>`),
  });
  await other.run(`publish copy.html --url ${plan}`);
  await at.run("publish plan.html");
  await other.run("publish copy.html --url https://example.org/a/0123456789abcdef");
  await other.run("publish copy.html --url https://pages.example.com/a/0123456789abcdef");

  // A folder, below another page, in another project; and Markdown.
  at.write({
    "harbor/tides/index.html": html("Tide tables", `<a href="${plan}">The plan</a> <a href="high.html">High</a>`),
    "harbor/tides/high.html": html(
      "High tides",
      `<p>4.1&nbsp;m &mdash; 3.9&#xA0;m</p><a href="https://pages.example.com/a/${page}#top">Plan</a>`,
    ),
    "harbor/tides/data/tides.json": '{"high": [4.1, 3.9]}\n',
    "harbor/tides/.cache/old.html": html("Not this"),
    "harbor/tides/node_modules/lib/index.js": "not this\n",
    "harbor/tides/Makefile": "nor this\n",
    "harbor/oil.md": `# Oil\n\nFor [the plan](/a/${page}), <${plan}> and [others](https://example.org/).\n`,
    "harbor/untitled.html": "<p>No title</p>\n",
  });
  const tides = (await at.run(`publish tides --parent ${plan} --labels tides --json`)).json?.url;
  await at.runAll(`
    publish untitled.html --project "  Lantern "
    publish oil.md
    publish ${join(at.home, "harbor/tides")} --project ""`);

  // Of a page that is in the trash by now a new one is made.
  await at.run(`delete ${tides}`);
  await at.run("publish tides");

  // In no repository, and in one without a name of its own.
  at.folder = at.home;
  await at.run("publish plan.html");
  at.repository("quay", "main", "");
  at.write({ "quay/index.html": html("The quay"), "quay/crane.html": html("The crane") });
  await at.run("publish index.html");
  for (const page of ["index.html", "crane.html"])
    await at.run(`publish ${page}`, { env: { ARTIFACT_PROJECT: "Quay works" } });
  at.repository("dock", "main", "https://github.com/my-org/dry-dock.git/");
  at.write({ "dock/index.html": html("The dock"), "boats.git/boats.html": html("The boats") });
  await at.run("publish index.html");
  at.folder = join(at.home, "boats.git");
  at.git("init", "--bare");
  await at.run("publish boats.html");
  await site.noteTables("before the sets");
  await sets(at, other);
  await site.noteTables("at the end");
}

/** A folder with artifact-set.json, as a build writes it again and again. */
async function sets(at, other) {
  at.repository("atlas");
  const build = (commit, pages, more) =>
    at.write({
      "atlas/out/artifact-set.json": JSON.stringify({
        set: "atlas",
        title: "The atlas",
        source: { repo: "my-org/atlas", commit, generator: "make atlas", dirty: commit === "0000002" },
        pages,
        ...more,
      }),
      ...Object.fromEntries(
        pages.map(({ entry, title }) => [
          `atlas/out/${entry}`,
          html(title, commit < "0000002" ? "" : `<p>As of ${commit}</p>`),
        ]),
      ),
    });
  const top = { key: "top", title: "Atlas", entry: "index.html", description: "All of it", labels: ["map"] };
  const north = { key: "north", title: "The north", entry: "north.html", parent: "top", text: "Drawn by a script" };
  const south = { key: "south/coast", title: "The south coast", entry: "south.html", parent: "north" };
  at.write({ "atlas/out/style.css": "body { margin: 0 }\n" });

  build("0000001", [top, north, south]);
  const { json } = await at.run("publish out --json");
  await at.run("publish out");
  await at.run(`status ${json?.url}`);
  build("0000002", [top, north, south]);
  await at.run("publish out --allow-connect tiles.example.com");
  build("0000003", [{ ...top, title: "The atlas" }, north]);
  await at.run("publish out");
  await at.run("publish out --prune");
  build("0000004", [top, north, south], { source: undefined });
  await at.run("publish out");
  build("0000004", [top, north]);
  const deleted = ({ left }) => other.run(`delete ${left[0].url}`);
  await at.run("publish out --prune", { meanwhile: [["POST /api/v1/sets", deleted]] });

  // Another set below a page, and one that begins with a page that was there before.
  at.write({ "atlas/first.html": html("Before the set") });
  const first = (await at.run("publish first.html --json")).json?.url;
  build("0000005", [top, north], { set: "small" });
  await at.runAll(`
    publish out --parent ${json?.url}
    publish out --url ${first}
    publish out --title "Another title"`);
}
