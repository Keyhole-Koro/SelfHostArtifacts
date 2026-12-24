// Pages that people write in the browser: from templates, with macros, and several people at the same page.

import { clock } from "../fixed.mjs";
import { HOUR, MINUTE, PUBLIC, SECOND, tokenIn } from "../site.mjs";

const text = (...lines) => lines.join("\n");

export default async function writing(open) {
  const site = open(PUBLIC);
  const { nobody, alex, sam, robin, laptop, reader } = await site.everybody();
  const start = async (who, form) =>
    /\/a\/(\w+)\/edit/.exec((await who.post("/new", form)).headers.get("location"))?.[1];
  const save = (who, id, change) => who.call("POST", `/a/${id}/edit`, { title: "Harbor", merge: true, ...change });

  // A page from each template, and those that nobody may make.
  const home = await start(alex, { title: "Harbor", project: "Harbor", template: "overview" });
  await alex.post(`/a/${home}/labels`, { add: "home" });
  const meeting = await start(alex, { title: "Monday", project: "Harbor", template: "meeting" });
  const decision = await start(robin, { title: "Which crane", project: "Harbor", template: "decision" });
  const howto = await start(robin, {
    title: 'To <light> the "lantern"',
    project: "Harbor",
    template: "howto",
    parent: meeting,
  });
  await start(alex, { title: "On top", project: "Harbor", parent: "-", template: "nothing-like-this" });
  const design = await start(alex, { title: "How pages look", template: "design" });
  const pattern = await start(alex, { title: "Pattern", project: "Harbor", template: "blank" });
  await save(alex, pattern, {
    base_version: 1,
    title: "Pattern",
    markdown: text("", "# Pattern", "", "Fill in {{field}}.", ""),
  });
  await alex.post(`/a/${pattern}/labels`, { add: "template weekly" });
  const weekly = await start(robin, { title: "Week 9", project: "Harbor", template: `page:${pattern}` });
  await save(alex, pattern, { base_version: 2, title: "Pattern", markdown: "No heading.\n" });
  await start(robin, { title: "Week 10", project: "Harbor", template: `page:${pattern}` });
  for (const [who, form] of [
    [sam, { title: "Mine", project: "Harbor" }],
    [sam, { title: "Mine" }],
    [robin, { title: "Mine", project: "Lantern" }],
    [robin, { title: "Rules", project: "Harbor", template: "design" }],
    [alex, { title: " " }],
    [alex, { title: "x".repeat(201) }],
    [alex, { title: "Wrong", project: "a/b" }],
    [alex, { title: "Wrong", parent: "0123456789abcdef" }],
    [alex, { title: "Wrong", project: "Harbor", template: "page:0123456789abcdef" }],
  ])
    await who.post("/new", form);
  const drawn = await laptop.publish(
    "Drawn",
    {
      "index.html": "<title>Drawn</title><p>One</p>\n<hr>\n<p>Two</p>\n",
      "site.css": "p { color: teal }\n",
      "logo.bin.svg": "<svg/>",
    },
    { project: "Harbor", labels: ["weekly"], text: "One Two" },
  );

  // Everybody opens them, and their editors.
  const all = [nobody, alex, sam, robin, reader];
  await site.read(
    [alex, robin, sam],
    ["/", "/?project=Harbor", ...[home, meeting, howto, weekly, design].map((id) => `/a/${id}`)],
  );
  await site.read(all, [`/a/${home}/edit`, `/a/${design}/edit`, `/a/${drawn}/edit`]);
  await site.read([robin], [`/a/${howto}/edit`, "/a/0123456789abcdef/edit"]);
  await site.read([alex, sam], [`/a/${home}?new=1`, `/a/${home}?labels=1`]);

  // What the page shows that is not in its text.
  const macros = text(
    "# Macros",
    "",
    "{{toc}}",
    "",
    "{{children}}",
    "",
    "{{recent}}",
    "",
    "{{label weekly}}",
    "{{label !}}",
    "",
    `{{include /a/${meeting}}}`,
    `{{include ${home}}}`,
    `{{include https://pages.example.com/a/${drawn}}}`,
    `{{include /a/${design}}}`,
    "{{include nothing}}",
    "",
    "```",
    "{{recent}}",
    "```",
    "",
    `See [the meeting](/a/${meeting}), [this](https://pages.example.com/a/${howto}#steps) and [nothing](http://[).`,
    `<https://pages.example.com/a/${weekly}>`,
    "",
    "- [ ] one",
    "- [x] two",
  );
  await save(alex, home, { base_version: 1, markdown: macros });
  const inFrame = async (who, id, file, method = "GET") =>
    site.ask(`${who.name}'s frame`, method, `/c/${tokenIn(await who.get(`/a/${id}/token`))}/${file}`);
  for (const who of [alex, sam]) await inFrame(who, home, "!artifact/macros.json");
  for (const file of [
    "",
    "index.md",
    "!artifact/doc.html",
    "!artifact/editor.html",
    "!artifact/source.html",
    "!artifact/raw/index.md",
    "!artifact/nav.js",
  ]) {
    await inFrame(alex, home, file);
    await inFrame(alex, home, file, "HEAD");
  }
  await inFrame(alex, home, "!artifact/macros.json", "HEAD");
  await site.read([alex], [`/a/${home}`, `/a/${home}/text`, `/a/${home}/diff`, `/a/${meeting}`, `/a/${howto}`]);

  // Two people at one page.
  const base = text("# Lantern", "", "oil", "same", "same", "same", "", "glass", "end");
  await save(alex, meeting, { base_version: 1, markdown: base });
  await alex.call("POST", `/a/${meeting}/presence`, {});
  await robin.call("POST", `/a/${meeting}/presence`, {});
  await site.read([alex, sam], [`/a/${meeting}/state`, `/a/${meeting}`]);
  await save(robin, meeting, { base_version: 2, markdown: base.replace("same\n", "") });
  await site.read([alex], [`/a/${meeting}/state`]);
  await save(alex, meeting, {
    base_version: 2,
    markdown: base.replace("oil", "much oil").replace("end", "end\nadded"),
  });
  await save(robin, meeting, { base_version: 2, markdown: base.replace("oil", "no oil").replace("glass", "GLASS") });
  await save(robin, meeting, { base_version: 2, markdown: base, merge: false });
  await save(robin, meeting, {
    base_version: 4,
    markdown: text("<<<<<<< your text", "oil", "=======", "x", ">>>>>>> v4"),
  });
  await save(robin, meeting, { base_version: 9, markdown: base });
  for (const wrong of [
    {},
    { base_version: 4 },
    { base_version: 4, title: " ", markdown: "" },
    { base_version: 4, markdown: "x".repeat(1024 * 1024 + 1) },
  ])
    await save(robin, meeting, wrong);
  await robin.post(`/a/${meeting}/edit`, {});
  await robin.call("POST", `/a/${meeting}/edit`);
  await site.read([alex, robin], [`/a/${meeting}`, `/a/${meeting}/diff?from=2&to=4`, "/activity"]);

  // Fields that save themselves while they are filled in.
  for (let n = 1; n <= 3; n++) {
    await save(robin, weekly, {
      base_version: n,
      title: "Week 9",
      markdown: `# Week 9\n\nFill in ${"x".repeat(n)}.\n`,
      autosave: true,
    });
    clock.now += MINUTE;
  }
  clock.now += HOUR;
  await save(robin, weekly, {
    base_version: 4,
    title: "Week 9",
    markdown: "# Week 9\n\nFilled in later.\n",
    autosave: true,
  });
  await save(alex, weekly, {
    base_version: 5,
    title: "Week 9",
    markdown: "# Week 9\n\nFilled in by another.\n",
    autosave: true,
  });
  await site.read([alex, sam], ["/activity", "/notifications", `/a/${weekly}`]);

  // The source of a page that an agent has drawn.
  const source = (files, more) => save(alex, drawn, { title: "Drawn", files, ...more });
  await source(
    { "index.html": `<title>Drawn</title><p>ONE</p>\n<hr>\n<p>Two <a href="/a/${home}">home</a></p>\n` },
    { base_version: 1 },
  );
  await source(
    {
      "index.html": "<title>Drawn</title><p>One &amp; &#x41;</p>\n<hr>\n<p>Two</p>\n",
      "site.css": "p { color: red }\n",
    },
    { base_version: 1 },
  );
  await source({ "site.css": "p { color: blue }\n" }, { base_version: 1, merge: false });
  await source({ "site.css": "p { color: red }\n" }, { base_version: 1 });
  await source({ "index.html": `<title>Drawn</title><p>One</p>\n<hr>\n<p>TWO</p>\n` }, { base_version: 2 });
  await source({ "site.css": "p { color: blue }\n" }, { base_version: 2 });
  await source({ "other.css": "" }, { base_version: 3 });
  await source({ "site.css": "x".repeat(1024 * 1024) }, { base_version: 3 });
  await source({ "site.css": "<<<<<<< your text\n" }, { base_version: 3 });
  await source({}, { base_version: 3 });
  await site.read([alex], [`/a/${drawn}`, `/a/${drawn}/edit`, `/a/${home}`]);

  // Who is still there.
  await alex.call("POST", `/a/${meeting}/presence`, {});
  clock.now += 20 * SECOND;
  await robin.call("POST", `/a/${meeting}/presence`, {});
  clock.now += 40 * SECOND;
  await site.read([sam], [`/a/${meeting}/state`]);
  for (const id of [meeting, "0123456789abcdef"]) await robin.call("DELETE", `/a/${id}/presence`, {});
  await site.read([sam], [`/a/${meeting}/state`]);

  // How agents are to make pages. Only the owner says so.
  const harbors = await start(alex, { title: "How Harbor's pages look", project: "Harbor", template: "design" });
  await alex.post(`/a/${decision}/labels`, { add: "design-instructions" });
  await alex.post(`/a/${drawn}/labels`, { add: "design-instructions" });
  await robin.post(`/a/${howto}/labels`, { add: "design-instructions" });
  await save(robin, decision, { base_version: 1, markdown: "# Mine\n" });
  await save(alex, design, {
    base_version: 1,
    title: "How pages look",
    markdown: `# How pages look\n\n${"Teal. ".repeat(5000)}\n`,
  });
  await laptop.get("/api/v1/design");
  await laptop.get("/api/v1/design?project=Harbor");
  await site.read(
    [alex],
    ["/settings", "/projects/Harbor", ...[design, harbors, decision, drawn].map((id) => `/a/${id}`)],
  );

  await site.refuse(
    alex,
    [sam, robin, reader],
    [
      ["/new", { title: "Mine", project: "Harbor" }],
      ["POST", `/a/${meeting}/edit`, { title: "Harbor", base_version: 4, markdown: "x" }],
      ["POST", `/a/${meeting}/presence`, {}],
      ["DELETE", `/a/${meeting}/presence`, {}],
    ],
  );
  await site.noteTables("at the end");
}
