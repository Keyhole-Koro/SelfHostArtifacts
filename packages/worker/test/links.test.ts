import { describe, expect, it } from "@rolltop/testing";
import {
  inAddress,
  pathOfPage,
  pdfFileOf,
  pdfHash,
  pdfOfLink,
  pdfPageOf,
  pdfPlaceIn,
  pdfScreen,
  pdfZoom,
  targetOf,
} from "../src/render/links.ts";

describe("which PDF a link or a #file= names", () => {
  it("takes a relative path to a .pdf of the page", () => {
    for (const ok of ["a.pdf", "files/form8.pdf", "A/B/REPORT.PDF", "form 3 a+b.pdf", "x~y@z-1_2.pdf"])
      expect(pdfFileOf(ok), ok).toBe(ok);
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
    for (const bad of refused) expect(pdfFileOf(bad), JSON.stringify(bad)).toBeUndefined();
  });

  it("finds the file a link points to under the page's token", () => {
    const at = (href: string) =>
      pdfOfLink(new URL(href, "https://artifacts.example/c/tok/index.html"), "artifacts.example", "/c/tok/");
    expect(at("files/a.pdf")).toBe("files/a.pdf");
    expect(at("/c/tok/files/a.pdf?download=0")).toBe("files/a.pdf");
    expect(at("files/form%203%20a%2Bb.pdf")).toBe("files/form 3 a+b.pdf");
    expect(inAddress("files/form 3 a+b.pdf")).toBe("files/form%203%20a%2Bb.pdf");
    expect(at("FILES/A.PDF")).toBe("FILES/A.PDF");
    expect(at("files/a.html")).toBeUndefined();
    expect(at("/c/other-token/a.pdf")).toBeUndefined();
    expect(at("/a/abcdefghijklmnop")).toBeUndefined();
    expect(at("!artifact/x.pdf")).toBeUndefined();
    expect(at("https://elsewhere.example/c/tok/a.pdf")).toBeUndefined();
    expect(at("files/a%E0%A4%A.pdf")).toBeUndefined(); // not a valid escape
  });

  it("reads the page a PDF link asks for, as PDF viewers do (#page=N)", () => {
    const page = (href: string) => pdfPageOf(new URL(href, "https://artifacts.example/c/tok/index.html"));
    expect(page("a.pdf#page=12")).toBe(12);
    expect(page("a.pdf#zoom=100&page=3")).toBe(3);
    for (const none of [
      "a.pdf",
      "a.pdf#page=0",
      "a.pdf#page=-2",
      "a.pdf#page=abc",
      "a.pdf#page=1.5",
      "a.pdf#page=100000",
      "a.pdf#12",
    ])
      expect(page(none), none).toBeUndefined();
  });
});

describe("where a PDF is read", () => {
  it("is said in the address of its screen, as the addresses of PDFs say it", () => {
    const place = { page: 12, zoom: "150,0,640" };
    expect(pdfHash("plans/main sail.pdf", place)).toBe("#file=plans%2Fmain%20sail.pdf&page=12&zoom=150,0,640");
    expect(pdfScreen("/c/tok/", { pdf: "a.pdf", ...place })).toBe(
      "/c/tok/!artifact/pdf.html#file=a.pdf&page=12&zoom=150,0,640",
    );
    expect(pdfScreen("/c/tok/", { pdf: "a.pdf", page: 3 })).toBe("/c/tok/!artifact/pdf.html#file=a.pdf&page=3");
    expect(pdfScreen("/c/tok/", { pdf: "a.pdf" })).toBe("/c/tok/!artifact/pdf.html#file=a.pdf");
    expect(pdfPlaceIn(pdfHash("a.pdf", place))).toEqual(place);
    expect(pdfPlaceIn("#page=2&zoom=page-width,-18,792")).toEqual({ page: 2, zoom: "page-width,-18,792" });
    expect(pdfPlaceIn("#file=a.pdf")).toEqual({ page: undefined, zoom: undefined });
  });

  it("takes a size and a point of the page, and nothing else", () => {
    for (const ok of ["page-width,0,0", "page-width,-18,792", "10,0,0", "75.5,3,-4", "133.33,120,999999", "2500,0,0"])
      expect(pdfZoom(ok), ok).toBe(ok);
    const refused: unknown[] = [
      "",
      "150",
      "150,0",
      "150,0,640,1",
      "auto,0,0",
      "page-fit,0,0",
      "0,0,0",
      "9.99,0,0",
      "2501,0,0",
      "1e3,0,0",
      "150,0.5,640",
      "150,0,1000000",
      "150, 0, 640",
      "150,0,640&file=b.pdf",
      150,
      null,
      undefined,
      ["150", "0", "640"],
    ];
    for (const bad of refused) expect(pdfZoom(bad), JSON.stringify(bad)).toBeUndefined();
  });
});

describe("what a link leads to beside the page", () => {
  const PAGE = "abcdefghijkmnpqr";
  const pages = new Map([["film/key.html", "zyxwvtsrqpnmkjhg"]]);
  const at = (href: string) =>
    targetOf(new URL(href, "https://artifacts.example/c/tok/index.html"), "artifacts.example", "/c/tok/", pages);

  it("is another page, or a version of it, at a place in it", () => {
    expect(at(`/a/${PAGE}`)).toEqual({ page: PAGE, hash: "" });
    expect(at(`https://artifacts.example/a/${PAGE}/#plans`)).toEqual({ page: PAGE, hash: "#plans" });
    expect(at(`/a/${PAGE}/v/3?x=1#plans`)).toEqual({ page: PAGE, version: 3, hash: "#plans" });
    expect(pathOfPage({ page: PAGE, hash: "" })).toBe(`/a/${PAGE}`);
    expect(pathOfPage({ page: PAGE, version: 3, hash: "#plans" })).toBe(`/a/${PAGE}/v/3#plans`);
  });

  it("is the page that a file belongs to when several were published together", () => {
    expect(at("film/key.html#cast")).toEqual({ page: "zyxwvtsrqpnmkjhg", hash: "#cast" });
    expect(at("film/%6bey.html")).toEqual({ page: "zyxwvtsrqpnmkjhg", hash: "" });
    expect(at("/c/other/film/key.html")).toBeUndefined();
  });

  it("is a PDF of the page, at a page of it", () => {
    expect(at("files/a.pdf#page=4")).toEqual({ pdf: "files/a.pdf", page: 4 });
    expect(at("files/a.pdf")).toEqual({ pdf: "files/a.pdf" });
  });

  it("is nothing that we open for all else", () => {
    for (const href of [
      "#plans",
      "index.html",
      "constructor",
      "https://elsewhere.example/",
      `https://elsewhere.example/a/${PAGE}`,
      `/a/${PAGE}/edit`,
      `/a/${PAGE}/v/new`,
      "/a/short",
      "mailto:sam@artifacts.example",
    ])
      expect(at(href), href).toBeUndefined();
  });
});
