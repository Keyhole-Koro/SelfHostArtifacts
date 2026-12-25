/** The screen that shows a PDF of a page. What its script does with one is in browser/pdf.test.ts. */
import { describe, expect, it } from "@artifact/testing";
import { SANDBOX_FLAGS } from "../src/render/content.ts";
import { PDFJS_FOLDER, PDFJS_MODULES } from "../src/render/pdf/pdfjs.ts";
import { browserGet, createDevice, frameSrcOf, ORIGIN, publish, ROOT, sessionCookie } from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

/** Asks for files beside the first one of a page that has a PDF. */
async function filesOfPage(): Promise<(path: string) => Promise<Response>> {
  const { body } = await publish(await createDevice(), {
    "index.html": '<a href="files/a.pdf">a</a>',
    "files/a.pdf": "%PDF-1.4\n%%EOF\n",
  });
  const { cookie } = await sessionCookie(ROOT);
  const src = await frameSrcOf(await browserGet(`/a/${body.id}`, cookie));
  return (path) => SELF.fetch(ORIGIN + src.replace(/index\.html$/, path));
}

describe("the PDF screen", () => {
  it("is served beside every page, with PDF.js at one pinned version and its integrity hashes", async () => {
    const file = await filesOfPage();
    const res = await file("!artifact/pdf.html");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    // The import map comes before the script that imports PDF.js, so its hashes apply.
    expect(html.indexOf('<script type="importmap">')).toBeLessThan(html.indexOf('<script src="pdf.js">'));
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)![1]!) as {
      integrity: Record<string, string>;
    };
    expect(PDFJS_FOLDER).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/pdfjs-dist@\d+\.\d+\.\d+\/$/);
    for (const { url, integrity } of Object.values(PDFJS_MODULES)) {
      expect(url.startsWith(PDFJS_FOLDER), url).toBe(true);
      expect(map.integrity[url], url).toBe(integrity);
      expect(integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    }
    const styles = `<link rel="stylesheet" href="${PDFJS_FOLDER}web/pdf_viewer.css" `;
    expect(html.split(styles)[1]).toMatch(/^integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous">/);
  });

  it("runs in the same sandbox, and only it may fetch PDF.js's data from the pinned folder", async () => {
    const file = await filesOfPage();
    const policyOf = async (path: string) => (await file(path)).headers.get("content-security-policy")!;
    const policy = await policyOf("!artifact/pdf.html");
    expect(policy.startsWith(`sandbox ${SANDBOX_FLAGS};`)).toBe(true);
    expect(policy).toContain(`connect-src 'self' ${ORIGIN} ${PDFJS_FOLDER};`);
    // The page itself and its other files keep the plain policy.
    for (const path of ["index.html", "files/a.pdf", "!artifact/pdf.js"])
      expect(await policyOf(path), path).toContain(`connect-src 'self' ${ORIGIN};`);
  });

  it("serves its script, which parses and imports the pinned modules, and its styles", async () => {
    const file = await filesOfPage();
    const script = await file("!artifact/pdf.js");
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await script.text();
    expect(() => new Function(text)).not.toThrow();
    for (const { url } of Object.values(PDFJS_MODULES)) expect(text).toContain(JSON.stringify(url).slice(1, -1));
    const css = await file("!artifact/pdf.css");
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await css.text()).toContain("#container {");
  });
});
