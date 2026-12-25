import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { formatPush, vaultPush } from "../src/vault/push.ts";
import { formatStatus, vaultStatus } from "../src/vault/status.ts";
import { vaultTargetAdd, vaultTargetRemove, vaultTargets } from "../src/vault/targets.ts";
import { COLLECTION, type Fixture, vaultFixture } from "./vault-fixture.ts";

/** What `vault push` does with a secret and its targets, whatever the kind of the target: here all are at GitHub. */
const HERE = "github://my-org/harbor/DOOR";
const THERE = "github://my-org/lantern/DOOR";

let f: Fixture;
const originalPath = process.env["PATH"];
const push = async (options?: Parameters<typeof vaultPush>[1]) =>
  formatPush(await vaultPush(COLLECTION, options), "Run without --dry-run to deliver.");
const opened = () => f.requests.filter((r) => r.includes("/versions/")).length;
/** The repositories that a value was sent to, in this order. */
const sent = () =>
  existsSync(join(f.work, "sent")) ? readFileSync(join(f.work, "sent"), "utf8").trim().split("\n") : [];

beforeEach(async () => {
  f = await vaultFixture();
  process.env["PATH"] = `${f.bin}:${originalPath}`;
  f.fake("gh", `if [ "$2" = set ]; then cat >/dev/null; echo "$5" >> "${f.work}/sent"; else echo '[]'; fi`);
  await f.put("DOOR", "made-up-value");
  for (const address of [HERE, THERE]) await vaultTargetAdd(COLLECTION, "DOOR", address);
  f.requests.length = 0;
});
afterEach(async () => {
  process.env["PATH"] = originalPath;
  await f.close();
});

describe("vault push", () => {
  it("delivers what is not there yet, and again when there is a new version or when it is told to", async () => {
    expect(await push()).toBe(
      `✓ DOOR v1 → ${HERE}: delivered\n✓ DOOR v1 → ${THERE}: delivered\n2 delivered, 0 failed, 0 up to date.`,
    );
    expect(sent()).toEqual(["my-org/harbor", "my-org/lantern"]);
    expect(opened()).toBe(1);

    expect(await push()).toMatch(
      /^· DOOR v1 → \S+: v1 already delivered .+\n· .+\n0 delivered, 0 failed, 2 up to date\.$/,
    );
    expect(opened()).toBe(1);
    expect(await push({ force: true })).toMatch(/2 delivered, 0 failed, 0 up to date\.$/);
    await f.put("DOOR", "another-value", 2);
    expect(await push()).toMatch(/^✓ DOOR v2 → .+\n.+\n2 delivered/);
    expect(sent()).toHaveLength(6);
  });

  it("only says what it would do with --dry-run, and opens nothing for it", async () => {
    const run = "Run without --dry-run to deliver.";
    expect(await push({ dryRun: true })).toBe(
      `→ DOOR v1 → ${HERE}: never delivered\n→ DOOR v1 → ${THERE}: never delivered\n2 to deliver, 0 up to date. ${run}`,
    );
    await push();
    expect(await push({ dryRun: true })).toMatch(/0 to deliver, 2 up to date/);
    await f.put("DOOR", "another-value", 2);
    expect(await push({ dryRun: true })).toContain(`→ DOOR v2 → ${HERE}: v1 → v2\n`);
    expect([opened(), sent().length, f.deliveries.length]).toEqual([1, 2, 2]);
  });

  it("ends a plan with what its reader can do, who may be an agent without a --dry-run", async () => {
    const plan = await vaultPush(COLLECTION, { dryRun: true });
    expect(formatPush(plan, "Pass apply: true to deliver.")).toMatch(
      /\n2 to deliver, 0 up to date\. Pass apply: true to deliver\.$/,
    );
  });

  it("goes on after a target that fails, and records there what went wrong", async () => {
    f.fake(
      "gh",
      `cat >/dev/null; if [ "$2 $5" = "set my-org/harbor" ]; then echo "HTTP 403" >&2; exit 1; fi; echo '[]'`,
    );
    expect(await push()).toBe(
      `✗ DOOR v1 → ${HERE}: gh secret set DOOR exited with 1: HTTP 403\n✓ DOOR v1 → ${THERE}: delivered\n1 delivered, 1 failed, 0 up to date.`,
    );
    expect(f.deliveries).toEqual([
      { target: HERE, version: 1, result: "failed", note: "gh secret set DOOR exited with 1: HTTP 403" },
      { target: THERE, version: 1, result: "delivered" },
    ]);
  });

  it("goes only to the kinds of targets that are named, and says when there are none of them", async () => {
    await expect(push({ only: ["github", "gpc"] })).rejects.toThrow(
      '"gpc" is not a kind of target. The kinds are gcp, circleci, github, wrangler, envfile.',
    );
    expect(f.requests).toEqual([]);
    await expect(push({ only: ["github", "gcp"] })).rejects.toThrow(
      `No target of ${COLLECTION} is gcp://…, so nothing was delivered. There are: github.`,
    );
    f.serverTarget("DOOR", "gcp://my-project/door");
    expect(await push({ only: ["github"] })).toMatch(/\n2 delivered, 0 failed, 0 up to date\.$/);
  });

  it("does not record as failed what arrived when only the record could not be written", async () => {
    const real = globalThis.fetch;
    let lost = 0;
    globalThis.fetch = async (input, init) => {
      if (String(input).endsWith("/deliveries") && lost++ === 0) return new Response("{}", { status: 503 });
      return real(input, init);
    };
    try {
      expect(await push()).toMatch(
        new RegExp(
          `^✗ DOOR v1 → ${HERE}: delivered, but the site did not take the record of it: .+ The next push delivers it again\\.\n✓ .+\n1 delivered, 1 failed`,
        ),
      );
    } finally {
      globalThis.fetch = real;
    }
    expect(sent()).toEqual(["my-org/harbor", "my-org/lantern"]);
    expect(f.deliveries).toEqual([{ target: THERE, version: 1, result: "delivered" }]);
  });

  it("goes only to one secret when it is named, and says when there is none", async () => {
    await f.put("SHED", "made-up-value");
    await vaultTargetAdd(COLLECTION, "SHED", "github://my-org/harbor/SHED");
    expect(await push({ name: "SHED" })).toMatch(/^✓ SHED v1 → .+\n1 delivered/);
    await expect(push({ name: "GATE" })).rejects.toThrow(`"GATE" is not in ${COLLECTION}.`);
  });
});

it("the status says for each target what is there, and what `vault push` would bring", async () => {
  f.fake("gh", `cat >/dev/null; if [ "$2 $5" = "set my-org/lantern" ]; then exit 1; fi; echo '[]'`);
  const words = async () => formatStatus(await vaultStatus(COLLECTION)).replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, "<when>");
  expect(await words()).toBe(
    `DOOR  v1  2026-11-20\n  ${HERE}  NOT DELIVERED (push v1)\n  ${THERE}  NOT DELIVERED (push v1)`,
  );
  await push();
  expect(await words()).toBe(`DOOR  v1  2026-11-20\n  ${HERE}  v1 delivered <when>\n  ${THERE}  v1 FAILED <when>`);
  await f.put("DOOR", "another-value", 2);
  await f.put("SHED", "made-up-value");
  expect(await words()).toBe(
    `DOOR  v2  2026-11-20\n  ${HERE}  v1 STALE (push v2)\n  ${THERE}  v1 FAILED <when>\nSHED  v1  2026-11-20\n  (no delivery targets)`,
  );
});

describe("vault target", () => {
  it("takes a Worker with an underscore in its name, and push delivers there", async () => {
    const boat = "wrangler://my_boat/DOOR";
    f.fake("wrangler", `cat >/dev/null; echo "$*" >> "${f.work}/asked"; echo '[{"name":"DOOR"}]'`);
    expect(await vaultTargetAdd(COLLECTION, "DOOR", boat)).toMatchObject({ address: boat });
    expect(await push({ only: ["wrangler"] })).toBe(
      `✓ DOOR v1 → ${boat}: put, verified, the Worker was redeployed with the new secret\n1 delivered, 0 failed, 0 up to date.`,
    );
    expect(readFileSync(join(f.work, "asked"), "utf8")).toMatch(/^secret put DOOR --name my_boat /);
  });

  it("removes a target by its address, in any spelling, or by its id", async () => {
    const [first, second] = await vaultTargets(COLLECTION, "DOOR");
    expect(await vaultTargetRemove(COLLECTION, "DOOR", ` ${HERE}? `)).toEqual({
      removed: true,
      address: first!.address,
    });
    expect(await vaultTargetRemove(COLLECTION, "DOOR", second!.id)).toEqual({ removed: true, address: THERE });
    await expect(vaultTargetRemove(COLLECTION, "DOOR", HERE)).rejects.toThrow(
      `"${HERE}" is not a target of ${COLLECTION}/DOOR. \`artifact vault target list ${COLLECTION} DOOR\` shows them.`,
    );
  });

  it("says what is wrong with an address before anything is sent", async () => {
    await expect(vaultTargetAdd(COLLECTION, "DOOR", "github://my-org/DOOR")).rejects.toThrow(
      "write github://<owner>/<repo>/<NAME>[?environment=<env>]",
    );
    const file = `envfile://${f.work}/.env#DOOR`;
    await expect(vaultTargetAdd(COLLECTION, "DOOR", file)).rejects.toThrow(
      `${file} leaves a plaintext copy on this computer. Add it with --plaintext-ok if that is intended.`,
    );
    expect(f.requests).toEqual([]);
  });
});
