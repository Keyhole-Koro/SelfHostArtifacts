/**
 * What the site answers for papers: the files of a page in one, what the screen of a page has for them, and their
 * scripts. The screen for a PDF is in pdf.test.ts, what is open in papers.test.ts, and where it goes in
 * papers-layout.test.ts.
 */
import { describe, expect, it } from "@artifact/testing";
import packageJson from "../package.json";
import { SANDBOX_FLAGS } from "../src/render/content.ts";
import {
  browserGet,
  browserPost,
  claimsOf,
  createDevice,
  ORIGIN,
  publish,
  ROOT,
  sessionCookie,
  tokenOf,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

/** A page with a PDF beside it. */
async function pageWithPdf() {
  const device = await createDevice();
  const { body } = await publish(device, {
    "index.html": '<a href="files/a.pdf">a</a>',
    "files/a.pdf": "%PDF-1.4\n%%EOF\n",
  });
  return { id: body.id as string, owner: await sessionCookie(ROOT) };
}

describe("a page in the paper", () => {
  /** Asks for another ten minutes of a content URL's lease, as the paper's script does. */
  const renew = (id: string, who: { cookie: string; csrf: string }, token: string) =>
    SELF.fetch(`${ORIGIN}/a/${id}/lease`, {
      method: "POST",
      headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf, "content-type": "application/json" },
      body: JSON.stringify({ token }),
      redirect: "manual",
    });

  it("gets a content URL with a lease that the screen can renew, and the page's title", async () => {
    const { id, owner } = await pageWithPdf();
    const plain = (await (await browserGet(`/a/${id}/token`, owner.cookie)).json()) as { src: string; title: string };
    expect(claimsOf(plain.src).l).toBeUndefined(); // the source editor's, as before
    expect(plain.title).toBe("Test page");
    const leased = (await (await browserGet(`/a/${id}/token?lease=1`, owner.cookie)).json()) as {
      src: string;
      exp: number;
      title: string;
      version: number;
    };
    expect(claimsOf(leased.src)).toMatchObject({
      a: id,
      v: 1,
      u: owner.userId,
      l: expect.stringMatching(/^[0-9a-z]{16}$/),
    });
    expect(leased.title).toBe("Test page");
    expect(leased.version).toBe(1);
    const res = await renew(id, owner, tokenOf(leased.src));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { exp: number }).exp).toBeGreaterThanOrEqual(leased.exp);
    // Only the person it was made for renews it.
    expect((await renew(id, await sessionCookie(ROOT), tokenOf(leased.src))).status).toBe(400);
  });

  it("is not given for a page the person may not see", async () => {
    const owner = await sessionCookie(ROOT);
    const outsider = await sessionCookie("viewer");
    const hidden = (
      await publish(
        await createDevice(),
        { "index.html": "<p>members only</p>" },
        { project: "Closed paper", title: "Closed" },
      )
    ).body.id as string;
    await browserPost("/projects/Closed%20paper", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect((await browserGet(`/a/${hidden}/token?lease=1`, outsider.cookie)).status).toBe(404);
    expect((await browserGet(`/a/${hidden}/token?lease=1`, owner.cookie)).status).toBe(200);
    expect((await browserGet("/a/zzzzzzzzzzzzzzzz/token?lease=1", owner.cookie)).status).toBe(404);
  });
});

describe("the paper's download button", () => {
  it("makes a short-lived content URL for a PDF of the page when it is followed", async () => {
    const { id, owner } = await pageWithPdf();
    const res = await browserGet(`/a/${id}/file?v=1&path=${encodeURIComponent("files/a.pdf")}`, owner.cookie);
    expect(res.status).toBe(302);
    const to = res.headers.get("location")!;
    expect(to).toMatch(/^\/c\/[^/]+\/files\/a\.pdf$/);
    // No lease: it runs out in ten minutes, whoever has it.
    expect(claimsOf(to)).toMatchObject({ a: id, v: 1, u: owner.userId });
    expect(claimsOf(to).l).toBeUndefined();
    expect((await SELF.fetch(`${ORIGIN}${to}`)).headers.get("content-type")).toBe("application/pdf");
  });

  it("gives nothing but the page's own PDFs, and only to people who may see the page", async () => {
    const { id, owner } = await pageWithPdf();
    for (const path of ["index.html", "files/nothing.pdf", "../files/a.pdf", "files/../files/a.pdf", ""]) {
      expect((await browserGet(`/a/${id}/file?path=${encodeURIComponent(path)}`, owner.cookie)).status, path).toBe(404);
    }
    expect((await browserGet(`/a/${id}/file?v=9&path=files%2Fa.pdf`, owner.cookie)).status).toBe(404);
    // Signed out: to sign in, not to the file.
    expect((await browserGet(`/a/${id}/file?path=files%2Fa.pdf`)).headers.get("location") ?? "").not.toMatch(/^\/c\//);
    const outsider = await sessionCookie("viewer");
    const hidden = (
      await publish(
        await createDevice(),
        { "index.html": "x", "a.pdf": "%PDF-1.4\n" },
        { project: "Closed download", title: "Closed" },
      )
    ).body.id as string;
    await browserPost("/projects/Closed%20download", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect((await browserGet(`/a/${hidden}/file?path=a.pdf`, outsider.cookie)).status).toBe(404);
  });
});

describe("papers on the screen of a page", () => {
  it("have what each one is made of in a template, in the reader's language", async () => {
    const { id, owner } = await pageWithPdf();
    const template = async (language: string) => {
      const html = await (await browserGet(`/a/${id}`, owner.cookie, { "accept-language": language })).text();
      const [, inner = "", rest = ""] = /<template data-paper>([\s\S]*?)<\/template>([\s\S]*)/.exec(html) ?? [];
      expect(rest).not.toContain("pp-"); // none is there before something opens
      return inner;
    };
    const paper = await template("en");
    // The frame in it may do what the page's own may, and is empty until something opens there.
    expect(paper).toContain(`<iframe class="pp-frame" sandbox="${SANDBOX_FLAGS}" title="Paper"></iframe>`);
    // The buttons say what they do, not only show a sign.
    const words = (html: string) => [...html.matchAll(/<span class="pp-word">([^<]*)</g)].map(([, word]) => word);
    expect(words(paper)).toEqual(["Go to page", "Download", "Float", "Put back"]);
    expect(paper).toContain('aria-label="Close"');
    expect(words(await template("ja"))).toEqual(["このページへ", "保存", "浮かせる", "戻す"]);
  });

  it("are laid out as the reader picks it among what is known of the page", async () => {
    const { id, owner } = await pageWithPdf();
    const html = await (await browserGet(`/a/${id}?about=1`, owner.cookie)).text();
    const layouts = [...html.matchAll(/<input type="radio" name="paper-layout" value="(\w+)"( checked)?/g)];
    expect(layouts.map(([, name, isOn]) => [name, !!isOn])).toEqual([
      ["simple", true],
      ["pip", false],
    ]);
  });

  it("take paper-in-paper's layout from a script of its own, which only those who pick it load", async () => {
    const { id, owner } = await pageWithPdf();
    const html = await (await browserGet(`/a/${id}`, owner.cookie)).text();
    const [, address = "none"] = /data-engine="([^"]+)"/.exec(html) ?? [];
    expect(address).toMatch(/^\/assets\/paper-pip\.js\?[0-9a-f]{8}$/);
    expect(html).not.toContain(`<script src="${address}"`);
    const res = await browserGet(address);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(() => new Function(text)).not.toThrow();
    // The library that is in it may be passed on with its licence.
    const name = "@keyhole-koro/paper-in-paper";
    const version = packageJson.devDependencies[name];
    expect(text).toContain(`/*! ${name} ${version} | MIT License | Copyright (c) 2026 Keyhole-Koro */`);
  });
});
