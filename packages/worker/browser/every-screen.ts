/**
 * What holds on every screen of the site, at each size, in both languages, in light and in dark, whatever it looks like.
 * There are many, so each language has a file of its own, and they run side by side.
 *
 * With LOOK_AT=<folder> there is also a picture of each, for whoever changes how the site looks. LOOK_ONLY has the names
 * of some screens, or parts of them: "board|idea".
 */
import { resolve } from "node:path";
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { sha256Hex } from "../src/core/encoding.ts";
import { standInForGitHub, there } from "../test/support/github.ts";
import { browserGet, browserPost, signedFetch, signedJson } from "../test/support/helpers.ts";
import { env, ORIGIN } from "../test/support/runtime.ts";
import { DESK, expect, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { problems, settled } from "./checks.ts";
import { asked, change, UPRIGHT } from "./project.ts";
import {
  agent,
  asksToPublish,
  changed,
  issue,
  type Person,
  person,
  published,
  received,
  reviewed,
  shared,
  started,
  takesUp,
  tried,
} from "./seed.ts";

let mika: Person;
standInForGitHub();

/** Each screen: its address, and words on it by which one sees that it is there. */
const SCREENS = new Map<string, [address: string, words: string]>();
/** Those that one sees without signing in. */
const FOR_GUESTS = ["A public page", "Out of a public page", "Signing in", "Signed out", "An invite", "A secret"];

beforeAll(async () => {
  // Names and texts of people are not always short.
  const long = "Schifffahrtsgesellschaft";
  const plan = `# Sailing plan

Leave on Monday, with \`lamp\` and [rope](https://example.com/shop).

| Day | Wind | Who | Where | Notes |
|---|---|---|---|---|
| Monday | north | Mika | ${long} | take the lamp |

    echo "a line of code that does not fit on the screen of a phone, and not on that of a tablet either, whatever one does"

- [ ] rope
- [x] lamp
`;
  mika = await person("Mika", "root");
  const noa = await person(`Noa ${long}`);
  const device = await agent();
  const send = (method: string, path: string, body: object) => signedJson(device, method, `/api/v1${path}`, body);

  const key = await issue("Paint the boat", {
    body: plan,
    labels: ["Boat", long.slice(0, 30)],
    priority: "urgent",
    decision: `Red or blue, ${long}?`,
    choices: ["Red", long],
  });

  const page = await published("Sailing plan", plan, { project: "Harbor", labels: ["plan", "summer"] });
  const id = page.slice("/a/".length);
  await published("Sailing plan", plan.replace("Monday", "Tuesday"), { over: page });
  await published("Weather", "Wind.", { project: "Harbor", parent: id });
  const chart = await published(
    "Tides",
    "<!doctype html><style>:root{color-scheme:light dark}</style><h1>High at noon</h1>",
    {
      project: "Harbor",
    },
  );
  await published(`Everything that happened in the harbor during the stormy week, by ${long}`, "Wind.", {
    project: "Lantern",
    labels: [long.slice(0, 30)],
  });
  await signedFetch(device, "DELETE", `/api/v1/artifacts/${(await published(`Old ${long}`, "Gone.")).slice(3)}`);
  const alone = await published("Adrift", "Nobody knows where.");
  await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: id });
  const link = await shared(page, mika);
  await send("POST", `/artifacts/${id}/comments`, { body: `Who has the ${long}?`, quote: "take the lamp" });

  await issue(`Mend the sail before anything else is done with ${long}`, { state: "in_progress", priority: "high" });
  await issue("Count whales", { state: "backlog", parent: key });
  // Conversations with agents work on them: one asks, with a long name on a long branch, and one lies idle elsewhere.
  const sail = await issue(`Splice the ropes of ${long}`, { state: "todo" });
  const deck = "https://deck.example.com";
  const told = { name: `What ${long} said of it`, agent: "claude", branch: `fix/${long.replaceAll(" ", "-")}`, deck };
  await send("POST", `/issues/${key}/work`, { session: "claude:boat", state: "asking", ...told });
  await send("POST", `/issues/${sail}/work`, { session: "claude:sail", state: "waiting", ...told });
  await send("POST", `/issues/${sail}/work`, { session: "codex:sail", state: "idle", agent: "codex" });
  await send("POST", "/issues/deck", { url: deck });
  // The laptop takes up what is reviewed: one that it can begin, and one that has to wait for another.
  await takesUp("Harbor");
  const oil = await issue(`Oil the winches of ${long}`, { body: "All four." });
  const coil = await issue("Coil the ropes", { blocked_by: [sail] });
  for (const one of [oil, coil]) await reviewed(one, mika);
  for (const body of [`Red is ${long}.\n\n`.repeat(12), `Blue is ${long}.`])
    await send("POST", `/issues/${key}/comments`, { body });
  // What agents hand over, and who receives it.
  const pull = (n: number, title: string, state = "open") => ({
    ...{
      url: `https://github.com/harbor/boat/pull/${n}`,
      title,
      state,
      branch: "work",
      body: "",
      head: `${n}`.repeat(40),
    },
    ...{ into_default: true, by: "sam" },
  });
  const buoys = await issue(`Light the buoys as far as ${long}`, {
    body: plan,
    priority: "high",
    links: [{ url: ORIGIN + page }],
  });
  const rails = await issue("Mend the rails of the pier", { body: "All of them.", state: "in_review" });
  const flags = await issue("Sew new flags", { body: "Three of them.", state: "in_review" });
  const nets = await issue("Dry the nets", { state: "in_review" });
  await send("POST", "/issues/pulls", {
    pulls: [
      pull(7, `${buoys}: the lamps`, "merged"),
      pull(8, `${buoys}: what ${long} said of it`),
      pull(9, `${flags}: x`),
    ],
  });
  const diffs = await changes(long);
  const report = `All buoys are lit now, and each says **by itself** when its lamp is out.

- Look at [the map](${page}) after dark: the red ones are at the left.
- The lamp at \`${long}\` is weaker than the others. It is the last one of the old kind.`;
  // What only a person can tell of it, and what they said of that.
  const turn = { title: "Turn the phone while the map is open", expect: "The map fills the screen", device: "iPhone" };
  const dark = {
    title: `Look at the map as far as ${long}`,
    expect: `Each lamp says ${long}`,
    url: `${ORIGIN}${page}`,
  };
  await changed(buoys, {
    report,
    checked: `Another agent looked at all 12 lamps and found 2 that were out: ${long}. Both are mended.`,
    tries: [turn, { ...dark, device: "iPhone" }, { title: "Print the map", expect: "It is one sheet", device: "PC" }],
  });
  await changed(rails, { tries: [turn, dark, { title: "Lean on the rails", expect: "Nothing gives" }] });
  await tried(rails, mika);
  await tried(rails, mika, `The second lamp says ${long}.`);
  const posts = await issue("Paint the posts", { state: "done" });
  await changed(posts, { tries: [{ ...turn, title: "Read the numbers on the posts from the boat" }] });
  await send("POST", `/issues/${buoys}/comments`, { body: "The lamp by the pier is changed too." });
  await send("POST", `/issues/${rails}/comments`, { body: `The rails hold ${long} now.` });
  await received(flags, "Harbor", mika);
  await browserPost(`/issues/${nets}/receiver`, mika.cookie, { csrf: mika.csrf, receiver: noa.userId });
  await sprints(long, noa, send);
  // Runs of a workflow make issues, and those of another one are to.
  const alerts = { project: "Harbor", source: "harbor/boat", run_name: "alert-check {env} {id} | {title}" };
  const rule = {
    ...alerts,
    labels: ["Alert"],
    question: `What now, ${long}?`,
    choices: ["Look into it", "Wait"],
    page: { title: `{title}: ${long}`, workflow: `explain-the-${long}.yml`, hosts: ["github.com", "www.npmjs.com"] },
  };
  const { id: allowed } = (await (
    await send("POST", "/issues/runs", { ...rule, workflow: "alert-check.yml" })
  ).json()) as { id: string };
  await browserPost("/projects/Harbor/runs/approve", mika.cookie, { csrf: mika.csrf, id: allowed });
  await send("POST", "/issues/runs", { ...rule, workflow: `nightly-check-of-the-${long}.yml` });
  await issue("Light the lamp", { project: "Lantern", key: "LAN" });
  const empty = await issue("Look at the sky", { body: `Bring ${long}.` });
  await changed(empty, { body: "" });
  const was = /\/was\/[\w-]+/.exec(await (await browserGet(`/issues/${empty}`, mika.cookie)).text())![0];

  // The front of the project: one change that the owner has asked for, and an idea of an agent.
  const news = { put: { id: "changed", title: `New from ${long}` }, in: "right" } as const;
  await change("Harbor", 0, [news], { ...asked, what: "New pages at the right" });
  const next = { put: { id: "next", title: `What comes after ${long}`, limit: 3 } };
  const why = `Nobody at ${long} looks at more than three, and the number in the header stood for nothing`;
  await change("Harbor", 1, [next, { take_out: "now" }], { what: `Three issues that come next for ${long}`, why });
  await send("POST", "/issues/trackers", { project: "Cove", key: "COV" });
  for (let i = 1; i <= 9; i++) {
    const chapter = await published(`${i}. The ${i}. day of the ${long}`, "Wind.", { project: "Logbook" });
    if (i < 4) await browserGet(chapter, mika.cookie);
    const entry = (await published(`What the ${long} did today`, "Wind.", { project: "Journal" })).slice("/a/".length);
    await env.DB.prepare("update artifacts set created_at = ? where id = ?")
      .bind(`2026-0${i}-01T09:00:00Z`, entry)
      .run();
  }

  const headlines = [
    `${long} leaves on Tuesday`,
    "The boat may become blue",
    "いかだの修理が終わった",
    `What ${long} did`,
  ];
  await published("Morning paper, March 1", "<p>Wind.</p>", {
    labels: ["news"],
    closed: true,
    description: headlines.join(" · "),
  });

  const invite = crypto.randomUUID();
  await env.DB.prepare("insert into invites (token_hash, role, expires_at) values (?, 'viewer', '2999-01-01')")
    .bind(await sha256Hex(invite))
    .run();
  const secret = await send("POST", "/secrets", { label: `The gate of the harbor, ${long}` });
  // What is shown on a screen of its own, to the browser that made it: a new invite, and the code that signs a phone in.
  const shown = async (form: string) =>
    (await browserPost(form, mika.cookie, { csrf: mika.csrf })).headers.get("location")!;
  const [invited, code] = [await shown("/settings/invites"), await shown("/account/phone-link")];
  // The code is over after two minutes, and all these screens take longer than that.
  await env.DB.prepare("update login_links set expires_at = '2999-01-01'").run();

  for (const [name, address, words] of [
    ["Home", "/", "Latest pages"],
    ["The projects, on a phone", "/p/Harbor#projects", "Harbor"],
    ["A project", "/p/Harbor", "Red or blue"],
    ["The left pane, on a phone", "/p/Harbor#left", "Red or blue"],
    ["A project without anything", "/p/Cove", "COV"],
    ["A project to read", "/p/Logbook", "The 4. day"],
    ["A log", "/p/Journal", "September"],
    ["Changing a screen", "/p/Harbor?panel=ask", "Three issues"],
    ["How a screen was changed", "/p/Harbor?panel=past", "New pages"],
    ["A screen as it was", "/p/Harbor?look=0", "Red or blue"],
    ["An idea for a screen", "/p/Harbor?idea=2", "What comes after"],
    ["An idea for a screen, now", "/p/Harbor?idea=2&side=now", "In flight"],
    ["Arranging the blocks", "/p/Harbor?arrange=1&block=changed", "New from"],
    ["All pages", "/pages", "Sailing plan"],
    ["Pages with a label", "/pages?pages.label=plan", "Sailing plan"],
    ["The pages of a project", "/p/Harbor/pages", "Sailing plan"],
    ["A new page", "/new?project=Harbor", "Start writing"],
    ["A search", "/search?q=harbor", "Everything that happened"],
    ["A search without an answer", "/search?q=zeppelin", "Nothing has all of these words"],
    ["A page", page, "Leave on Tuesday"],
    ["A page of HTML", chart, "High at noon"],
    ["The comments", `${page}?comments=1`, "Who has the"],
    ["What is known of a page", `${page}?about=1`, "Labels"],
    ["Who may read a page", `${page}?access=1`, "Who sees it"],
    ["The public link of a page", `${page}?share=1`, "Public link"],
    ["The versions of a page", `${page}?versions=1`, "latest"],
    ["A page in no project", alone, "Nobody knows where"],
    ["An older version", `${page}/v/1`, "Leave on Monday"],
    ["A comparison", `${page}/diff?from=1&to=2`, "Leave on Tuesday"],
    ["The editor", `${page}/edit`, "Leave on Tuesday"],
    ["The editor of HTML", `${chart}/edit`, "High at noon"],
    ["All issues", "/issues", "Paint the boat"],
    ["Issues that wait", "/issues?issues.waiting=true", "Red or blue"],
    ["An issue beside the list", `/issues?open=${key}`, "Paint the boat"],
    ["The board", "/issues?as=board", "Paint the boat"],
    ["The board of a project", "/p/Harbor/issues?as=board", "Paint the boat"],
    ["The issues of a project", "/p/Harbor/issues", "Paint the boat"],
    ["A new issue", "/issues/new?project=Harbor", "New issue"],
    ["A new issue of some project", "/issues/new", "In which project?"],
    ["An issue", `/issues/${key}`, "Paint the boat"],
    ["An issue while one rewrites it", `/issues/${key}?edit=1`, "Paint the boat"],
    ["An issue that says nothing yet", `/issues/${empty}`, "Write a description"],
    ["An issue that is reviewed", `/issues/${oil}`, "laptop starts on it"],
    ["An issue that is reviewed and waits", `/issues/${coil}`, `once ${sail} is done`],
    ["Issues that are reviewed", "/issues?issues.reviewed=true", "Coil the ropes"],
    ["A description from before", `/issues/${empty}${was}`, "Put this back"],
    ["The review", "/p/Harbor/review", "All buoys are lit now"],
    ["The review without a report", `/p/Harbor/review?issue=${rails}`, "The last comment of an agent"],
    ["The review with something that is not right", `/p/Harbor/review?issue=${rails}`, "The second lamp says"],
    ["The review of what is received", `/p/Harbor/review?issue=${flags}`, "Received"],
    ["The review of what somebody else receives", `/p/Harbor/review?issue=${nets}`, "has not said what there is"],
    ["The review of what is not in review", `/p/Harbor/review?issue=${oil}`, "is not in review any more"],
    ["An issue in review", `/issues/${buoys}`, "All buoys are lit now"],
    ["What a pull request changes", `/issues/${buoys}?diff=${diffs}-8`, "What the lamp says"],
    [
      "What a pull request changes, in the review",
      `/p/Harbor/review?issue=${buoys}&diff=${diffs}-8`,
      "What the lamp says",
    ],
    ["A file by itself", `/issues/${buoys}?diff=${diffs}-8&file=pnpm-lock.yaml`, "All files"],
    ["Many changed files", `/issues/${buoys}?diff=${diffs}-7`, "1–30 of 43"],
    ["Changes that GitHub does not give", `/issues/${flags}?diff=${diffs}-9`, "does not open this pull request"],
    ["What there is to try", "/p/Harbor/try", "The map fills the screen"],
    ["What there is to try on any device", "/p/Harbor/try?on=*", "Nothing gives"],
    ["Nothing to try", "/p/Cove/try", "There is nothing for you to try"],
    ["A plan without anything", "/p/Cove/plan", "Nothing is planned yet"],
    ["The plan of the next sprint", "/p/Regatta/plan", "Proposed goals"],
    ["An issue of the plan, beside it", "/p/Regatta/plan?open=REG-7", "Received by"],
    ["The sprint that runs", "/p/Regatta/sprint", "Came up on the way"],
    ["The sprint that is over", "/p/Regatta/sprint?n=1", "The first boat is in the water"],
    ["A sprint of which all is done", "/p/Slipway/sprint", "All of it is done"],
    ["An issue of the sprint", "/issues/REG-2", "Which way round"],
    ["Notifications", "/notifications", "Who has the"],
    ["Activity", "/activity", "Sailing plan"],
    ["The activity of a project", "/activity?project=Harbor", "Sailing plan"],
    ["Settings", "/settings", "Computers"],
    ["Account", "/account", "Passkeys"],
    ["The code for a phone", code, "Read this with the camera"],
    ["A code for a phone that is over", "/account/phone-link", "This code does not work any more"],
    ["People", "/settings/people", "Noa"],
    ["A new invite link", invited, "Send it to one person"],
    ["An invite link that is not shown any more", "/settings/invites", "This link cannot be shown any more"],
    ["Computers", "/settings/devices", "laptop"],
    ["How pages look", "/settings/design", "Nothing written yet"],
    ["Secrets", "/settings/secrets", "The gate of the harbor"],
    ["Outside contacts", "/settings/external", "No page talks to other sites"],
    ["Search by meaning", "/settings/search", "Search goes by words"],
    ["The trash", "/settings/trash", "Bring back"],
    ["The log", "/settings/log", "Published a page"],
    ["Settings of a project", "/projects/Harbor", "Milestones"],
    ["Runs that make issues", "/projects/Harbor#runs", "Runs that make issues"],
    ["A computer that asks to publish", await asksToPublish("studio"), "studio"],
    ["A public page", link, "Leave on Tuesday"],
    ["Out of a public page", "/auth/login?next=%2Fa%2Fnothing&from=public", "This link is not public"],
    ["Signing in", "/auth/login", "Sign in with a passkey"],
    ["Signed out", "/auth/logout", "Sign in again"],
    ["An invite", `/invite/${invite}`, "Your name"],
    ["A secret", new URL(((await secret.json()) as { url: string }).url).pathname, "The gate of the harbor"],
    ["Nothing", "/a/nothing", "not"],
  ] as const)
    SCREENS.set(name, [address, words]);
});

/** What the pull requests of the harbour change, as GitHub tells it. Gives the name of the repository. */
async function changes(long: string): Promise<string> {
  const line = `const says = ${JSON.stringify(`What the lamp says to the ${long}, and to whoever else comes by at night`)};`;
  there.set("harbor/boat/pulls/8", {
    files: [
      {
        filename: `packages/harbor/src/lamps/${long.replaceAll(" ", "-")}/light-the-buoys.ts`,
        patch: `@@ -1,5 +1,6 @@
 /** 桟橋のブイの明かり。暗くなったら、ひとつずつ点ける。 */
-export const LAMPS = 10;
+export const LAMPS = 12;
+${line}
 
 export function light(buoy: Buoy): void {
   buoy.lamp.on();
@@ -120,7 +121,7 @@ export function dark(hour: number): boolean {
   // It is dark from six on.
-\treturn hour > 18;
+\treturn hour > 18 || hour < 6;
 }
\\ No newline at end of file`,
      },
      { filename: "pnpm-lock.yaml", patch: "@@ -1,2 +1,2 @@\n lockfileVersion: 9\n-lamp: 1.0.0\n+lamp: 1.1.0" },
      { filename: "docs/lamps.md", status: "added", patch: "@@ -0,0 +1,2 @@\n+# 明かり\n+夜になったら点ける。" },
      { filename: "src/night.ts", previous_filename: "src/evening.ts", status: "renamed" },
      { filename: "deploy/.env.production", patch: "@@ -1 +1 @@\n-LAMP=1\n+LAMP=2" },
      { filename: "pictures/lamp.png", status: "added" },
    ],
  });
  const files = Array.from({ length: 43 }, (_, n) => ({
    filename: `src/buoys/buoy-${n + 1}.ts`,
    patch: `@@ -${n + 1} +${n + 1} @@\n-const lamp = "${n}";\n+const lamp = "${n + 1}";`,
  }));
  there.set("harbor/boat/pulls/7", { files });
  env.GITHUB_READ_TOKEN = "reads-only";
  return "boat";
}

/** Two projects that go by sprints: Regatta is in its second one and plans the third, and Slipway is through with its first. */
async function sprints(
  long: string,
  noa: Person,
  send: (method: string, path: string, body: object) => Promise<Response>,
): Promise<void> {
  const planned = async (project: string, plan: object) => {
    const answer = await send("POST", "/sprints/plan", { project, ...plan });
    if (!answer.ok) throw new Error(await answer.text());
  };
  /** Only the owner sets a goal; what an agent says of it is a proposal. */
  const aims = async (n: number, goal: string) => {
    const form = { csrf: mika.csrf, n: `${n}`, goal };
    const { status } = await browserPost("/p/Regatta/plan/goal", mika.cookie, form);
    if (status !== 303) throw new Error(`The goal was not taken: ${status}`);
  };
  const regatta = (title: string, more: object = {}) => issue(title, { project: "Regatta", key: "REG", ...more });
  const named = (key: string, who: "doer" | "receiver") =>
    browserPost(`/issues/${key}/${who}`, mika.cookie, { csrf: mika.csrf, [who]: noa.userId });
  await issue("Grease the slip", { project: "Slipway", key: "SLI" });
  await planned("Slipway", { add: [{ key: "SLI-1" }] });
  await started("Slipway", mika);
  await changed("SLI-1", { state: "done" });

  const launch = await regatta(`Launch the ${long}`);
  await planned("Regatta", { add: [{ key: launch, why: `${long} asks for it` }] });
  await aims(1, "The first boat is in the water");
  await started("Regatta", mika);
  await changed(launch, { state: "done" });

  const course = await regatta(`Lay out the course around ${long}`, {
    decision: `Which way round ${long}?`,
    choices: ["With the sun", `Against it, as at ${long}`],
  });
  const lines = await regatta("Paint the line at the start", { priority: "high" });
  const boats = await regatta(`Count the boats that come from ${long}`);
  const judge = await regatta(`Find somebody who judges, from ${long} or from elsewhere`);
  await named(course, "receiver");
  await named(judge, "doer");
  const why = `Without it nobody at ${long} knows where to go, and half of them went home the last time`;
  await planned("Regatta", {
    add: [{ key: course, why }, { key: lines }, { key: boats, why }, { key: judge }],
  });
  await aims(2, `Whoever comes to ${long} can sail at once, and finds the way without asking`);
  await started("Regatta", mika);
  await send("POST", `/issues/${course}/work`, { session: "claude:course", state: "working", agent: "claude" });
  await changed(lines, { report: "The line is white now." });
  await changed(boats, { state: "done" });

  await regatta(`The horn of ${long} is too quiet to be heard`, { priority: "urgent" });
  const flags = await regatta(`Order flags in the colours of ${long}`, { priority: "high" });
  await named(flags, "receiver");
  for (const goal of [`Everybody at ${long} hears the horn`, "Nobody waits at the start"])
    await planned("Regatta", { goal, add: goal.startsWith("Nobody") ? [] : [{ key: flags, why }] });
}

const SIZES = { "a desk": DESK, "a tablet": TABLET, "an upright tablet": UPRIGHT, "a phone": PHONE };
const { LOOK_AT, LOOK_ONLY = "." } = process.env;

export const everyScreen = (language: string, locale: "en" | "ja") =>
  describe(`every screen in ${language}`, () => {
    for (const [size, screen] of Object.entries(SIZES))
      it(`fits on ${size}, and can be read and used there`, async () => {
        mayLog(/404/); // of "Nothing"
        const how = { ...screen, locale, deviceScaleFactor: LOOK_AT ? 2 : 1 };
        const mine = await open("/", mika, how);
        const guest = await open("/auth/login", undefined, how);
        const wrong: string[] = [];
        for (const [name, [address, words]] of SCREENS) {
          if (!name.match(LOOK_ONLY)) continue;
          const page = FOR_GUESTS.includes(name) ? guest : mine;
          await page.goto(address);
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          const shown = () =>
            Promise.all(page.frames().map((f) => f.getByText(words).filter({ visible: true }).count()));
          if (locale === "en")
            await expect.poll(async () => Math.max(...(await shown())), `${name} shows "${words}"`).toBeGreaterThan(0);
          if (LOOK_AT) await draw(page, `${name} ${size.replace(/^an? /, "")} ${locale}`);
          const found = await problems(page, { byFinger: screen !== DESK });
          wrong.push(...found.map((problem) => `${name}: ${problem}`));
        }
        expect(wrong).toEqual([]);
      });
  });

export const sameHeight = () =>
  it("has its name at the same height on a phone, so that nothing jumps from one to the next", async () => {
    mayLog(/404/); // of "Nothing"
    const page = await open("/", mika, PHONE);
    const other: string[] = [];
    for (const [name, [address]] of SCREENS) {
      if (FOR_GUESTS.includes(name)) continue;
      await page.goto(address);
      const middle = await page.evaluate(() => {
        const line = [...document.querySelectorAll(".head h1")].find((one) => one.checkVisibility());
        if (!line) return 28; // It has no header.
        const { top, height } = line.getBoundingClientRect();
        return top + height / 2 - line.closest(".head")!.getBoundingClientRect().top;
      });
      if (Math.abs(middle - 28) > 1) other.push(`${name}: ${middle}`);
    }
    expect(other).toEqual([]);
  });

async function draw(page: Page, name: string): Promise<void> {
  await settled(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const file = `${name} ${colorScheme}.png`.replaceAll(/[ ,]+/g, "-");
    await page.screenshot({ path: resolve(LOOK_AT!, file) });
  }
}
