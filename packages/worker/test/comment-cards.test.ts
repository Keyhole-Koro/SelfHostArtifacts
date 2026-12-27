/** What is said about a passage of a page, at the passage: what the server draws for the address that names a thread. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { publish, sessionCookie } from "./support/helpers.ts";
import {
  agent,
  begin,
  did,
  guest,
  hiddenIn,
  json,
  linkTo,
  owner,
  partOf,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const JA = { "accept-language": "ja" };
let boat = "";
/** The owner in a browser that only looks. */
let looking: typeof owner;

const text = async (title: string, body: string): Promise<string> =>
  (await publish(agent, { "index.md": body }, { entry: "index.md", project: "Harbor", title })).body.id;
/** Somebody writes a comment in a browser, about a passage or in a thread. Gives where the form leads. */
const say = (id: string, body: string, more: Record<string, string> = {}, who = owner) =>
  send(`/a/${id}/comments`, { body, back: `/a/${id}`, ...more }, who);
/** The thread that an address names. */
const threadIn = (address: string): string => new URLSearchParams(address.split("?")[1]).get("thread") ?? "";

/** The card that the script puts at the passage: it is drawn beside the stage. */
const card = (html: string): string => partOf(drawn(html), 'class="remark sheet lifts"');
const cards = (html: string): number => drawn(html).split('<section class="remark sheet lifts"').length - 1;
/** Without what the script takes when somebody begins a thread about a passage, or has pressed one. */
const drawn = (html: string): string => html.replace(/<template data-(?:new|coming)-card>[\s\S]*?<\/template>/g, "");
const panel = (html: string): string => partOf(html, 'data-region="panel"');
const stage = (html: string): string => /<div class="stage"([^>]*)>/.exec(html)?.[1]?.replaceAll("&quot;", '"') ?? "";
const forms = (html: string): string[] =>
  [...html.matchAll(/<form[^>]* action="([^"]*)"/g)].map(([, action]) => action!.replace(/^\/a\/\w+\/comments/, ""));

beforeAll(async () => {
  await begin();
  looking = await sessionCookie({ userId: owner.userId });
  await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
  boat = await text("The boat", "The boat is red. The buoy is green.");
});

describe("a comment on a passage", () => {
  it("comes back to the card of its thread, and an answer in the card to the same card", async () => {
    const begun = await say(boat, "Which red?", { quote: "  red\n" });
    const thread = threadIn(begun.to);
    expect(begun.to).toBe(`/a/${boat}?thread=${thread}`);
    const { html } = await see(begun.to);
    expect(wordsOf(card(html))).toMatch(
      /^1 comment Settle You [\d:]+ Delete It is gone for good, with all answers to it\. Delete Which red\?$/,
    );
    // Whoever began the thread adds to it: nobody replies to themselves.
    expect(card(html)).toContain('placeholder="Add to this"');
    expect(card((await see(begun.to, owner, JA)).html)).toContain('placeholder="続きを書く"');
    expect(card(html), "the passage is right there in the page").not.toContain("<q>");
    expect(card(html), "its comments have their place beside the page").not.toContain('id="c-');
    expect(html).not.toContain('data-region="panel"');
    expect(stage(html)).toContain(`"id":"${thread}","text":"red","count":1,"label":" (1 comment)"`);

    const answered = await send(`/a/${boat}/comments`, {
      ...hiddenIn(card(html), `/a/${boat}/comments`),
      body: "Like the buoy.",
    });
    expect(answered.to).toBe(begun.to);
    const after = (await see(answered.to)).html;
    expect(wordsOf(card(after))).toContain("2 comments Settle");
    expect(stage(after)).toContain('"count":2,"label":" (2 comments)"');
    expect(stage((await see(begun.to, owner, JA)).html)).toContain('"label":"（コメント2件）"');
    expect(wordsOf(card((await see(begun.to, owner, JA)).html))).toContain("コメント2件 済みにする");
  });

  it("has the field for an answer open in its card, and beside the page behind a button", async () => {
    const { to } = await say(boat, "Which green?", { quote: "green" });
    const { html } = await see(to.replace("?", "?comments=1&"));
    const answer = (part: string) =>
      /<(details|footer)[^>]*>(?:<summary[^>]*>[^<]*<\/summary>)?<form[^>]*>(?:<input[^>]*>)*<div class="write/.exec(
        part,
      )?.[1];
    expect(answer(card(html))).toBe("footer");
    expect(answer(panel(html).split(`id="c-${threadIn(to)}"`)[1]!)).toBe("details");
    // Both keep what is begun under the same name.
    const draft = `data-draft="page:${boat}:${threadIn(to)}"`;
    expect(card(html)).toContain(draft);
    expect(panel(html)).toContain(draft);
    expect(cards(html)).toBe(1);
  });

  it("is settled and deleted from its card, which is gone then", async () => {
    const { to } = await say(boat, "Is it a boat?", { quote: "The boat" });
    const thread = threadIn(to);
    const settle = `/a/${boat}/comments/${thread}/resolve`;
    const settled = await send(settle, hiddenIn(card((await see(to)).html), settle));
    expect(settled.to).toBe(`/a/${boat}?${did(`resolved.${thread}`)}`);
    const { html } = await see(settled.to);
    expect(cards(html)).toBe(0);
    expect(wordsOf(partOf(html, 'class="toast"'))).toBe("Settled Undo");
    expect(stage(html)).not.toContain(thread);

    const again = await say(boat, "Or a ship?", { quote: "The boat" });
    const answer = await say(boat, "A boat.", { reply_to: threadIn(again.to), back: again.to });
    const both = card((await see(answer.to)).html);
    const [first, second] = [...both.matchAll(/action="(\/a\/\w+\/comments\/\w+\/delete)"/g)].map(
      ([, action]) => action!,
    );
    // Without an answer the thread is still there, and without its first comment it is not.
    expect((await send(second!, hiddenIn(both, second!))).to).toBe(`${again.to}&${did("removed")}`);
    expect((await send(first!, hiddenIn(both, first!))).to).toBe(`/a/${boat}?${did("removed")}`);
  });

  it("shares its card with the other threads on the same words", async () => {
    const page = await text("The pier", "The pier is long.");
    const [one, two] = [
      await say(page, "How long?", { quote: "long" }),
      await say(page, "Too long?", { quote: "long" }),
    ];
    const [first, second] = [threadIn(one.to), threadIn(two.to)];
    await say(page, "Forty steps.", { reply_to: first });
    const { html } = await see(two.to);
    expect(cards(html)).toBe(1);
    expect(card(html)).toContain(`data-card="${second}"`);
    expect(wordsOf(card(html))).toMatch(/^3 comments You .* How long\? .* Forty steps\. Reply .* Too long\? Reply/);
    expect(forms(card(html)).filter((action) => action === "").length, "an answer to each").toBe(2);
    expect(stage(html)).toContain(`"id":"${first}","text":"long","count":3,"label":" (3 comments)"`);
    expect(stage(html)).toContain(`"id":"${second}","text":"long","count":3`);
    // When one is settled, the card is that of the other one.
    const settle = `/a/${page}/comments/${second}/resolve`;
    expect((await send(settle, hiddenIn(card(html), settle))).to).toBe(
      `/a/${page}?thread=${first}&${did(`resolved.${second}`)}`,
    );
  });

  it("has its card whatever else stands beside the page", async () => {
    const { to } = await say(boat, "A red boat?", { quote: "boat is red." });
    for (const [word, tab] of [
      ["about", "Details"],
      ["versions", "Versions"],
      ["comments", "Comments"],
    ]) {
      const { html } = await see(`${to}&${word}=1`);
      expect(cards(html), word).toBe(1);
      expect(wordsOf(card(html))).toContain("A red boat?");
      expect(wordsOf(partOf(panel(html), 'aria-current="true"')), word).toContain(tab);
    }
  });

  it("shares its card with a thread whose passage has other blanks between the same words", async () => {
    const page = await text("The mast", "The mast is tall.");
    const api = `/api/v1/artifacts/${page}/comments`;
    const one = await json("POST", api, { body: "How tall?", quote: "mast is" });
    const two = await json("POST", api, { body: "Is it?", quote: "mast \n is" });
    const { html } = await see(`/a/${page}?thread=${two.id}`);
    expect(cards(html)).toBe(1);
    expect(wordsOf(card(html))).toMatch(/^2 comments .* How tall\? .* Is it\?/);
    expect(stage(html)).toContain(`"id":"${one.id}","text":"mast is","count":2`);
  });

  it("has no fields in the card of a browser that only looks", async () => {
    const { to } = await say(boat, "Which buoy?", { quote: "buoy" });
    const { html } = await see(to, looking);
    expect(wordsOf(card(html))).toMatch(
      /^1 comment You [\d:]+ Which buoy\? This browser only looks: it was signed in by a link from a computer\. Sign in to write$/,
    );
    expect(forms(card(html))).toEqual([]);
    expect(html, "nor a card to begin a thread in").not.toContain("data-new-card");
    expect((await see(to)).html).toContain("<template data-new-card>");
  });
});

describe("the address of a thread", () => {
  it("shows all comments beside the page when the thread has no passage, or is settled, or is not there", async () => {
    const whole = (await say(boat, "A fine page.")).to;
    expect(whole).toMatch(new RegExp(`^/a/${boat}#c-\\w+$`));
    const { to } = await say(boat, "Is it?", { quote: "is" });
    await send(`/a/${boat}/comments/${threadIn(to)}/resolve`);
    for (const thread of [whole.split("#c-")[1]!, threadIn(to), "0123456789abcdef"]) {
      const { html } = await see(`/a/${boat}?thread=${thread}`);
      expect(cards(html)).toBe(0);
      expect(wordsOf(panel(html))).toContain("A fine page.");
    }
  });

  it("is where the times of its comments lead, beside the page and in the card", async () => {
    const { to } = await say(boat, "How red?", { quote: "boat is red" });
    const thread = threadIn(to);
    const { html } = await see(`/a/${boat}?comments=1`);
    const beside = panel(html).split(`id="c-${thread}"`)[1]!;
    const [, href, alone] = /<a href="([^"]*)" data-alone="([^"]*)"><time/.exec(beside) ?? [];
    expect(href?.replaceAll("&amp;", "&")).toBe(`/a/${boat}?comments=1&thread=${thread}`);
    // On a phone the comments cover the page: the card stands there without them.
    expect(alone).toBe(`/a/${boat}?thread=${thread}`);
    expect(panel(html), "one about the whole page has its place beside it").toMatch(/<a href="#c-\w+"><time/);
    expect(/<a href="([^"]*)"><time/.exec(card((await see(to)).html))?.[1]).toBe(to);
    // The time of an answer leads to that answer.
    const answer = (await json("POST", `/api/v1/artifacts/${boat}/comments`, { body: "Very.", reply_to: thread })).id;
    const times = [...card((await see(to)).html).matchAll(/<a href="([^"]*)"><time/g)].map(([, href]) =>
      href!.replaceAll("&amp;", "&"),
    );
    expect(times).toEqual([to, `${to}&answer=${answer}`]);
    expect(linkTo(card((await see(`${to}&comments=1`)).html), "")).toBe(`/a/${boat}?comments=1`);
  });

  it("is where the feed and a notification lead: to the card of a passage, to the comments for the page", async () => {
    const page = await text("The lamp", "The lamp is lit.");
    await send("/watch", { page }, guest);
    const api = `/api/v1/artifacts/${page}/comments`;
    const about = await json("POST", api, { body: "By whom?", quote: "lit" });
    const whole = await json("POST", api, { body: "Good." });
    const answer = await json("POST", api, { body: "By the keeper.", reply_to: about.id });
    const feed = partOf((await see(`/activity?project=Harbor`, guest)).html, 'data-region="centre"');
    const rows = [...feed.matchAll(/<a class="row[^"]*" href="([^"]*)"/g)].map(([, href]) =>
      href!.replaceAll("&amp;", "&"),
    );
    // An answer is named with its thread: the card shows it, and marks it for a moment.
    expect(rows.slice(0, 3)).toEqual([
      `/a/${page}?thread=${about.id}&answer=${answer.id}`,
      `/a/${page}?comments=1#c-${whole.id}`,
      `/a/${page}?thread=${about.id}`,
    ]);

    const news = (await see("/notifications", guest)).html;
    const [last] = [...news.matchAll(/href="(\/notifications\/\w+\/open)"/g)].map(([, href]) => href!);
    const led = (await see(last!, guest)).to!;
    expect(led).toBe(`/a/${page}?thread=${about.id}&answer=${answer.id}`);
    // Whoever has opened the card has read what was said in its thread, and not yet what else was said.
    const unread = async () => (await see("/notifications", guest)).html.split("row news").length - 1;
    expect(await unread()).toBe(2);
    const shown = card((await see(led, guest)).html);
    expect(await unread()).toBe(1);
    const meant = [...shown.matchAll(/<article class="comment( meant)?"/g)];
    expect(meant.map(([, mark]) => !!mark)).toEqual([false, true]);
    // The card closes without it, and nothing in it is marked for whoever has only opened the thread.
    expect(linkTo(shown, "")).toBe(`/a/${page}`);
    expect(card((await see(`/a/${page}?thread=${about.id}`, guest)).html)).not.toContain("meant");

    // Once the thread is settled it has no card any more: what was said in it is among the comments beside the page,
    // each answer at its own place.
    const then = await json("POST", api, { body: "Then it is fine.", reply_to: about.id });
    await send(`/a/${page}/comments/${about.id}/resolve`);
    const later = partOf((await see(`/activity?project=Harbor`, guest)).html, 'data-region="centre"');
    expect(later).not.toContain(`thread=${about.id}`);
    expect(later.replaceAll("&amp;", "&")).toContain(`href="/a/${page}?comments=1#c-${about.id}"`);
    expect(later.replaceAll("&amp;", "&")).toContain(`href="/a/${page}?comments=1#c-${then.id}"`);
    const [newest] = [...(await see("/notifications", guest)).html.matchAll(/href="(\/notifications\/\w+\/open)"/g)];
    expect((await see(newest![1]!, guest)).to).toBe(`/a/${page}?comments=1#c-${about.id}`);
  });
});
