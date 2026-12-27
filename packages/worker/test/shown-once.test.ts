/**
 * Links of which the site keeps only a hash: an invite, and the one that signs a phone in. The screen that shows one has
 * an address of its own, so that it is still there when the browser loads the screen anew or comes back to it.
 */
import { describe, expect, it } from "@rolltop/testing";
import { browserGet, browserPost, followLink, sessionCookie } from "./support/helpers.ts";
import { wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Session = Awaited<ReturnType<typeof sessionCookie>>;

/** Sends the form, and says where its answer leads. */
async function made(form: string, who: Session): Promise<string> {
  const answer = await browserPost(form, who.cookie, { csrf: who.csrf });
  expect(answer.status).toBe(303);
  return answer.headers.get("location")!;
}
const read = async (path: string, who: Session, more: Record<string, string> = {}) => {
  const answer = await browserGet(path, who.cookie, more);
  const html = await answer.text();
  return { status: answer.status, html, says: wordsOf(html.slice(html.indexOf("<main"))) };
};
const INVITE = /\/invite\/([A-Za-z0-9_-]+)/;
const SIGNS_IN = /\/auth\/link\/([A-Za-z0-9_-]+)/;

describe("a new invite link", () => {
  it("is shown again at the address of its screen, to the browser that made it", async () => {
    const owner = await sessionCookie("root");
    const at = await made("/settings/invites", owner);
    expect(at).toMatch(/^\/settings\/invites\/[A-Za-z0-9_-]{60,}$/);
    const first = await read(at, owner);
    const [link, token] = INVITE.exec(first.html)!;
    // The address tells nothing to whoever has only that.
    expect(at).not.toContain(token);
    expect((await read(at, owner)).html).toContain(link);
    expect((await browserGet(link)).status).toBe(200);
    expect(first.says).toContain("It stays on this screen");
  });

  it("is shown to nobody else, and not in another browser of the owner", async () => {
    const owner = await sessionCookie("root");
    const at = await made("/settings/invites", owner);
    const elsewhere = await read(at, await sessionCookie({ userId: owner.userId }));
    expect(elsewhere.status).toBe(200);
    expect(elsewhere.html).not.toMatch(INVITE);
    expect(elsewhere.says).toContain("This link cannot be shown any more");
    expect((await read(at, await sessionCookie("viewer"))).status).toBe(403);
    expect((await browserGet(at)).headers.get("location")).toMatch(/^\/auth\/login/);
  });

  it("is gone from its screen when it was used, cancelled or has run out, and the screen says what to do", async () => {
    const owner = await sessionCookie("root");
    for (const end of [
      () => env.DB.prepare("update invites set used_at = ?").bind(new Date().toISOString()).run(),
      () =>
        env.DB.prepare("update invites set expires_at = ?")
          .bind(new Date(Date.now() - 1000).toISOString())
          .run(),
      async () => {
        const [, cancel] = /action="(\/settings\/invites\/[0-9a-f]{64}\/revoke)"/.exec(
          (await read("/settings/people", owner)).html,
        )!;
        await browserPost(cancel!, owner.cookie, { csrf: owner.csrf });
      },
    ]) {
      const at = await made("/settings/invites", owner);
      expect((await read(at, owner)).html).toMatch(INVITE);
      await end();
      const gone = await read(at, owner);
      expect(gone.html).not.toMatch(INVITE);
      expect(gone.says).toContain("If you still need one, create a new link.");
      expect(gone.html).toContain('<form method="post" action="/settings/invites">');
    }
  });

  it("has no screen at an address that names none: that one says so, in both languages", async () => {
    const owner = await sessionCookie("root");
    for (const at of ["/settings/invites", "/settings/invites/nothing", `/settings/invites/${"A".repeat(95)}`]) {
      const screen = await read(at, owner);
      expect(screen.status).toBe(200);
      expect(screen.says).toContain("This link cannot be shown any more");
      expect(screen.html).toContain('href="/settings/people"');
    }
    const japanese = await read("/settings/invites", owner, { "accept-language": "ja" });
    expect(japanese.says).toContain("このリンクは、もう表示できません");
  });
});

describe("the code that signs a phone in", () => {
  it("is shown again at the address of its screen while it works, and signs in once", async () => {
    const mika = await sessionCookie("viewer");
    const at = await made("/account/phone-link", mika);
    expect(at).toMatch(/^\/account\/phone-link\/[A-Za-z0-9_-]{60,}$/);
    const first = await read(at, mika);
    expect(first.html).toContain("<svg");
    const [link, token] = SIGNS_IN.exec(first.html)!;
    expect(at).not.toContain(token);
    const again = await read(at, mika);
    expect(again.html).toContain(link);
    expect(again.html).toContain("<svg");
    expect((await followLink(link)).status).toBe(200);
    // It has signed the phone in: the screen offers another one, and shows this one no more.
    const used = await read(at, mika);
    expect(used.html).not.toMatch(SIGNS_IN);
    expect(used.html).not.toContain('class="qr"');
    expect(used.says).toContain("This code does not work any more");
    expect(used.html).toContain('<form method="post" action="/account/phone-link">');
  });

  it("is gone from its screen when its two minutes are over", async () => {
    const mika = await sessionCookie("viewer");
    const at = await made("/account/phone-link", mika);
    await env.DB.prepare("update login_links set expires_at = ?")
      .bind(new Date(Date.now() - 1000).toISOString())
      .run();
    const late = await read(at, mika);
    expect(late.html).not.toMatch(SIGNS_IN);
    expect(late.says).toContain("A code works once, within 2 minutes");
  });

  it("tells its open screen in a word whether it still works, and no other session more than that it is over", async () => {
    const mika = await sessionCookie("viewer");
    const at = await made("/account/phone-link", mika);
    const first = await read(at, mika);
    expect(first.html).toContain(`data-pulse="works" data-pulse-at="${at}/pulse"`);
    const word = async (who: Session) => (await browserGet(`${at}/pulse`, who.cookie)).json();
    expect(await word(mika)).toEqual({ pulse: "works" });
    expect(await word(await sessionCookie({ userId: mika.userId }))).toEqual({ pulse: "over" });
    await followLink(SIGNS_IN.exec(first.html)![0]);
    expect(await word(mika)).toEqual({ pulse: "over" });
    // The screen that says so asks no more.
    expect((await read(at, mika)).html).not.toContain("data-pulse");
  });

  it("is shown to no other session, and its old address says that a code is shown where it was made", async () => {
    const mika = await sessionCookie("viewer");
    const at = await made("/account/phone-link", mika);
    for (const other of [await sessionCookie({ userId: mika.userId }), await sessionCookie("root")]) {
      const theirs = await read(at, other);
      expect(theirs.status).toBe(200);
      expect(theirs.html).not.toMatch(SIGNS_IN);
    }
    const bare = await read("/account/phone-link", mika);
    expect(bare.status).toBe(200);
    expect(bare.says).toContain("This code does not work any more");
    const japanese = await read("/account/phone-link", mika, { "accept-language": "ja" });
    expect(japanese.says).toContain("このコードは、もう使えません");
  });
});
