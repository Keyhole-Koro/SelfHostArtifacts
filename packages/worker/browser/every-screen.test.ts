/** What holds on every screen of the site, at each size, in light and in dark, whatever it looks like. */
import { beforeAll, describe, it } from "@artifact/testing";
import { sha256Hex } from "../src/core/encoding.ts";
import { browserGet, browserPost, signedFetch, signedJson } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { DESK, expect, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { problems } from "./checks.ts";
import { agent, asksToPublish, changed, issue, type Person, person, published } from "./seed.ts";
import { STILL_OLD, TOO_FAINT, TOO_SMALL } from "./todays-look.ts";

let mika: Person;

/** Each screen: its address, and words on it by which one sees that it is there. */
const SCREENS = new Map<string, [address: string, words: string]>();
/** Those that one sees without signing in. */
const FOR_GUESTS = ["A public page", "Signing in", "An invite", "A secret"];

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
  await person(`Noa ${long}`);
  const device = await agent();
  const send = (method: string, path: string, body: object) => signedJson(device, method, `/api/v1${path}`, body);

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
  await browserPost(`${page}/share`, mika.cookie, { csrf: mika.csrf });
  const [shared] = /\/s\/[\w-]+\/[\w-]+/.exec(await (await browserGet(`${page}?share=1`, mika.cookie)).text())!;
  await send("POST", `/artifacts/${id}/comments`, { body: `Who has the ${long}?`, quote: "take the lamp" });

  const key = await issue("Paint the boat", {
    body: plan,
    labels: ["Boat", long.slice(0, 30)],
    priority: "urgent",
    decision: `Red or blue, ${long}?`,
    choices: ["Red", long],
  });
  await issue(`Mend the sail before anything else is done with ${long}`, { state: "in_progress", priority: "high" });
  await issue("Count whales", { state: "backlog", parent: key });
  await send("POST", `/issues/${key}/comments`, { body: `Blue is ${long}.` });
  await issue("Light the lamp", { project: "Lantern", key: "LAN" });
  const empty = await issue("Look at the sky", { body: `Bring ${long}.` });
  await changed(empty, { body: "" });
  const was = /\/was\/[\w-]+/.exec(await (await browserGet(`/issues/${empty}`, mika.cookie)).text())![0];

  const invite = crypto.randomUUID();
  await env.DB.prepare("insert into invites (token_hash, role, expires_at) values (?, 'viewer', '2999-01-01')")
    .bind(await sha256Hex(invite))
    .run();
  const secret = await send("POST", "/secrets", { label: `The gate of the harbor, ${long}` });

  for (const [name, address, words] of [
    ["Home", "/", "Latest pages"],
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
    ["A description from before", `/issues/${empty}${was}`, "Put this back"],
    ["Notifications", "/notifications", "Who has the"],
    ["Activity", "/activity", "Sailing plan"],
    ["The activity of a project", "/activity?project=Harbor", "Sailing plan"],
    ["Settings", "/settings", "Computers"],
    ["Account", "/account", "Passkeys"],
    ["People", "/settings/people", "Noa"],
    ["Computers", "/settings/devices", "laptop"],
    ["How pages look", "/settings/design", "Nothing written yet"],
    ["Secrets", "/settings/secrets", "The gate of the harbor"],
    ["Outside contacts", "/settings/external", "No page talks to other sites"],
    ["Search by meaning", "/settings/search", "Search goes by words"],
    ["The trash", "/settings/trash", "Bring back"],
    ["The log", "/settings/log", "Published a page"],
    ["Settings of a project", "/projects/Harbor", "Milestones"],
    ["A computer that asks to publish", await asksToPublish("studio"), "studio"],
    ["A public page", shared, "Leave on Tuesday"],
    ["Signing in", "/auth/login", "Sign in with a passkey"],
    ["An invite", `/invite/${invite}`, "Your name"],
    ["A secret", new URL(((await secret.json()) as { url: string }).url).pathname, "The gate of the harbor"],
    ["Nothing", "/a/nothing", "not"],
  ] as const)
    SCREENS.set(name, [address, words]);
});

describe("every screen", () => {
  for (const [size, screen] of Object.entries({ "a desk": DESK, "a tablet": TABLET, "a phone": PHONE })) {
    it(`fits on ${size}, and can be read and used there`, async () => {
      mayLog(/404|focus-without-user-activation/); // of "Nothing", and of the editor of HTML, which wants the focus
      const mine = await open("/", mika, screen);
      const guest = await open("/auth/login", undefined, screen);
      const wrong: string[] = [];
      for (const [name, [address, words]] of SCREENS) {
        const page = FOR_GUESTS.includes(name) ? guest : mine;
        await page.goto(address);
        const shown = () => Promise.all(page.frames().map((f) => f.getByText(words).filter({ visible: true }).count()));
        await expect.poll(async () => Math.max(...(await shown())), `${name} shows "${words}"`).toBeGreaterThan(0);
        const today = STILL_OLD.has(name) && { small: TOO_SMALL, faint: TOO_FAINT };
        const found = await problems(page, { byFinger: screen !== DESK, ...today });
        wrong.push(...found.map((problem) => `${name}: ${problem}`));
      }
      expect(wrong).toEqual([]);
    });
  }

  it("fits in Japanese on a phone as well, if it speaks it", async () => {
    mayLog(/404/);
    const japanese = { ...PHONE, locale: "ja" };
    const [mine, guest] = [await open("/", mika, japanese), await open("/auth/login", undefined, japanese)];
    const wrong: string[] = [];
    for (const [name, [address]] of SCREENS) {
      if (STILL_OLD.has(name)) continue;
      const page = FOR_GUESTS.includes(name) ? guest : mine;
      await page.goto(address);
      await expect(page.locator("html")).toHaveAttribute("lang", "ja");
      wrong.push(...(await problems(page, { byFinger: true })).map((problem) => `${name}: ${problem}`));
    }
    expect(wrong).toEqual([]);
  });
});
