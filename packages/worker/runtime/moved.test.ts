/** What the site does at a host where it was before, on the real runtime: which headers and bodies it gets is its matter. */
import { expect, it } from "@rolltop/testing";
import { ORIGIN, SELF } from "../test/support/runtime.ts";
import { useRealSite } from "./real.ts";

// Both hosts without https, as the test harness writes the scheme that it has itself into a request.
useRealSite({ FORMER_HOSTS: "127.0.0.1:8787" });

const BEFORE = "http://127.0.0.1:8787";
const VISIT = { accept: "text/html", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };

it("leads on, lends its passkeys, and gives back what a form has sent, but reads no more than a form can have", async () => {
  const led = await SELF.fetch(`${BEFORE}/a/x?v=2`, { headers: VISIT, redirect: "manual" });
  expect([led.status, led.headers.get("location")]).toEqual([302, `${ORIGIN}/a/x?v=2`]);
  const related = await SELF.fetch(`${BEFORE}/.well-known/webauthn`);
  expect(related.headers.get("content-type")).toBe("application/json");
  expect(await related.json()).toEqual({ origins: [ORIGIN] });

  const send = async (body: string) => {
    const headers = { ...VISIT, origin: BEFORE, "content-type": "application/x-www-form-urlencoded" };
    const res = await SELF.fetch(`${BEFORE}/a/x/comments`, { method: "POST", headers, body });
    expect(res.status).toBe(410);
    return res.text();
  };
  expect(await send("body=By+which+clock%3F")).toContain("By which clock?</textarea>");
  const tooMuch = await send(`body=${"a".repeat(9 * 1024 * 1024)}`);
  expect(tooMuch).toContain("Nothing was changed.");
  expect(tooMuch.length).toBeLessThan(10_000);
});
