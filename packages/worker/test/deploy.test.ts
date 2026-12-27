/**
 * The scripts that deploy the site, with a stand-in for wrangler and one for the internet: at which hosts the site answers
 * goes by the settings that were deployed last. Nothing leaves this computer.
 */
import { spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@rolltop/testing";

const HOME = join(import.meta.dirname, "..");
const [NEW, OLD, OLDER] = ["rolltop.example.com", "pages.example.com", "notes.example.com"];
const ID = "00000000-1111-2222-3333-444444444444";

/** What `npx wrangler …` says. It keeps each file that is deployed. */
const NPX = `#!/bin/sh
echo "$*" >> asked
case "$*" in
  *"d1 list"*) echo '[{"name":"artifacts","uuid":"${ID}"}]' ;;
  *"rp_id"*) [ -e no-column ] && exit 1; echo '[{"results":[{"n":2}]}]' ;;
  *"from passkeys"*) echo '[{"results":[{"n":3}]}]' ;;
  *"from users"*) echo '[{"results":[{"n":1}]}]' ;;
  *"r2 bucket list"*) echo artifacts-blobs ;;
  *"vectorize list"*) echo artifacts-pages ;;
  *"secret list"*) echo '[{"name":"SESSION_SECRET"},{"name":"CONTENT_TOKEN_SECRET"}]' ;;
  *"wrangler deploy"*) cp wrangler.local.toml "deployed-$(ls | grep -c deployed-)" ;;
esac
`;
/** The hosts of the last deploy answer, but those named in the file \`asleep\`. Nobody waits. */
const INTERNET = `
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
const wait = globalThis.setTimeout;
globalThis.setTimeout = (then, ms, ...more) => wait(then, 0, ...more);
globalThis.fetch = async (address) => {
  const { host, pathname } = new URL(address);
  appendFileSync("fetched", host + "\\n");
  const last = readdirSync(".").filter((name) => name.startsWith("deployed-")).sort().at(-1);
  if (!last || (existsSync("asleep") && readFileSync("asleep", "utf8").includes(host))) throw new TypeError("fetch failed");
  const of = (name) => new RegExp("^" + name + ' = "(.*)"', "m").exec(readFileSync(last, "utf8"))?.[1] ?? "";
  if (host === of("APP_HOST")) return new Response("ok");
  if (!of("FORMER_HOSTS").split(", ").includes(host)) throw new TypeError("fetch failed");
  return new Response(null, { status: 302, headers: { location: "https://" + of("APP_HOST") + pathname } });
};
`;

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "rolltop-deploy-"));
  copyFileSync(join(HOME, "wrangler.toml"), join(folder, "wrangler.toml"));
  mkdirSync(join(folder, "bin"));
  writeFileSync(join(folder, "bin", "npx"), NPX);
  chmodSync(join(folder, "bin", "npx"), 0o755);
  writeFileSync(join(folder, "internet.mjs"), INTERNET);
});

interface Ran {
  code: number | null;
  said: string;
}
/** Runs a script with `answers` to what it asks, one in a line. */
function script(name: string, args: string[], answers: string[], env: Record<string, string> = {}): Promise<Ran> {
  return new Promise((done, reject) => {
    const internet = join(folder, "internet.mjs");
    const child = spawn(process.execPath, ["--import", internet, join(HOME, "scripts", name), ...args], {
      cwd: folder,
      env: { PATH: `${join(folder, "bin")}:/usr/bin:/bin`, TMPDIR: tmpdir(), HOME: folder, ...env },
    });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (part) => (said += part));
    child.on("error", reject);
    child.on("close", (code) => done({ code, said }));
    child.stdin.end(answers.map((answer) => `${answer}\n`).join(""));
  });
}
/** Each answer to the first three questions: the hostname, the versions and the days. */
const deploy = (host: string, more: string[] = [], ...args: string[]) =>
  script("deploy.mjs", args, [host, "", "", ...more]);

const lines = (file: string) =>
  existsSync(join(folder, file)) ? readFileSync(join(folder, file), "utf8").trim().split("\n") : [];
/** What a file with settings says of the hosts. */
function hostsIn(text: string) {
  const value = (name: string) => new RegExp(`^${name} = "(.*)"`, "m").exec(text)?.[1];
  const routes = [...text.matchAll(/^\[\[routes\]\]\npattern = "(.*)"\ncustom_domain = true$/gm)].map((m) => m[1]);
  return { at: value("APP_HOST"), former: value("FORMER_HOSTS"), routes };
}
const deployed = () =>
  readdirSync(folder)
    .filter((name) => name.startsWith("deployed-"))
    .sort()
    .map((name) => hostsIn(readFileSync(join(folder, name), "utf8")));
const local = () => hostsIn(readFileSync(join(folder, "wrangler.local.toml"), "utf8"));

const AT_OLD = { at: OLD, former: undefined, routes: [OLD] };
const MOVED = { at: NEW, former: OLD, routes: [NEW, OLD] };
const PREPARED = { at: OLD, former: NEW, routes: [OLD, NEW] };

describe("a site that stays where it is", () => {
  it("is deployed once, and nothing is asked or said of other addresses", async () => {
    for (const _ of [1, 2]) {
      const { code, said } = await deploy(OLD);
      expect(code, said).toBe(0);
      expect(said).not.toMatch(/moves|leads|FORMER_HOSTS/);
      expect(said).toContain(`Deployed: https://${OLD}\n`);
      expect(said).toContain(`rolltop setup --host ${OLD}`);
    }
    expect(deployed()).toEqual([AT_OLD, AT_OLD]);
    expect(lines("fetched")).toEqual([]);
  });
});

describe("a site that moves", () => {
  beforeEach(async () => {
    await deploy(OLD);
  });

  it("is deployed twice: the new address leads to the old one first, and only when it answers the other way round", async () => {
    const { code, said } = await deploy(NEW.toUpperCase(), ["what?", "YES"]);
    expect(code, said).toBe(0);
    expect(said).toContain(
      `The site moves from ${OLD} to ${NEW}.\n  Pages, issues and secrets stay. People sign in once more, as a browser's session belongs to one address.\n`,
    );
    expect(said.split(`Should ${OLD} go on leading here? (yes/no) [yes]: `)).toHaveLength(3);
    expect(deployed()).toEqual([AT_OLD, PREPARED, MOVED]);
    expect(lines("fetched")).toEqual([NEW]);
    expect(said).toContain(`Deployed: https://${NEW}\nhttps://${OLD} leads there.\n`);
    expect(said).toContain("Computers that are paired already need nothing");
    expect(said).not.toContain("rolltop setup --host");
    expect(said).toMatch(new RegExp(`APP_HOST +${NEW}\\n +FORMER_HOSTS +${OLD}\\n`));
    expect(lines("asked").filter((line) => line.includes("migrations apply"))).toHaveLength(2);
  });

  it("keeps leading on from the old address when it is deployed again, without a question", async () => {
    await deploy(NEW);
    const { said } = await deploy("");
    expect(said).not.toContain("moves");
    expect(said).toContain(`https://${OLD} leads there.\n`);
    expect(deployed().slice(3)).toEqual([MOVED]);
  });

  it("does not move while the new address does not answer, and goes on from there the next time", async () => {
    writeFileSync(join(folder, "asleep"), NEW);
    const { code, said } = await deploy(NEW);
    expect(code).toBe(1);
    expect(said).toContain(
      `https://${NEW} does not lead to ${OLD} yet, so nothing has moved: the site is at https://${OLD} as before.`,
    );
    expect(said).not.toContain("Deployed:");
    expect(deployed()).toEqual([AT_OLD, PREPARED]);
    expect(local()).toEqual(PREPARED);

    writeFileSync(join(folder, "asleep"), "");
    expect(await deploy(NEW)).toMatchObject({ code: 0 });
    // It leads on already, so that need not be deployed again.
    expect(deployed().slice(2)).toEqual([MOVED]);
    expect(local()).toEqual(MOVED);
  });

  it("moves back the same way, and on to a third address", async () => {
    await deploy(NEW);
    expect(await deploy(OLD)).toMatchObject({ code: 0 });
    expect(deployed().slice(3)).toEqual([PREPARED]);
    expect(await deploy(OLDER)).toMatchObject({ code: 0 });
    expect(deployed().slice(4)).toEqual([
      { at: OLD, former: `${OLDER}, ${NEW}`, routes: [OLD, OLDER, NEW] },
      { at: OLDER, former: `${OLD}, ${NEW}`, routes: [OLDER, OLD, NEW] },
    ]);
  });

  it("gives the old address up only after it was said what ends, and for how many people", async () => {
    const kept = await deploy(NEW, ["no", ""], "--dry-run");
    expect(kept.said).toContain(`Really give up ${OLD}? (yes/no) [no]: `);
    expect(kept.said).toContain(`${OLD} goes on leading here.`);
    expect(hostsIn(kept.said)).toEqual(MOVED);

    const { said } = await deploy(NEW, ["no", "yes"]);
    expect(said).toContain("passkeys made there do not work any more: 2 people have no other");
    expect(deployed().slice(1)).toEqual([PREPARED, { at: NEW, former: undefined, routes: [NEW] }]);
    expect(said).not.toContain("leads there");
    expect(said).toContain(`rolltop setup --host ${NEW}`);
  });

  it("counts everybody with a passkey where it is not noted yet for which address each was made", async () => {
    writeFileSync(join(folder, "no-column"), "");
    expect((await deploy(NEW, ["no", "no"])).said).toContain("3 people have no other");
  });

  it("gives an address up later, too, but none that it does not have", async () => {
    await deploy(NEW);
    const { said } = await deploy("", ["yes"], "--give-up", OLD);
    expect(said).toContain(`Really give up ${OLD}? (yes/no) [no]: `);
    expect(deployed().slice(3)).toEqual([{ at: NEW, former: undefined, routes: [NEW] }]);
    expect(said).toMatch(/FORMER_HOSTS +\(none: delete it\)\n/);
    const wrong = await deploy("", ["yes"], "--give-up", OLD);
    expect(wrong).toMatchObject({ code: 1 });
    expect(wrong.said).toContain(`${OLD} does not lead here.`);
  });

  it("only prints what it would do with --dry-run, and asks nobody", async () => {
    const [asked, before] = [lines("asked").length, local()];
    const { code, said } = await deploy(NEW, ["no", "yes"], "--dry-run");
    expect(code, said).toBe(0);
    expect(said).not.toContain("people have no other");
    const yes = await deploy(NEW, ["yes"], "--dry-run");
    expect(hostsIn(yes.said)).toEqual(MOVED);
    expect(yes.said).toContain("It would be deployed twice");
    expect([lines("asked").length, local(), lines("fetched")]).toEqual([asked, before, []]);
  });

  it("refuses what is no hostname before anything happens", async () => {
    const asked = lines("asked").length;
    const wrong = ["https://rolltop.example.com", "rolltop", "a..example.com", "-a.example.com", "xn--a.example.com"];
    for (const host of wrong)
      expect(await deploy(host)).toMatchObject({ code: 1, said: expect.stringContaining(`Not a hostname: ${host}`) });
    expect(
      lines("asked")
        .slice(asked)
        .filter((line) => !line.includes("whoami")),
    ).toEqual([]);
  });
});

describe("deploying from GitHub", () => {
  const write = (env: Record<string, string>) => script("write-config.mjs", [], [], { D1_DATABASE_ID: ID, ...env });
  const check = (APP_HOST: string, FORMER_HOSTS = "") => script("check-move.mjs", [], [], { APP_HOST, FORMER_HOSTS });

  it("takes the former hosts from a variable, and refuses what the site would refuse", async () => {
    expect(await write({ APP_HOST: OLD, FORMER_HOSTS: "" })).toMatchObject({ code: 0 });
    expect(local()).toEqual(AT_OLD);
    expect(await write({ APP_HOST: NEW, FORMER_HOSTS: ` ${OLD.toUpperCase()},, ${OLDER},${OLD}` })).toMatchObject({
      code: 0,
    });
    expect(local()).toEqual({ at: NEW, former: `${OLD}, ${OLDER}`, routes: [NEW, OLD, OLDER] });
    for (const [FORMER_HOSTS, says] of [
      ["https://pages.example.com", 'FORMER_HOSTS must be host names separated by commas, such as "pages.example.com"'],
      ["xn--a.example.com", "FORMER_HOSTS must be host names separated by commas"],
      [NEW, "FORMER_HOSTS names the present host itself (APP_HOST)"],
    ] as const)
      expect(await write({ APP_HOST: NEW, FORMER_HOSTS })).toMatchObject({
        code: 1,
        said: expect.stringContaining(says),
      });
  });

  it("does not undo a move that was made from a terminal", async () => {
    expect(await check(OLD), "the first deploy of all").toMatchObject({ code: 0 });
    await deploy(OLD);
    expect(await check(OLD)).toMatchObject({ code: 0 });
    await deploy(NEW);
    const { code, said } = await check(OLD);
    expect(code).toBe(1);
    expect(said).toContain(`The site is at ${NEW} now, and this would take it back to ${OLD}.`);
    expect(said).toContain(`APP_HOST to ${NEW} and FORMER_HOSTS to ${OLD}`);
    expect(await check(NEW, OLD)).toMatchObject({ code: 0 });
    expect(await check(OLD, NEW), "somebody means it").toMatchObject({ code: 0 });
  });

  it("does not move the site to an address that nobody has prepared", async () => {
    await deploy(OLD);
    const { code, said } = await check(NEW, OLD);
    expect(code).toBe(1);
    expect(said).toContain(`${NEW} does not lead to ${OLD} yet`);
    expect(said).toContain("pnpm run deploy");
  });
});
