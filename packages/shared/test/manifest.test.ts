import { describe, expect, it } from "@artifact/testing";
import { manifestSchema } from "../src/manifest.ts";
import { invalidPathReason } from "../src/pages.ts";
import { canonicalRequest, formatSignatureHeader, parseSignatureHeader } from "../src/signature.ts";

const ref = `sha256:${"a".repeat(64)}`;

describe("invalidPathReason", () => {
  for (const p of ["index.html", "css/site.css", "data/2026 Q3.csv", "img/logo@2x.png"]) {
    it(`accepts ${p}`, () => {
      expect(invalidPathReason(p)).toBeUndefined();
    });
  }

  for (const p of ["", "/index.html", "a/../b.html", "./a.html", "a//b.html", "a\\b.html", "x.exe", "noext"]) {
    it(`refuses ${p}`, () => {
      expect(invalidPathReason(p)).toBeDefined();
    });
  }
});

describe("manifestSchema", () => {
  it("accepts a minimal manifest", () => {
    expect(manifestSchema.safeParse({ title: "T", entry: "index.html", files: { "index.html": ref } }).success).toBe(
      true,
    );
  });

  it("needs the entry among the files", () => {
    const r = manifestSchema.safeParse({ title: "T", entry: "index.html", files: { "other.html": ref } });
    expect(r.success).toBe(false);
  });

  it("normalises allow_connect hosts and refuses wildcards other than *.domain", () => {
    const ok = manifestSchema.parse({
      title: "T",
      entry: "i.html",
      files: { "i.html": ref },
      allow_connect: [" API.Example.com ", "*.example.org"],
    });
    expect(ok.allow_connect).toEqual(["api.example.com", "*.example.org"]);
    for (const bad of ["*", "https://api.example.com", "api.example.com/path", "*.com"]) {
      expect(
        manifestSchema.safeParse({ title: "T", entry: "i.html", files: { "i.html": ref }, allow_connect: [bad] })
          .success,
      ).toBe(false);
    }
  });

  it("refuses an oversized list by its length alone, without an issue for each item", () => {
    // zod before 4.6.6 also checked every item and kept an issue for each (GHSA-mrhx-c7xc-m3w5).
    const r = manifestSchema.safeParse({
      title: "T",
      entry: "i.html",
      files: { "i.html": ref },
      links: Array.from({ length: 100_000 }, () => "x"),
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => [i.code, i.path.join(".")])).toEqual([["too_big", "links"]]);
  });
});

describe("signature header", () => {
  it("round-trips", () => {
    const p = { key: "dev1", ts: 1700000000, nonce: "abc_-1", sig: "c2ln" };
    expect(parseSignatureHeader(formatSignatureHeader(p))).toEqual(p);
  });

  it("refuses other schemes and malformed fields", () => {
    expect(parseSignatureHeader("Bearer x")).toBeUndefined();
    expect(parseSignatureHeader("Artifact-Sig key=a,ts=x,nonce=b,sig=c")).toBeUndefined();
    expect(parseSignatureHeader("Artifact-Sig key=a b,ts=1,nonce=b,sig=c")).toBeUndefined();
  });

  it("puts each part on its own line", () => {
    expect(canonicalRequest("post", "/api/v1/x?y=1", 5, "n", "h")).toBe("POST\n/api/v1/x?y=1\n5\nn\nh");
  });
});
