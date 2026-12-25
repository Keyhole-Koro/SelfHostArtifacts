import { describe, expect, it } from "@artifact/testing";
import { drawnSize } from "../src/core/pictures.ts";
import { pictureLink, pictureName } from "../src/issues/script/rules.ts";
import { refusalWords } from "../src/ui/refusal-words.ts";

describe("what our scripts say when the site refuses", () => {
  it("is what the site said, from JSON too", () => {
    expect(refusalWords(404, "There is no such issue (any more).")).toBe("There is no such issue (any more).");
    expect(refusalWords(400, '{"error":"Not a picture."}')).toBe("Not a picture.");
    expect(refusalWords(400, "{rope} is no key.")).toBe("{rope} is no key.");
  });

  it("is no page that something on the way has sent", () => {
    const own = "It did not work (502). Try again.";
    for (const answer of ["", "<h1>Bad gateway</h1>", "x".repeat(600), '{"error":{"code":"internal"}}'])
      expect(refusalWords(502, answer)).toBe(own);
    expect(refusalWords(502, "<h1>Bad gateway</h1>", "ja")).toContain("もう一度");
  });
});

describe("a picture in a text", () => {
  it("is called as its file, which cannot end the link early", () => {
    expect(["map.png", " my [old]\t(map).png", "[]", ""].map(pictureName)).toEqual([
      "map.png",
      "my old map .png",
      "picture",
      "picture",
    ]);
    expect(pictureLink("my old map .png", "/issues/files/1")).toBe("![my old map](/issues/files/1)");
    expect(pictureLink("v1.2 of the map", "/issues/files/2")).toBe("![v1.2 of the map](/issues/files/2)");
  });

  it("is drawn as large as a tablet can", () => {
    expect(drawnSize({ width: 4032, height: 3024 })).toEqual({ width: 4032, height: 3024 });
    expect(drawnSize({ width: 3000, height: 8192 })).toEqual({ width: 1500, height: 4096 });
  });
});
