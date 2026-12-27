import { describe, expect, it } from "@rolltop/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

const PAGE = { "index.html": "<p>The ring holds thirty-two slots.</p>" };

async function threadId(id: string): Promise<string> {
  const res = await signedFetch(await createDevice(), "GET", `/api/v1/artifacts/${id}/comments`);
  const { comments } = (await res.json()) as { comments: { id: string; reply_to: string | null }[] };
  return comments.filter((c) => !c.reply_to).at(-1)!.id;
}

/** The row of a page in a list, and not in what stands beside that. */
const rowOf = (html: string, id: string): string =>
  html.split('data-block="all"')[1]!.split(`href="/a/${id}"`)[1]!.split("</a>")[0]!;

describe("comments", () => {
  it("takes a comment on a passage and a reply, shows them escaped, counts open threads, and settles them", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { title: "Commented" });
    const alice = await sessionCookie("viewer");
    const bob = await sessionCookie("viewer");
    const posted = await browserPost(`/a/${page.body.id}/comments`, alice.cookie, {
      csrf: alice.csrf,
      body: "Is it <b>32</b>?",
      quote: "thirty-two </script> slots",
    });
    expect(posted.status).toBe(303);
    const thread = await threadId(page.body.id);
    expect(
      (
        await browserPost(`/a/${page.body.id}/comments`, bob.cookie, {
          csrf: bob.csrf,
          body: "Yes, 32.",
          reply_to: thread,
        })
      ).status,
    ).toBe(303);

    const html = await (await browserGet(`/a/${page.body.id}?comments=1`, bob.cookie)).text();
    expect(html).toContain("Is it &lt;b&gt;32&lt;/b&gt;?");
    expect(html).toContain("Yes, 32.");
    expect(html).toContain("<q>thirty-two &lt;/script&gt; slots</q>");
    expect(html).not.toContain("thirty-two </script> slots");
    expect(rowOf(await (await browserGet("/pages", bob.cookie)).text(), page.body.id)).toContain("1 comment");

    // Settling: not by someone else, but by the thread's author or the owner.
    expect(
      (
        await browserPost(`/a/${page.body.id}/comments/${thread}/resolve`, bob.cookie, {
          csrf: bob.csrf,
          resolved: "1",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await browserPost(`/a/${page.body.id}/comments/${thread}/resolve`, alice.cookie, {
          csrf: alice.csrf,
          resolved: "1",
        })
      ).status,
    ).toBe(303);
    const list = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${page.body.id}/comments`)).json()) as {
      comments: { id: string; resolved: boolean }[];
    };
    expect(list.comments.find((c) => c.id === thread)!.resolved).toBe(true);
    expect(await (await browserGet("/", bob.cookie)).text()).not.toContain("1 comment");
    // Deleting: the author's own, and the whole thread with its first comment.
    expect(
      (await browserPost(`/a/${page.body.id}/comments/${thread}/delete`, bob.cookie, { csrf: bob.csrf })).status,
    ).toBe(403);
    expect(
      (await browserPost(`/a/${page.body.id}/comments/${thread}/delete`, alice.cookie, { csrf: alice.csrf })).status,
    ).toBe(303);
    const after = (await (await signedFetch(device, "GET", `/api/v1/artifacts/${page.body.id}/comments`)).json()) as {
      comments: unknown[];
    };
    expect(after.comments).toEqual([]);
  });

  it("keeps people outside a members-only project from commenting", async () => {
    const device = await createDevice();
    const page = await publish(device, PAGE, { project: "QuietRoom" });
    const owner = await sessionCookie("root");
    await browserPost("/projects/QuietRoom", owner.cookie, { csrf: owner.csrf, access: "members" });
    const stranger = await sessionCookie("viewer");
    expect(
      (await browserPost(`/a/${page.body.id}/comments`, stranger.cookie, { csrf: stranger.csrf, body: "hi" })).status,
    ).toBe(404);
  });

  it("lets an agent read the threads, reply and settle one", async () => {
    const device = await createDevice("work-laptop");
    const page = await publish(device, PAGE, { title: "Agent replies" });
    const owner = await sessionCookie("root");
    await browserPost(`/a/${page.body.id}/comments`, owner.cookie, {
      csrf: owner.csrf,
      body: "Please say how many slots are usable.",
    });
    const thread = await threadId(page.body.id);
    const reply = await signedJson(device, "POST", `/api/v1/artifacts/${page.body.id}/comments`, {
      body: "Done: 31 of the 32.",
      reply_to: thread,
      quote: "thirty-two slots",
      resolve: true,
    });
    expect(reply.status).toBe(201);
    const { comments } = (await (
      await signedFetch(device, "GET", `/api/v1/artifacts/${page.body.id}/comments`)
    ).json()) as {
      comments: {
        id: string;
        author: string;
        by_agent: boolean;
        resolved: boolean;
        reply_to: string | null;
        quote: string | null;
      }[];
    };
    expect(comments.find((c) => c.id === thread)!.resolved).toBe(true);
    // Only a thread is about a passage.
    const answer = { author: "work-laptop", by_agent: true, quote: null };
    expect(comments.find((c) => c.reply_to === thread)).toMatchObject(answer);
    expect(
      (await signedJson(device, "POST", `/api/v1/artifacts/${page.body.id}/comments`, { body: "x", resolve: true }))
        .status,
    ).toBe(400);
  });

  it("has 1 to 4,000 characters, from people and agents alike", async () => {
    const device = await createDevice();
    const { cookie, csrf } = await sessionCookie("root");
    const { id } = (await publish(device, PAGE)).body;
    for (const [body, forPeople, forAgents] of [
      [" ", 400, 400],
      ["x".repeat(4001), 400, 400],
      ["x".repeat(4000), 303, 201],
    ] as const) {
      expect((await browserPost(`/a/${id}/comments`, cookie, { csrf, body })).status).toBe(forPeople);
      expect((await signedJson(device, "POST", `/api/v1/artifacts/${id}/comments`, { body })).status).toBe(forAgents);
    }
  });

  it("says which of the two it is to whoever has written nothing, or too much, in their language", async () => {
    const { cookie, csrf } = await sessionCookie("root");
    const { id } = (await publish(await createDevice(), PAGE)).body;
    const refused = async (body: string, more = {}) =>
      (await browserPost(`/a/${id}/comments`, cookie, { csrf, body }, undefined, more)).text();
    expect(await refused("   ")).toBe("Write something first.");
    expect(await refused("x".repeat(4001))).toBe("A comment is up to 4000 characters long.");
    expect(await refused("   ", { "accept-language": "ja" })).toBe("何か書いてから送ってください。");
  });

  it("takes a reply only to a thread of the page, not to a reply or on another page", async () => {
    const device = await createDevice();
    const { cookie, csrf } = await sessionCookie("root");
    const [page, other] = [(await publish(device, PAGE)).body.id, (await publish(device, PAGE)).body.id];
    const comment = (id: string, body: object) =>
      signedJson(device, "POST", `/api/v1/artifacts/${id}/comments`, { body: "Hello", ...body });
    const idOf = async (res: Response) => ((await res.json()) as { id: string }).id;
    const reply = await idOf(await comment(page, { reply_to: await idOf(await comment(page, {})) }));
    const elsewhere = await idOf(await comment(other, {}));
    for (const reply_to of [reply, elsewhere]) {
      const agent = await comment(page, { reply_to, resolve: true });
      expect(agent.status).toBe(400);
      expect(await agent.text()).toContain("reply_to is not a thread on this page");
      const person = await browserPost(`/a/${page}/comments`, cookie, { csrf, body: "Hello", reply_to });
      expect(person.status).toBe(400);
      expect(await person.text()).toBe("That thread is not on this page.");
      expect((await browserPost(`/a/${page}/comments/${reply_to}/resolve`, cookie, { csrf })).status).toBe(404);
    }
    expect((await browserPost(`/a/${page}/comments/${elsewhere}/delete`, cookie, { csrf })).status).toBe(404);
    const { results } = await env.DB.prepare("select resolved_at from comments where artifact_id in (?, ?)")
      .bind(page, other)
      .all();
    expect(results).toEqual(Array(3).fill({ resolved_at: null }));
  });

  it("starts a thread for an agent that replies to nothing", async () => {
    const device = await createDevice();
    const path = `/api/v1/artifacts/${(await publish(device, PAGE, { project: "Pier" })).body.id}/comments`;
    const res = await signedJson(device, "POST", path, { body: "Is this still so?", reply_to: "" });
    const { id, url } = (await res.json()) as { id: string; url: string };
    expect(url).toContain(`#c-${id}`);
    expect(await (await signedFetch(device, "GET", path)).json()).toMatchObject({ comments: [{ id, reply_to: null }] });
    // An older version stored the "" as it was, and nobody could settle the thread, nor find it in a list.
    await env.DB.prepare("update comments set reply_to = '' where id = ?").bind(id).run();
    const { cookie, csrf } = await sessionCookie("root");
    const pages = await (await browserGet("/p/Pier/pages", cookie)).text();
    expect(rowOf(pages, new URL(url).pathname.slice("/a/".length))).toContain("1 comment");
    await browserPost(`${new URL(url).pathname}/comments/${id}/resolve`, cookie, { csrf });
    expect(await (await signedFetch(device, "GET", path)).json()).toMatchObject({ comments: [{ id, resolved: true }] });
  });
});
