/** What is refused, told in the form that whoever asked can use, and in words that they understand. */
import { beforeAll, describe, expect, it } from "@okiba/testing";
import { Hono } from "hono";
import type { AppEnv } from "../src/core/app.ts";
import { forScript, Refusal } from "../src/core/refusal.ts";
import { inLanguages } from "../src/ui/lang.ts";
import { inTheirWords, refuse } from "../src/ui/refused.ts";
import { browserGet, ORIGIN } from "./support/helpers.ts";
import { begin, guest, issue, owner, page, send, wordsOf } from "./support/project.ts";
import { SELF } from "./support/runtime.ts";

/** What a browser says when somebody follows a link or sends a form, and when a script of ours asks. */
const VISIT = { accept: "text/html,application/xhtml+xml,*/*;q=0.8", "sec-fetch-dest": "document" };
const SCRIPT = { accept: "text/html", "sec-fetch-dest": "empty" };
const JAPANESE = { "accept-language": "ja" };

describe("a refusal", () => {
  const app = new Hono<AppEnv>();
  const no = () => {
    throw new Refusal(409, "taken", "Someone has it. Pick another.", { by: "Robin" });
  };
  const theirs = new Hono<AppEnv>();
  theirs.onError(
    inTheirWords<{ by: string }>(
      inLanguages({
        en: { taken: ({ by }) => `${by} has it. Pick another.` },
        ja: { taken: ({ by }) => `${by} さんが使っています。` },
      }),
    ),
  );
  theirs.get("/thing", no);
  theirs.get("/fault", () => {
    throw new Error("the disk is full");
  });
  app.onError((error, c) => refuse(c, error instanceof Refusal ? error : new Refusal(500, "internal", "It failed.")));
  app.get("/api/v1/thing", no);
  app.post("/thing", forScript, no);
  app.get("/thing", no);
  app.route("/their", theirs);

  it("tells a program its code, and how to go on, whatever language it says", async () => {
    const answer = await app.request("/api/v1/thing", { headers: { ...VISIT, ...JAPANESE } });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({
      error: { code: "taken", message: "Someone has it. Pick another." },
      by: "Robin",
    });
  });

  it("tells a script of our pages what to show", async () => {
    const answer = await app.request("/thing", { method: "POST" });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: "Someone has it. Pick another.", by: "Robin" });
    expect(answer.headers.get("x-refused")).toBe("taken");
  });

  it("tells everybody else in plain text", async () => {
    const answer = await app.request("/thing", { headers: VISIT }); // not one of our own pages
    expect(answer.status).toBe(409);
    expect(answer.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await answer.text()).toBe("Someone has it. Pick another.");
  });

  it("reads as the part of the site says it, in the reader's language", async () => {
    const says = async (path: string, headers = {}) => (await app.request(path, { headers })).text();
    expect(await says("/their/thing")).toBe("Robin has it. Pick another.");
    expect(await says("/their/thing", JAPANESE)).toBe("Robin さんが使っています。");
    expect(await says("/their/fault")).toBe("The site failed at this. Try again in a moment.");
  });
});

describe("a page that is refused", () => {
  beforeAll(async () => {
    await begin();
    await page("Harbor", "Tide tables");
  });

  /** The status, the words of the screen, and where it leads. */
  async function screen(path: string, who?: { cookie: string }, headers: Record<string, string> = JAPANESE) {
    const answer = await browserGet(path, who?.cookie, { ...VISIT, ...headers });
    return {
      status: answer.status,
      ...drawn(await answer.text()),
      policy: answer.headers.get("content-security-policy"),
    };
  }
  const drawn = (html: string) => ({
    title: /<title>(.*?)<\/title>/.exec(html)?.[1],
    words: wordsOf(html.slice(html.indexOf("<section"), html.indexOf("</section>"))),
    ways: [...html.matchAll(/<a class="btn[^"]*" href="([^"]*)"/g)].map(([, href]) => href),
  });

  it("is a screen that says so, and leads on", async () => {
    const nowhere = await screen("/nowhere", owner);
    expect(nowhere).toMatchObject({
      status: 404,
      title: `見つかりません – ${new URL(ORIGIN).host}`,
      words: "見つかりません もうないか、あなたには公開されていません。 ホーム 検索",
      ways: ["/", "/search"],
    });
    expect(nowhere.policy).toContain("default-src 'self'");
    expect(await screen("/a/0000000000000000", guest, {})).toMatchObject({ status: 404, ways: ["/", "/search"] });
    expect(await screen("/settings/people", guest)).toMatchObject({
      status: 403,
      words: "開けません サイトのオーナーだけが開けます。 ホーム 検索",
    });
    expect(await screen("/p/Nowhere", owner, {})).toMatchObject({ status: 404 });
  });

  it("says what is not there, when a form was about something that is gone", async () => {
    const id = await page("Harbor", "Berths");
    const says = async (path: string, headers = {}) => {
      const { status, text } = await send(path, { project: "Harbor" }, owner, headers);
      return [status, text];
    };
    const noPage = [404, "There is no such page. It may be in the trash, or not open to you."];
    for (const what of ["share", "share/off", "project", "edit"])
      expect(await says(`/a/0123456789abcdef/${what}`), what).toEqual(noPage);
    for (const what of ["resolve", "delete"])
      expect(await says(`/a/${id}/comments/gone/${what}`), what).toEqual([404, "There is no such comment (any more)."]);
    expect(await says(`/a/${id}/comments/gone/delete`, JAPANESE)).toEqual([404, "このコメントは、もうありません。"]);
    expect(await says("/projects/Nowhere")).toEqual([
      404,
      "There is no project Nowhere. One begins with its first page or issue.",
    ]);
  });

  it("leads back to the page with the form, and never to another site", async () => {
    const from = async (referer: string) => {
      const answer = await SELF.fetch(`${ORIGIN}/issues/new`, {
        method: "POST",
        redirect: "manual",
        headers: { ...VISIT, ...JAPANESE, cookie: owner.cookie, origin: ORIGIN, referer },
        body: new URLSearchParams({ csrf: "of an older session", title: "Mend the net" }),
      });
      return { status: answer.status, ...drawn(await answer.text()) };
    };
    expect(await from(`${ORIGIN}/issues/new?project=Harbor`)).toMatchObject({
      status: 403,
      words: "できませんでした ページが古くなっています。読み込み直してください。 前の画面に戻る",
      ways: ["/issues/new?project=Harbor"],
    });
    expect((await from("https://elsewhere.example/issues/new")).ways).toEqual(["/"]);
    expect((await from(`${ORIGIN}.elsewhere.example/`)).ways).toEqual(["/"]);
  });

  it("leads to the issue that it is about", async () => {
    const key = await issue("Harbor", "Which rope?", { key: "HAR", state: "canceled" });
    const answer = await SELF.fetch(`${ORIGIN}/issues/${key}/comments`, {
      method: "POST",
      headers: { ...VISIT, cookie: owner.cookie, origin: ORIGIN, referer: `${ORIGIN}/p/Harbor` },
      body: new URLSearchParams({ csrf: owner.csrf, decides: "1", body: "Steel" }),
    });
    expect(drawn(await answer.text())).toMatchObject({
      words: `That did not work ${key} is closed: Canceled. To answer, open it again first. Back to the page before Show it`,
      ways: ["/p/Harbor", `/issues/${key}`],
    });
  });

  it("is only its words for a script of ours", async () => {
    const answer = await browserGet("/nowhere", owner.cookie, { ...SCRIPT, ...JAPANESE });
    expect(answer.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await answer.text()).toBe("もうないか、あなたには公開されていません。");
  });
});
