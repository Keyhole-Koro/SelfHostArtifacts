import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "@artifact/testing";
import { vaultDestroy, vaultLedger, vaultSecret, vaultSecrets } from "../src/vault/secrets.ts";
import { vaultStatusAll } from "../src/vault/status.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** What can be done with the vault without opening anything in it: all of it is asked of the site. */
let f: CliFixture;

beforeEach(async () => {
  f = await cliFixture((_method, url) => {
    if (url === "/api/v1/vault/collections")
      return {
        json: {
          collections: [
            { name: "harbor", readable: true },
            { name: "closed", readable: false },
          ],
        },
      };
    return url.endsWith("/status") ? { json: { collection: "harbor", secrets: [] } } : undefined;
  });
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  delete process.env["ARTIFACT_PROFILE"];
});
afterEach(() => f.close());

it("the ledger is read and changed by name, and an empty note is not the same as none given", async () => {
  await vaultSecrets(" harbor ");
  await vaultSecret("harbor", "DOOR");
  await vaultLedger("harbor", "DOOR", { description: "The front door", usedBy: null });
  await vaultLedger("harbor", "DOOR", { usedBy: "" });
  const door = "/api/v1/vault/collections/harbor/secrets/DOOR";
  expect(f.requests).toEqual([
    "GET /api/v1/vault/collections/harbor/secrets",
    `GET ${door}`,
    `PATCH ${door}`,
    `PATCH ${door}`,
  ]);
  expect(f.bodies.map((body) => JSON.parse(body))).toEqual([
    { description: "The front door", used_by: null },
    { used_by: "" },
  ]);
  await expect(vaultSecret("harbor", "my door")).rejects.toThrow(
    '"my door" is not a valid secret name: use letters, digits, - _ . (at most 100 characters).',
  );
});

it("one version is destroyed, or the whole secret, but not the whole one for a version that cannot be", async () => {
  for (const version of [0, -1, 1.5, Number.NaN])
    await expect(vaultDestroy("harbor", "DOOR", version)).rejects.toThrow("The version is a number from 1.");
  expect(f.requests).toEqual([]);
  await vaultDestroy("harbor", "DOOR", 2);
  await vaultDestroy("harbor", "DOOR");
  expect(f.requests).toEqual([
    "DELETE /api/v1/vault/collections/harbor/secrets/DOOR/versions/2",
    "DELETE /api/v1/vault/collections/harbor/secrets/DOOR",
  ]);
});

it("the status of everything is that of the collections that this computer can read", async () => {
  expect(await vaultStatusAll()).toEqual([{ collection: "harbor", secrets: [] }]);
  expect(f.requests).toEqual(["GET /api/v1/vault/collections", "GET /api/v1/vault/collections/harbor/status"]);
});
