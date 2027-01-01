// People and agents talk about pages: comments, who is told of what, and what happened lately.

import { clock } from "../fixed.mjs";
import { DAY, HOUR, MINUTE, PUBLIC } from "../site.mjs";

export default async function together(open) {
  const site = open(PUBLIC);
  const { nobody, alex, sam, robin, laptop, reader } = await site.everybody();
  const all = [nobody, alex, sam, robin, reader];
  const page = await laptop.publish(
    "Harbor plan",
    { "index.html": "<title>Harbor plan</title><p>Where the lantern goes.</p>" },
    { project: "Harbor", text: "Where the lantern goes." },
  );
  const other = await laptop.publish(
    "Crane",
    { "index.html": "<title>Crane</title>" },
    { project: "Harbor", parent: page },
  );
  // The answer leads to the comment: to its line, or since 1.0 to its card, where it begins a thread at a passage.
  const say = async (who, form, id = page) => {
    const to = (await who.post(`/a/${id}/comments`, form)).headers.get("location");
    return (/#c-(\w+)/.exec(to) ?? /[?&]thread=(\w+)/.exec(to))?.[1];
  };
  const agent = async (body, id = page) =>
    (await laptop.send("POST", `/api/v1/artifacts/${id}/comments`, body)).json?.id;

  // Who wants to hear of what.
  await robin.post("/watch", { project: "Harbor" });
  await sam.post("/watch", { page });
  await sam.post("/watch", { page: other });
  await sam.post("/watch", { page: other, on: "0" });
  for (const wrong of [{}, { page: "0123456789abcdef" }, { project: "a/b" }]) await sam.post("/watch", wrong);

  // They talk.
  const first = await say(sam, {
    body: "Why <b>there</b>?\nIt is https://example.com/dark.",
    quote: "  the   lantern ",
  });
  clock.now += MINUTE;
  await say(robin, { body: `Ask @Alex Kim, or @Sam Lee.`, reply_to: first, mentions: `${alex.id},${sam.id},nobody` });
  const reply = await agent({ body: "The crane stands in the way.", reply_to: first });
  const second = await say(alex, { body: "And the ferry?" });
  await agent({ body: "It has its own place.", reply_to: second, resolve: true });
  const third = await agent({ body: "The tide tables are old.", quote: "goes" });
  const long = await say(sam, { body: "long ".repeat(80) }, other);
  for (const wrong of [
    { body: " " },
    { body: "x".repeat(20_000) },
    { body: "x", reply_to: "nothing" },
    { body: "x", reply_to: long },
  ])
    await say(sam, wrong);
  for (const wrong of [
    {},
    { body: "x", resolve: true },
    { body: "x", reply_to: long },
    { body: "x", reply_to: "nothing" },
  ])
    await agent(wrong);
  await say(sam, { body: "x" }, "0123456789abcdef");
  await laptop.get(`/api/v1/artifacts/${page}/comments`);
  await site.read(all, [`/a/${page}?comments=1`, "/p/Harbor", "/notifications", "/activity", `/a/${page}/pulse`]);

  // Threads are settled, opened again, and deleted, by those who may.
  const change = (who, comment, what, form = {}, id = page) => who.post(`/a/${id}/comments/${comment}/${what}`, form);
  await change(robin, first, "resolve", { resolved: "1" });
  await change(sam, first, "resolve", { resolved: "0" });
  await change(sam, second, "resolve", { resolved: "1" });
  await change(alex, reply, "resolve");
  await change(alex, long, "resolve"); // which is about the other page
  await change(sam, third, "delete");
  await change(robin, long, "delete", {}, other);
  await change(robin, long, "delete");
  await change(sam, "nothing", "resolve");
  await change(sam, "nothing", "delete");
  await change(alex, third, "delete");
  await change(sam, first, "delete");
  await site.read([alex, sam], [`/a/${page}?comments=1`, `/a/${other}`]);
  await laptop.get(`/api/v1/artifacts/${page}/comments`);

  // Each reads what they were told of.
  const [told] = [...(await sam.get("/notifications")).text.matchAll(/\/notifications\/(\w+)\/open/g)].map(
    ([, id]) => id,
  );
  await robin.get(`/notifications/${told}/open`); // which is not theirs
  await sam.get(`/notifications/${told}/open`);
  await sam.get("/notifications/nothing/open");
  await sam.get(`/a/${page}`); // whatever they were told of a page is read when they look at it
  await sam.get("/notifications");
  await robin.post("/notifications/read", {});
  await robin.also("/notifications/unread", { at: "1" }); // a moment at which nothing was marked
  await robin.get("/notifications");

  // The same page changes again and again, days pass, and the lists get long.
  for (let n = 2; n <= 45; n++) {
    await laptop.publish(
      "Harbor plan",
      { "index.html": `<title>Harbor plan</title><p>${n}</p>` },
      { id: page, text: `${n}` },
    );
    clock.now += n % 10 ? 7 * MINUTE : DAY + HOUR;
  }
  await say(alex, { body: "Ready?" });
  for (let n = 1; n <= 60; n++) await agent({ body: `Note ${n}` }, other);
  const feed = await robin.get("/activity");
  const more = /href="(\/activity\?[^"]*before=[^"]+)"/.exec(feed.text)?.[1]?.replaceAll("&amp;", "&");
  await robin.get(more ?? "/activity?before=");
  await site.read(
    [alex, sam, robin],
    [
      "/",
      "/notifications",
      "/activity?project=Harbor",
      "/activity?project=Nowhere",
      `/a/${page}`,
      `/a/${page}?comments=1`,
    ],
  );
  await laptop.get("/api/v1/activity");
  await laptop.get(`/api/v1/activity?limit=500&page=${other}`);

  await robin.get(`/a/${other}`);

  // When a page is deleted, so is what was said of it.
  await laptop.send("DELETE", `/api/v1/artifacts/${page}`);
  await site.read([sam], ["/notifications", "/activity", `/a/${other}`]);

  await site.refuse(
    alex,
    [robin, sam, reader],
    [
      [`/a/${other}/comments`, { body: "x" }],
      [`/a/${other}/comments/${long}/resolve`, {}],
      [`/a/${other}/comments/${long}/delete`, {}],
      ["/watch", { project: "Harbor" }],
      ["/notifications/read", {}],
    ],
  );
  await site.noteTables("at the end");
}
