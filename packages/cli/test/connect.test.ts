import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOSTS_HEADER, type HookSummary, type RunRuleSummary } from "@codesk/shared";
import { afterEach, beforeEach, describe, expect, it } from "@codesk/testing";
import { type ConnectOptions, connectRepository, formatConnected } from "../src/issues/connect.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";

/** A stand-in for the site, and one for gh: what gh is given stays in the folder `bin`. */
let f: CliFixture;
let hooks: HookSummary[];
let runs: RunRuleSummary[];
/** The other hosts of the site, as its answers name them. */
let others: string[];
/** How often the site is asked about its hooks before the owner says yes; "no": the owner says no. */
let yesAfter: number | "no";
/** The site has not been updated since 1.4: it does not say what it does not know. */
let isOld: boolean;
/** What is asked for about runs. */
let wishes: object[];
let bin = "";
const PATH = process.env["PATH"];
const hook = (more: Partial<HookSummary> = {}): HookSummary => ({
  id: "h1",
  source: "o/deck",
  project: "Deck",
  url: `${f.origin}/hooks/github/h1`,
  approve_url: `${f.origin}/issues/settings#github`,
  last_at: null,
  last_result: null,
  ...more,
});
const sentTo = (name: string) =>
  existsSync(join(bin, name))
    ? (JSON.parse(readFileSync(join(bin, name), "utf8")) as Record<string, unknown>)
    : undefined;

/** What gh says: of the repository, and of the webhooks and links that GitHub has for it. */
function gh(answers: { permission?: string; hooks?: object[]; autolinks?: object[] } = {}) {
  const say = (x: unknown) => `cat <<'END'\n${JSON.stringify(x)}\nEND`;
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
echo "$*" >> "${bin}/args"
case "$*" in
  "repo view"*) ${say({ nameWithOwner: "o/deck", viewerPermission: answers.permission ?? "ADMIN" })}
;;
  *"/hooks --method POST"*) cat > "${bin}/hook" ;;
  *"/autolinks --method POST"*) cat > "${bin}/autolink" ;;
  *"/autolinks") ${say(answers.autolinks ?? [])}
;;
  *"/hooks?per_page=100") ${say(answers.hooks ?? [])}
;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
}

beforeEach(async () => {
  hooks = [];
  runs = [];
  others = [];
  yesAfter = 2;
  [isOld, wishes] = [false, []];
  let looks = 0;
  f = await cliFixture((method, url, body) => {
    if (url === "/api/v1/issues/trackers")
      return {
        json: {
          trackers: [{ project: "Deck", key: "DEC", url: "", open: 1, deciding: 0, milestones: [], labels: [] }],
        },
      };
    if (url === "/api/v1/issues/runs") {
      const approve_url = `${f.origin}/projects/Deck#runs`;
      if (method === "POST") {
        const { page, ...rule } = JSON.parse(body) as Omit<RunRuleSummary, "id" | "approve_url">;
        wishes.push({ page, ...rule });
        runs = [{ id: "r1", approve_url, ...rule, ...(!isOld && { page }) } as RunRuleSummary];
      } else if (yesAfter === "no") runs = [];
      else for (const run of runs) run.approve_url = null;
      return { json: method === "POST" ? runs[0] : { runs } };
    }
    if (url !== "/api/v1/issues/hooks")
      return { status: 404, json: { error: { code: "not_found", message: `There is no ${url}` } } };
    const asked = hooks.find((h) => h.id === "h1");
    if (method === "POST") {
      if (!asked) hooks.push(hook(JSON.parse(body) as Partial<HookSummary>));
      return { status: 201, json: hooks.find((h) => h.id === "h1") };
    }
    if (asked?.approve_url && yesAfter === "no" && ++looks > 1) hooks = [];
    else if (asked?.approve_url && typeof yesAfter === "number" && ++looks >= yesAfter)
      Object.assign(asked, { approve_url: null, secret: "s3cret" });
    // GitHub says hello once it has the webhook.
    if (asked && existsSync(join(bin, "hook")))
      Object.assign(asked, { last_at: "2026-12-24T01:00:00.000Z", last_result: "connected" });
    const names = [new URL(f.origin).host, ...others];
    return { json: { hooks }, ...(others.length && { headers: { [HOSTS_HEADER]: names.join(", ") } }) };
  });
  useProfile(f);
  process.env["CODESK_PROJECT"] = "Deck";
  bin = mkdtempSync(join(f.work, "bin-"));
  process.env["PATH"] = `${bin}:${PATH}`;
  gh();
});

afterEach(() => {
  delete process.env["CODESK_PROJECT"];
  process.env["PATH"] = PATH;
  return f.close();
});

const said: string[] = [];
const connect = (o: ConnectOptions = {}) => {
  said.length = 0;
  return connectRepository({ browser: false, pollMs: 5, patienceMs: 2000, helloMs: 2000, ...o }, (line) =>
    said.push(line),
  );
};

describe("codesk issue connect", () => {
  it("asks, waits for the owner's yes, gives GitHub the webhook and hears its hello", async () => {
    const r = await connect();
    expect(said.join("\n")).toContain(`${f.origin}/issues/settings#github`);
    expect(r).toMatchObject({ repo: "o/deck", project: "Deck", made: true, last_result: "connected" });
    expect(sentTo("hook")).toEqual({
      name: "web",
      active: true,
      events: ["pull_request", "push"],
      config: { url: `${f.origin}/hooks/github/h1`, content_type: "json", insecure_ssl: "0", secret: "s3cret" },
    });
    // Whoever lists the processes of the computer does not see the secret.
    expect(readFileSync(join(bin, "args"), "utf8")).not.toContain("s3cret");
    expect(sentTo("autolink")).toBeUndefined();
    expect(formatConnected(r)).toMatch(
      /^Connected: pull requests of o\/deck move the issues of Deck\. Last heard from GitHub 2026-12-24 \d\d:00: connected\.\nPull requests from before today: `codesk issue sync`/,
    );
  });

  it("goes on where it was stopped: with the same request, or with the yes to it", async () => {
    yesAfter = 1e9;
    await expect(connect({ patienceMs: 30 })).rejects.toThrow(
      "The owner has not said yes yet. Run the same command again once they have",
    );
    expect(sentTo("hook")).toBeUndefined();
    Object.assign(hooks[0]!, { approve_url: null, secret: "s3cret" });
    expect(await connect()).toMatchObject({ made: true, last_result: "connected" });
    expect(said).toEqual([]);
    expect(hooks).toHaveLength(1);
  });

  it("does nothing when the repository is connected, and tells of a webhook that leads nowhere", async () => {
    hooks = [
      hook({
        id: "h0",
        url: `${f.origin}/hooks/github/h0`,
        approve_url: null,
        last_at: "2026-12-24T01:00:00.000Z",
        last_result: "o/deck#1 (open): DEC-1",
      }),
    ];
    gh({
      hooks: [
        { id: 6, active: true, config: { url: `${f.origin}/hooks/github/gone` } },
        { id: 7, active: true, config: { url: `${f.origin}/hooks/github/h0` } },
        { id: 8, active: true, config: { url: "https://elsewhere.example/x" } },
      ],
    });
    const r = await connect();
    expect(r).toMatchObject({
      made: false,
      last_result: "o/deck#1 (open): DEC-1",
      notes: [
        "GitHub also has a webhook that this site no longer listens to; you can delete it: https://github.com/o/deck/settings/hooks/6",
      ],
    });
    expect(formatConnected(r)).toContain("Connected already");
    expect(sentTo("hook")).toBeUndefined();
    expect(hooks).toHaveLength(1);
  });

  it("knows a webhook and a link at an address where the site was before, and leaves them there", async () => {
    others = ["pages.example.com"];
    const config = join(f.profile, "config.json");
    const settings = JSON.parse(readFileSync(config, "utf8")) as object;
    writeFileSync(config, JSON.stringify({ ...settings, other_hosts: ["pages.example.com"] }));
    hooks = [hook({ approve_url: null })];
    gh({
      hooks: [{ id: 7, active: true, config: { url: "https://pages.example.com/hooks/github/h1" } }],
      autolinks: [{ key_prefix: "DEC-", url_template: "https://pages.example.com/issues/DEC-<num>" }],
    });
    const goesOn = "That works as long as that address leads here. To change it: https://github.com/o/deck/settings";
    expect(await connect({ autolink: true })).toMatchObject({
      made: false,
      notes: [
        `GitHub sends to https://pages.example.com. ${goesOn}/hooks/7`,
        `On GitHub DEC-12 leads to https://pages.example.com/issues/DEC-<num>. ${goesOn}/key_links`,
      ],
    });
    expect([sentTo("hook"), sentTo("autolink")]).toEqual([undefined, undefined]);
  });

  it("takes no webhook for its own whose address the site has given up: another may have that name by now", async () => {
    const config = join(f.profile, "config.json");
    const settings = JSON.parse(readFileSync(config, "utf8")) as object;
    writeFileSync(config, JSON.stringify({ ...settings, other_hosts: ["pages.example.com"] }));
    hooks = [hook({ approve_url: null, secret: "s3cret" })];
    gh({
      hooks: [{ id: 7, active: true, config: { url: "https://pages.example.com/hooks/github/h1" } }],
      autolinks: [{ key_prefix: "DEC-", url_template: "https://pages.example.com/issues/DEC-<num>" }],
    });
    const { made, notes } = await connect({ autolink: true });
    expect(made).toBe(true);
    expect(sentTo("hook")).toMatchObject({ config: { url: `${f.origin}/hooks/github/h1` } });
    expect(notes).toContain(
      "GitHub also sends to https://pages.example.com, which is no address of this site any more. Whoever has that name gets it: delete that webhook, https://github.com/o/deck/settings/hooks/7",
    );
    expect(notes).toContain(
      "On GitHub DEC-12 leads to https://pages.example.com/issues/DEC-<num>; change that here: https://github.com/o/deck/settings/key_links",
    );
  });

  it("makes the keys links on GitHub when asked to, unless they lead somewhere already", async () => {
    hooks = [hook({ approve_url: null })];
    const connected = [{ id: 7, active: true, config: { url: `${f.origin}/hooks/github/h1` } }];
    gh({ hooks: connected, autolinks: [{ key_prefix: "JIRA-", url_template: "https://jira.example/<num>" }] });
    expect((await connect({ autolink: true })).notes).toEqual(["DEC-12 is now a link on GitHub."]);
    expect(sentTo("autolink")).toEqual({
      key_prefix: "DEC-",
      url_template: `${f.origin}/issues/DEC-<num>`,
      is_alphanumeric: false,
    });
    rmSync(join(bin, "autolink"));
    gh({ hooks: connected, autolinks: [{ key_prefix: "DEC-", url_template: "https://linear.app/x/issue/DEC-<num>" }] });
    expect((await connect({ autolink: true })).notes[0]).toContain(
      "On GitHub DEC-12 leads to https://linear.app/x/issue/DEC-<num>",
    );
    expect(sentTo("autolink")).toBeUndefined();
  });

  it("has the runs of a workflow make issues, once the owner has said yes to that too", async () => {
    const alerts = {
      workflow: "alerts.yml",
      run_name: "alert {env} {id} | {title}",
      question: "What now?",
      choices: ["Mend it", "Wait"],
      labels: ["Alert"],
      over_name: "over {env} {id} | {title}",
      step_name: "step {is} {env} {id} | {title}",
      priority: "urgent",
      page: { title: "{title}: explained", workflow: "explain.yml", hosts: ["github.com"] },
    };
    const r = await connect({ runs: alerts });
    expect(said[0]).toContain("Runs of alerts.yml are to make issues of Deck. The owner says yes to that here:");
    expect(runs).toEqual([{ id: "r1", approve_url: null, source: "o/deck", project: "Deck", ...alerts }]);
    expect(sentTo("hook")).toMatchObject({ events: ["pull_request", "push", "workflow_run"] });
    expect(formatConnected(r)).toContain(
      "\nRuns of alerts.yml make issues of Deck.\nRuns of explain.yml may write a page for each of them.\n",
    );

    // A webhook that is there already is left as it is, and what it lacks is said.
    rmSync(join(bin, "hook"));
    const there = (events: string[]) =>
      gh({ hooks: [{ id: 7, active: true, events, config: { url: `${f.origin}/hooks/github/h1` } }] });
    there(["pull_request", "push"]);
    expect((await connect({ runs: alerts })).notes).toEqual([
      'GitHub does not tell of runs yet, so none makes an issue. Tick "Workflow runs" at https://github.com/o/deck/settings/hooks/7, or run: gh api repos/o/deck/hooks/7 --method PATCH -f "add_events[]=workflow_run"',
    ]);
    there(["pull_request", "push", "workflow_run"]);
    expect((await connect({ runs: alerts })).notes).toEqual([]);
    there(["pull_request", "push"]);
    expect(await connect()).toMatchObject({ notes: [], runs: null });
    expect(sentTo("hook")).toBeUndefined();

    hooks = [];
    gh();
    yesAfter = "no";
    await expect(connect({ runs: alerts })).rejects.toThrow("The owner said no.");
    expect(sentTo("hook")).toBeUndefined();
  });

  it("says so when the site is too old to take pages from runs, and reads the options of one", async () => {
    isOld = true;
    const page = ["--page", "{title}: explained", "--page-hosts", "github.com, www.npmjs.com"];
    const line = [
      "issue",
      "connect",
      "--workflow",
      "alerts.yml",
      "--run-name",
      "a {id} | {title}",
      "--ask",
      "What now?",
    ];
    const old = await f.run([...line, ...page, "--no-browser"], { env: { PATH: process.env["PATH"]! } });
    expect(old.stderr).toContain("The site is older than this command, and takes no pages from runs.");
    expect(wishes[0]).toMatchObject({
      page: { title: "{title}: explained", workflow: "alerts.yml", hosts: ["github.com", "www.npmjs.com"] },
    });
    expect((await f.run([...line, "--page-by", "explain.yml"])).stderr).toContain("--page <title>");
    expect(sentTo("hook")).toBeUndefined();
  });

  it("leaves GitHub alone when the owner says no, when gh may not, and when the project keeps no issues", async () => {
    yesAfter = "no";
    await expect(connect()).rejects.toThrow("The owner said no.");
    await expect(connect({ project: "Nonesuch" })).rejects.toThrow(
      "The project Nonesuch keeps no issues. These do: Deck (DEC, 1 open). Name one with --project.",
    );
    gh({ permission: "WRITE" });
    await expect(connect()).rejects.toThrow("Only an admin of o/deck can connect it");
    expect(sentTo("hook")).toBeUndefined();
  });
});
