// Pages that are there, from the command line: they are listed, read, found, labeled, talked about, moved and deleted.

import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

const html = (title, body = "") => `<!doctype html>\n<title>${title}</title>\n<h1>${title}</h1>\n${body}\n`;

export default async function pages(open, version) {
  const site = open(PUBLIC);
  const { alex, laptop } = await site.everybody();
  const at = new Terminal(site, version, "new-laptop");
  await at.pair(alex);
  at.repository("harbor");

  // Nothing is here yet.
  await at.runAll(`
    list
    projects
    activity
    search lantern
    design`);

  const page = (title, files, more) =>
    laptop.publish(title, files, more).then((id) => `https://pages.example.com/a/${id}`);
  const plan = await page(
    "Harbor plan",
    { "index.html": html("Harbor plan", "<p>Where the lantern goes.</p>") },
    {
      project: "harbor",
      description: "What is built in which order",
      labels: ["plan", "q3"],
      text: "Harbor plan\nWhere the lantern goes.",
    },
  );
  const planned = plan.split("/").pop();
  await laptop.publish(
    "Harbor plan",
    { "index.html": html("Harbor plan", "<p>Where the lantern stands.</p>") },
    { id: planned, text: "Harbor plan\nWhere the lantern stands." },
  );
  const files = {
    "index.html": html("Tides", `<a href="/a/${planned}">The plan</a>`),
    "data/tides.json": '{"high": 4.1}\n',
    "docs/the crane.png": PICTURE,
    "more.html": html("More", "<p>Low tides</p>"),
  };
  const tides = await page("Tide tables", files, { parent: planned, text: "Old words" });
  const loose = await page("A page of no project", { "index.html": html("Loose") }, { labels: ["home"] });
  const notes = await page(
    "Lantern notes",
    { "notes.md": `# Lantern\n\nOil for [the plan](/a/${planned}).\n` },
    { project: "Lantern", text: "Lantern\n\n  oil" },
  );
  const own = { labels: ["design-instructions"] };
  await page("How pages look", { "look.md": "# How pages look\n\nCalm.\n" }, own);
  await page(
    "How the harbor looks",
    { "look.md": `# Blue\n\n${"As blue as the sea. ".repeat(3000)}\n` },
    { ...own, project: "harbor" },
  );
  await page("No instructions", { "index.html": html("Red") }, { ...own, project: "harbor" });

  await at.runAll(`
    list
    list --json --limit 2
    list --project harbor --label plan
    list --none
    projects
    projects --json
    status ${notes}
    status ${notes} --json
    read ${plan} --version 1
    read ${tides} data/tides.json
    read ${tides} "docs/the crane.png"
    read ${tides} "docs/the crane.png" --json
    read ${notes} --json
    read https://example.org/a/${planned}
    read https://pages.example.com/a/0123456789abcdef
    read`);

  await at.runAll(`
    labels
    labels ${plan}
    labels ${plan} add tides,boats "Two Words"
    labels ${plan} remove tides nothing --json
    labels ${loose} remove home
    comments
    comments ${plan}
    comment ${plan}
    comment ${plan} Is the crane in it?`);
  const { json: asked } = await at.run(`comment ${plan} "Two\\nlines" --json`);
  await at.runAll(`
    comments ${plan}
    comment ${plan} "Then this is settled" --reply-to ${asked?.id} --resolve
    comments ${plan} --all
    comments ${plan} --json
    activity
    activity --project harbor --json --limit 2
    search
    search lantern oil --limit 1
    search oil --json`);
  const broken = () => new Response("Bad gateway\n", { status: 502 });
  await at.run("reindex", { meanwhile: [["GET /api/v1/artifacts/", broken]] });
  await at.run("reindex --json");

  await at.runAll(`
    move
    move ${loose} --position 0
    move ${loose} --none
    move ${tides} --parent top
    move ${loose} harbor --parent ${plan} --position 1
    move ${tides} --parent ${plan} --position 1 --json
    design
    design --project Lantern --json
    design --none
    delete
    delete ${loose}
    delete ${tides} --json`);
  await site.noteTables("at the end");
}
