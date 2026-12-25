import { describe, expect, it } from "@artifact/testing";
import { browserGet, createDevice, publish, sessionCookie } from "./support/helpers.ts";

describe("the frame that a screen shows a page in", () => {
  /** The name that the frame has in the screen at `path`. */
  async function nameIn(path: string, cookie: string): Promise<string | undefined> {
    const [frame = "it has none"] =
      /<iframe [^>]*src="\/c\/[^>]*>/.exec(await (await browserGet(path, cookie)).text()) ?? [];
    expect(frame).toContain("sandbox=");
    return / name="([^"]*)"/.exec(frame)?.[1];
  }

  it("has a new name each time in the editor of its files, whose text the browser would else keep", async () => {
    const owner = await sessionCookie("root");
    const { body } = await publish(await createDevice(), { "index.html": "<p>x</p>" }, { title: "Plain" });
    const path = `/a/${body.id}/edit`;
    const name = await nameIn(path, owner.cookie);
    expect(name).toMatch(/^[0-9a-z]{16}$/);
    expect(await nameIn(path, owner.cookie)).not.toBe(name);
  });
});
