import { describe, expect, it } from "@artifact/testing";
import { canonicalRequest, formatSignatureHeader, parseSignatureHeader } from "../src/signature.ts";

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
