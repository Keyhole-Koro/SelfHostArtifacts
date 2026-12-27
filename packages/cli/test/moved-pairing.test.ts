/** The site is at another host now. What this computer keeps: who it is there, and the keys of others that it knows. */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, mock } from "@rolltop/testing";
import { session, signedJson } from "../src/client.ts";
import { loadConfig } from "../src/profile.ts";
import { knownFingerprint, noteKeys } from "../src/vault/known-keys.ts";
import { type CliFixture, useProfile } from "./cli-fixture.ts";
import { CHEAP, goesTo, siteOnTwoHosts, type TwoHosts } from "./two-hosts.ts";

let t: TwoHosts;
let before: CliFixture;
let now: CliFixture;

beforeEach(async () => {
  t = await siteOnTwoHosts();
  ({ before, now } = t);
  useProfile(before);
});
afterEach(() => t.close());

describe("the keys of others that this computer knows", () => {
  const owner = { id: "owner", device_name: null, kind: "owner" as const, public_key: "b3duZXI=" };
  const swapped = { ...owner, public_key: "dGhpZWY=" };
  const says = (holder: typeof owner) => knownFingerprint(session(), holder, "the owner key");
  const other = "The site names another key for the owner key than this computer knows";
  /** What any command does: it asks the site for something. */
  const ask = () => signedJson(session(), "GET", "/api/v1/artifacts");

  beforeEach(async () => {
    mock.method(console, "error", () => undefined);
    await noteKeys(session(), [owner]);
  });
  afterEach(() => mock.restoreAll());

  it("are known at the new host, and a key that was swapped is refused there", async () => {
    t.moveTo("now");
    await ask();
    expect(loadConfig()?.host).toBe(t.hosts.now);
    expect(await says(owner)).not.toContain("first seen here");
    await expect(says(swapped)).rejects.toThrow(other);
  });

  it("are known after the computer was paired again, there or on the way there", async () => {
    t.moveTo("now");
    expect(await before.run(["login", "--host", t.hosts.now])).toMatchObject({ code: 0 });
    expect(loadConfig()).toMatchObject({ host: t.hosts.now, device_id: "dev2", other_hosts: [t.hosts.before] });
    await expect(says(swapped)).rejects.toThrow(other);
    expect(await before.run(["login"])).toMatchObject({ code: 0 });
    await expect(says(swapped)).rejects.toThrow(other);
  });

  it("are not taken for those of another site that one pairs with", async () => {
    expect(await before.run(["login", "--host", t.hosts.now])).toMatchObject({ code: 0 });
    expect(await says(swapped)).toContain("first seen here");
  });

  it("stay as they were last seen, wherever that was", async () => {
    t.moveTo("now");
    const late = session(); // a command that began before the move and comes to an end after it
    await ask();
    await noteKeys(session(), [swapped]); // The owner's vault was begun anew, and somebody compared the digits.
    await signedJson(late, "GET", "/api/v1/artifacts");
    expect(await says(swapped)).not.toContain("first seen here");
    await noteKeys({ ...late, config: { ...late.config, host: t.hosts.before } }, [owner]);
    expect(await says(owner)).not.toContain("first seen here");
    t.moveTo("before");
    await ask();
    expect(loadConfig()?.host).toBe(t.hosts.before);
    expect(await says(owner)).not.toContain("first seen here");
    await expect(says(swapped)).rejects.toThrow(other);
  });

  it("keep the computer where it is when they cannot be read", async () => {
    writeFileSync(join(before.profile, "vault-known-keys.json"), "{ broken");
    t.moveTo("now");
    await ask();
    expect(loadConfig()?.host).toBe(t.hosts.before);
  });
});

describe("rolltop setup with the new host, on a computer that is paired with the old one", () => {
  const setup = (host: string) => before.run(["setup", "--host", host]);
  const paired = (f: CliFixture) => `✓ already paired with ${f.origin} as "laptop"\n`;
  const pairings = () => [...before.requests, ...now.requests].filter((r) => r.includes("/devices/pair"));

  it("goes on there as the same device", async () => {
    const [was, pem] = [t.config(), t.key()];
    t.moveTo("now");
    // It was tried a moment ago, before the new host was ready. Whoever names it does not want to wait.
    t.first = { now: () => "hang up" };
    await before.run(["list"]);
    t.first = {};
    const r = await setup(t.hosts.now.toUpperCase());
    expect(r).toMatchObject({ code: 0, stderr: goesTo(now) });
    expect(r.stdout).toContain(paired(now));
    expect(t.config()).toEqual({ ...was, host: t.hosts.now, other_hosts: [t.hosts.before] });
    expect(t.key()).toBe(pem);

    // And with the old one, which leads to the new one.
    const again = await setup(t.hosts.before);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain(paired(now));
    expect(pairings()).toEqual([]);
  });

  it("goes on there also when the old host is no more, whatever answers in its place", async () => {
    const was = t.config();
    const texts = [{ status: 421, text: "This deployment answers on rolltop.example.com." }, "hang up"] as const;
    for (const gone of texts) {
      writeFileSync(join(before.profile, "config.json"), JSON.stringify(was));
      t.first = { before: () => gone };
      const r = await setup(t.hosts.now);
      expect(r).toMatchObject({ code: 0, stderr: goesTo(now) });
      expect(r.stdout).toContain(paired(now));
      expect(t.config()).toEqual({ ...was, host: t.hosts.now, other_hosts: [t.hosts.before] });
    }
    expect(pairings()).toEqual([]);
  });

  it("stays with the old one, and says so, while the new one does not answer this computer", async () => {
    const was = t.config();
    t.moveTo("now");
    t.first = { now: () => "hang up" };
    const r = await setup(t.hosts.now);
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(r.stdout).toContain(
      `${paired(before)}! ${now.origin} does not answer this computer yet. It goes on there by itself as soon as it does.\n`,
    );
    expect(t.config()).toEqual({ ...was, other_hosts: [t.hosts.now] });
    expect(pairings()).toEqual([]);
  });

  it("asks a host with the key only when the one that it is paired with is gone, or names it", async () => {
    expect(await setup(t.hosts.now)).toMatchObject({ code: 0, stderr: "" });
    expect(now.requests).not.toContain(CHEAP);
    expect(t.config()).toMatchObject({ host: t.hosts.now, device_id: "dev2" });
  });

  it("pairs it when neither of the two knows it", async () => {
    const refused = { error: { code: "unknown_device", message: "This device is not registered." } };
    let asked = 0;
    t.first = {
      before: () => "hang up",
      now: () => (asked++ === 0 ? { status: 401, json: refused } : undefined),
    };
    expect(await setup(t.hosts.now)).toMatchObject({ code: 0 });
    expect(t.config()).toMatchObject({ host: t.hosts.now, device_id: "dev2" });
    expect(existsSync(join(before.profile, "key.pem"))).toBe(true);
  });
});
