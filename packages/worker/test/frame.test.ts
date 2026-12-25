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

  it("has a new name each time when its text is saved from the screen, and none when it is only read", async () => {
    const device = await createDevice();
    const [owner, reader] = [await sessionCookie("root"), await sessionCookie("viewer")];
    const markdown = (text: string, more = {}) =>
      publish(device, { "index.md": text }, { title: "Form", entry: "index.md", ...more });
    const form = `/a/${(await markdown("{{field}}\n")).body.id}`;
    const plain = `/a/${(await publish(device, { "index.html": "<p>x</p>" }, { title: "Plain" })).body.id}`;
    for (const path of [form, `${form}/edit`, `${plain}/edit`]) {
      const name = await nameIn(path, owner.cookie);
      expect(name, path).toMatch(/^[0-9a-z]{16}$/);
      expect(await nameIn(path, owner.cookie), path).not.toBe(name);
    }
    expect(await nameIn(plain, owner.cookie)).toBeUndefined();
    // A page that this reader cannot fill in, and an old version, which nobody can.
    await markdown("{{field: x}}\n", { id: form.slice("/a/".length), base_version: 1 });
    expect(await nameIn(form, reader.cookie)).toBeUndefined();
    expect(await nameIn(`${form}/v/1`, owner.cookie)).toBeUndefined();
  });
});
