import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { SANDBOX_FLAGS } from "../src/content.ts";
import { PDFJS_MODULES, PDFJS_VERSION, PDF_JS } from "../src/pdf.ts";
import { PDF_LINK_CORE } from "../src/routes/content.ts";
import { PAPER_CORE, PAPER_JS } from "../src/ui/paper-client.ts";
import { ORIGIN, ROOT, browserGet, browserPost, claimsOf, createDevice, frameSrcOf, publish, sessionCookie, tokenOf } from "./helpers.ts";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Core {
  pdfFileOf(value: unknown): string;
  pdfOfLink(url: URL, host: string, base: string): string;
  pdfPageOf(url: URL): number;
  dockSide(x: number, width: number): string;
  clampShare(value: unknown): number;
  floatBox(width: number, height: number): Box;
  keepInside(box: Box, width: number, height: number): Box;
}
const core = new Function(`${PAPER_CORE}\n${PDF_LINK_CORE}\nreturn { pdfFileOf, pdfOfLink, pdfPageOf, dockSide, clampShare, floatBox, keepInside };`)() as Core;
const PDFJS_FOLDER = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/`;

/** A page with a PDF beside it, and the viewer's frame URL for it. */
async function pageWithPdf() {
  const device = await createDevice();
  const { body } = await publish(device, { "index.html": '<a href="files/a.pdf">a</a>', "files/a.pdf": "%PDF-1.4\n%%EOF\n" });
  const owner = await sessionCookie(ROOT);
  const viewer = await browserGet(`/a/${body.id}`, owner.cookie);
  const html = await viewer.clone().text();
  const src = await frameSrcOf(viewer);
  return { id: body.id as string, owner, html, src, base: `/c/${tokenOf(src)}/` };
}

describe("which PDF a link or a #file= names", () => {
  it("takes a relative path to a .pdf of the page", () => {
    for (const ok of ["a.pdf", "files/form8.pdf", "A/B/REPORT.PDF", "form 3 a+b.pdf", "x~y@z-1_2.pdf"]) expect(core.pdfFileOf(ok), ok).toBe(ok);
  });

  it("refuses anything that is not one of the page's own PDFs", () => {
    const refused: unknown[] = [
      "",
      "a.html",
      "a.pdf.html",
      "/files/a.pdf",
      "!artifact/a.pdf",
      "../a.pdf",
      "files/../a.pdf",
      "./a.pdf",
      "files//a.pdf",
      "files/",
      "a.pdf?x=1",
      "a.pdf#page=2",
      "a\\b.pdf",
      "a\nb.pdf",
      `${"x".repeat(509)}.pdf`,
      42,
      null,
      undefined,
      { file: "a.pdf" },
    ];
    for (const bad of refused) expect(core.pdfFileOf(bad), JSON.stringify(bad)).toBe("");
  });

  it("finds the file a link points to under the page's token", () => {
    const at = (href: string) => core.pdfOfLink(new URL(href, "https://artifacts.example/c/tok/index.html"), "artifacts.example", "/c/tok/");
    expect(at("files/a.pdf")).toBe("files/a.pdf");
    expect(at("/c/tok/files/a.pdf?download=0")).toBe("files/a.pdf");
    expect(at("files/form%203%20a%2Bb.pdf")).toBe("files/form 3 a+b.pdf");
    expect(at("FILES/A.PDF")).toBe("FILES/A.PDF");
    expect(at("files/a.html")).toBe("");
    expect(at("/c/other-token/a.pdf")).toBe("");
    expect(at("/a/abcdefghijklmnop")).toBe("");
    expect(at("!artifact/x.pdf")).toBe("");
    expect(at("https://elsewhere.example/c/tok/a.pdf")).toBe("");
    expect(at("files/a%E0%A4%A.pdf")).toBe(""); // not a valid escape
  });

  it("reads the page a PDF link asks for, as PDF viewers do (#page=N)", () => {
    const page = (href: string) => core.pdfPageOf(new URL(href, "https://artifacts.example/c/tok/index.html"));
    expect(page("a.pdf#page=12")).toBe(12);
    expect(page("a.pdf#zoom=100&page=3")).toBe(3);
    for (const none of ["a.pdf", "a.pdf#page=0", "a.pdf#page=-2", "a.pdf#page=abc", "a.pdf#page=1.5", "a.pdf#page=100000", "a.pdf#12"]) expect(page(none), none).toBe(0);
  });
});

describe("docking the paper", () => {
  it("docks within an edge's width of either side", () => {
    expect(core.dockSide(10, 1000)).toBe("left");
    expect(core.dockSide(990, 1000)).toBe("right");
    expect(core.dockSide(500, 1000)).toBe("");
    // The edge is 8% of the width, at least 48px and at most 120px.
    expect(core.dockSide(48, 300)).toBe("left");
    expect(core.dockSide(60, 300)).toBe("");
    expect(core.dockSide(120, 2400)).toBe("left");
    expect(core.dockSide(130, 2400)).toBe("");
  });

  it("keeps the docked paper's share of the width between a fifth and four fifths", () => {
    expect(core.clampShare(0.1)).toBe(0.2);
    expect(core.clampShare(0.95)).toBe(0.8);
    expect(core.clampShare("0.6")).toBe(0.6);
    // The line dragged past the area's edge stops at the end, not back at the start.
    for (const past of [0, -0.3, -1]) expect(core.clampShare(past), String(past)).toBe(0.2);
    expect(core.clampShare(1.4)).toBe(0.8);
    // Nothing stored yet, or something else: the usual share.
    for (const missing of [undefined, null, "", "wide", Number.NaN]) expect(core.clampShare(missing), String(missing)).toBe(0.45);
  });

  it("floats on the right, inside the page's area, at any size of it", () => {
    expect(core.floatBox(1000, 800)).toEqual({ left: 564, top: 16, width: 420, height: 768 });
    for (const [w, h] of [[1280, 860], [700, 500], [360, 300], [200, 150]] as const) {
      const box = core.floatBox(w, h);
      expect(box.left, `${w}x${h}`).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(w);
      expect(box.top + box.height).toBeLessThanOrEqual(h);
    }
  });

  it("pulls a paper moved or sized past the area back inside it", () => {
    expect(core.keepInside({ left: 900, top: 700, width: 400, height: 300 }, 1000, 800)).toEqual({ left: 600, top: 500, width: 400, height: 300 });
    expect(core.keepInside({ left: -50, top: -20, width: 400, height: 300 }, 1000, 800)).toEqual({ left: 0, top: 0, width: 400, height: 300 });
    expect(core.keepInside({ left: 10, top: 10, width: 5000, height: 5000 }, 1000, 800)).toEqual({ left: 0, top: 0, width: 1000, height: 800 });
    expect(core.keepInside({ left: 10, top: 10, width: 20, height: 20 }, 1000, 800)).toEqual({ left: 10, top: 10, width: 160, height: 120 });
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
    const hidden = (await publish(await createDevice(), { "index.html": "x", "a.pdf": "%PDF-1.4\n" }, { project: "Closed download", title: "Closed" })).body.id as string;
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
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)![1]!) as { integrity: Record<string, string> };
    for (const m of Object.values(PDFJS_MODULES)) {
      expect(m.url.startsWith(PDFJS_FOLDER), m.url).toBe(true);
      expect(map.integrity[m.url], m.url).toBe(m.integrity);
      expect(m.integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    }
    expect(html).toMatch(new RegExp(`<link rel="stylesheet" href="${PDFJS_FOLDER.replaceAll(".", "\\.")}web/pdf_viewer\\.css" integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous">`));
  });

  it("runs in the same sandbox, and only it may fetch PDF.js's data from the pinned folder", async () => {
    const { src } = await pageWithPdf();
    const screen = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.html")}`);
    const csp = screen.headers.get("content-security-policy")!;
    expect(csp.startsWith(`sandbox ${SANDBOX_FLAGS};`)).toBe(true);
    expect(csp).toContain(`connect-src 'self' ${PDFJS_FOLDER};`);
    // The page itself and its other files keep the plain policy.
    for (const path of ["index.html", "files/a.pdf", "!artifact/pdf.js"]) {
      const other = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, path)}`);
      expect(other.status, path).toBe(200);
      expect(other.headers.get("content-security-policy"), path).toContain("connect-src 'self';");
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
  it("has the paper beside the frame, for the frame's own files", async () => {
    const { html, base } = await pageWithPdf();
    // Which page and version the frame shows, for the download button.
    expect(html).toMatch(/data-id="[0-9a-z]{16}" data-version="1"/);
    expect(html).toContain('<script src="/assets/paper.js" defer=""></script>');
    expect(html).toMatch(/<div id="frame-area" class="frame-area"><iframe id="frame" /);
    // The paper's files are the frame's: the same token, which the viewer keeps renewing.
    expect(html).toContain(`data-base="${base}"`);
    // A second frame with the same sandbox, empty until a PDF is opened.
    expect(html).toMatch(new RegExp(`<iframe id="paper-frame" sandbox="${SANDBOX_FLAGS}" title="[^"]+"></iframe>`));
    expect(html).toMatch(/<section id="paper" class="paper"[^>]* hidden=""/);
  });

  it("serves the paper's script, which parses", async () => {
    const res = await SELF.fetch(`${ORIGIN}/assets/paper.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(text).toBe(PAPER_JS);
    expect(() => new Function(text)).not.toThrow();
  });

  it("is asked for by the page's link script, which parses", async () => {
    const { src } = await pageWithPdf();
    const nav = await (await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/nav.js")}`)).text();
    expect(nav).toContain('type: "artifact:paper"');
    expect(nav).toContain("function pdfOfLink(");
    // Links are read as the browser reads them, <base href> included.
    expect(nav).toContain("document.baseURI");
    expect(nav).not.toContain("location.href); }");
    expect(() => new Function(nav)).not.toThrow();
  });
});
