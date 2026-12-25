/**
 * What the site answers for papers: the files of a page in one, the PDF screen, what the viewer has for them, and their
 * scripts. What is open is in papers.test.ts, and where it goes in papers-layout.test.ts.
 */
import { describe, expect, it } from "@artifact/testing";
import packageJson from "../package.json";
import { SANDBOX_FLAGS } from "../src/render/content.ts";
import { PDF_JS, PDFJS_MODULES, PDFJS_VERSION } from "../src/render/pdf.ts";
import {
  browserGet,
  browserPost,
  claimsOf,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publish,
  ROOT,
  sessionCookie,
  tokenOf,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

const PDFJS_FOLDER = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/`;

/** A page with a PDF beside it, and the viewer's frame URL for it. */
async function pageWithPdf() {
  const device = await createDevice();
  const { body } = await publish(device, {
    "index.html": '<a href="files/a.pdf">a</a>',
    "files/a.pdf": "%PDF-1.4\n%%EOF\n",
  });
  const owner = await sessionCookie(ROOT);
  const viewer = await browserGet(`/a/${body.id}`, owner.cookie);
  const html = await viewer.clone().text();
  const src = await frameSrcOf(viewer);
  return { id: body.id as string, owner, html, src, base: `/c/${tokenOf(src)}/` };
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

  it("gets a content URL with a lease the viewer can renew, and the page's title", async () => {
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

describe("the PDF screen", () => {
  it("is served beside every page, with PDF.js at one pinned version and its integrity hashes", async () => {
    const { src } = await pageWithPdf();
    const res = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.html")}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    // The import map comes before the script that imports PDF.js, so its hashes apply.
    expect(html.indexOf('<script type="importmap">')).toBeLessThan(html.indexOf('<script src="pdf.js">'));
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)![1]!) as {
      integrity: Record<string, string>;
    };
    for (const m of Object.values(PDFJS_MODULES)) {
      expect(m.url.startsWith(PDFJS_FOLDER), m.url).toBe(true);
      expect(map.integrity[m.url], m.url).toBe(m.integrity);
      expect(m.integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    }
    expect(html).toMatch(
      new RegExp(
        `<link rel="stylesheet" href="${PDFJS_FOLDER.replaceAll(".", "\\.")}web/pdf_viewer\\.css" integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous">`,
      ),
    );
  });

  it("runs in the same sandbox, and only it may fetch PDF.js's data from the pinned folder", async () => {
    const { src } = await pageWithPdf();
    const screen = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.html")}`);
    const csp = screen.headers.get("content-security-policy")!;
    expect(csp.startsWith(`sandbox ${SANDBOX_FLAGS};`)).toBe(true);
    expect(csp).toContain(`connect-src 'self' ${ORIGIN} ${PDFJS_FOLDER};`);
    // The page itself and its other files keep the plain policy.
    for (const path of ["index.html", "files/a.pdf", "!artifact/pdf.js"]) {
      const other = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, path)}`);
      expect(other.status, path).toBe(200);
      expect(other.headers.get("content-security-policy"), path).toContain(`connect-src 'self' ${ORIGIN};`);
    }
  });

  it("serves its script, which parses and imports the pinned modules, and its styles", async () => {
    const { src } = await pageWithPdf();
    const js = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.js")}`);
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await js.text();
    expect(text).toBe(PDF_JS);
    expect(() => new Function(text)).not.toThrow();
    for (const m of Object.values(PDFJS_MODULES)) expect(text).toContain(JSON.stringify(m.url).slice(1, -1));
    const css = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.css")}`);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await css.text()).toContain(".container {");
  });
});

describe("the paper in the viewer", () => {
  it("has the papers' parts in the frame's area, for the frame's own files", async () => {
    const { html, base, owner } = await pageWithPdf();
    expect(html).toContain('<script src="/assets/paper.js" defer=""></script>');
    expect(html).toMatch(/<div id="frame-area" class="frame-area" [^>]*><iframe id="frame" /);
    // The papers' files are the frame's: the same token, which the viewer keeps renewing.
    expect(html).toContain(`data-base="${base}"`);
    // For renewing the lease of another page shown in a paper.
    expect(html).toContain(`data-csrf="${owner.csrf}"`);
    // Which page and version the frame shows, for the download button.
    expect(html).toMatch(/data-id="[0-9a-z]{16}" data-version="1"/);
    for (const id of ["paper-template", "paper-ghost", "paper-zone", "paper-marker", "paper-tip"])
      expect(html, id).toContain(`id="${id}"`);
    // A paper's frame has the same sandbox, and is empty until the script opens something in it.
    expect(html).toMatch(new RegExp(`<iframe class="pp-frame" sandbox="${SANDBOX_FLAGS}" title="[^"]+"></iframe>`));
    for (const part of ["pp-kind", "pp-open", "pp-download", "pp-float", "pp-close", "pp-note"])
      expect(html, part).toMatch(new RegExp(`class="([^"]* )?${part}[ "]`));
    // The buttons say what they do, not only show an icon.
    for (const word of ["Go to page", "Download", "Float", "Close", "Opens here", "Put back"])
      expect(html, word).toContain(word);
  });

  it("lets the reader pick how papers are arranged, in the page's menu", async () => {
    const { html } = await pageWithPdf();
    expect(html).toContain('<input type="radio" name="paper-layout" value="simple"/>');
    expect(html).toContain('<input type="radio" name="paper-layout" value="pip"/>');
  });

  it("serves paper-in-paper's layout as a script of its own, which parses", async () => {
    const res = await SELF.fetch(`${ORIGIN}/assets/paper-pip.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(() => new Function(text)).not.toThrow();
    // The library that is in it may be passed on with its licence.
    const name = "@keyhole-koro/paper-in-paper";
    const version = packageJson.devDependencies[name];
    expect(text).toContain(`/*! ${name} ${version} | MIT License | Copyright (c) 2026 Keyhole-Koro */`);
  });

  it("serves the paper's script, which parses", async () => {
    const res = await SELF.fetch(`${ORIGIN}/assets/paper.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(() => new Function(text)).not.toThrow();
    expect(text).toContain('"/assets/paper-pip.js"'); // which it loads only when the reader picks that layout
  });

  it("is asked for by the page's link script, which parses", async () => {
    const { src } = await pageWithPdf();
    const nav = await (await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/nav.js")}`)).text();
    expect(nav).toContain('type: "artifact:paper"');
    expect(nav).toContain("function pdfOfLink(");
    for (const type of [
      "artifact:carry",
      "artifact:carry-move",
      "artifact:carry-drop",
      "artifact:carry-cancel",
      "artifact:carry-off",
      "artifact:touch",
    ])
      expect(nav, type).toContain(`"${type}"`);
    // Links are read as the browser reads them, <base href> included.
    expect(nav).toContain("document.baseURI");
    expect(nav).not.toContain("location.href); }");
    expect(() => new Function(nav)).not.toThrow();
  });
});
