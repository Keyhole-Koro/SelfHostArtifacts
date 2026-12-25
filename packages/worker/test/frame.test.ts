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

  it("has a new name each time in the editors, whose text the browser would else keep", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const form = await publish(device, { "index.md": "{{field}}\n" }, { title: "Form", entry: "index.md" });
    const plain = await publish(device, { "index.html": "<p>x</p>" }, { title: "Plain" });
    for (const { body } of [form, plain]) {
      const path = `/a/${body.id}/edit`;
      const name = await nameIn(path, owner.cookie);
      expect(name, path).toMatch(/^[0-9a-z]{16}$/);
      expect(await nameIn(path, owner.cookie), path).not.toBe(name);
    }
  });
});
