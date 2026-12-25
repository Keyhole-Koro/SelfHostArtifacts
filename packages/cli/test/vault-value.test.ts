import { MAX_VAULT_VALUE_BYTES } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { fromUtf8 } from "../src/bytes.ts";
import { readValue } from "../src/vault/value.ts";

describe("a value for the vault", () => {
  it("is made of as many random bytes as asked for, and of 32 when nothing is said", () => {
    const [value, another] = [readValue({ generate: 0 }), readValue({ generate: 0 })].map(fromUtf8);
    expect(value).toMatch(/^[\w-]{43}$/);
    expect(another).not.toBe(value);
    expect(fromUtf8(readValue({ generate: 16 }))).toMatch(/^[\w-]{22}$/);
    for (const generate of [15, 129, 16.5])
      expect(() => readValue({ generate })).toThrow("Generate between 16 and 128 random bytes.");
  });

  it("has at least one byte, and not more than the site takes", () => {
    expect(() => readValue({ value: "" })).toThrow("The value is empty.");
    expect(readValue({ bytes: new Uint8Array(MAX_VAULT_VALUE_BYTES) })).toHaveLength(MAX_VAULT_VALUE_BYTES);
    expect(() => readValue({ bytes: new Uint8Array(MAX_VAULT_VALUE_BYTES + 1) })).toThrow(
      "The value is 65537 bytes; a vault value is at most 65536.",
    );
  });

  it("is not looked for in a file that cannot be read, and the message names the whole path", () => {
    expect(() => readValue({ file: "/no-such-folder/../no-such-folder/key" })).toThrow(
      "/no-such-folder/key cannot be read.",
    );
  });
});
