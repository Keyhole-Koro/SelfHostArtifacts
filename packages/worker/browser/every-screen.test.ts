/** What holds on every screen of the site, at each size, in light and in dark, whatever it looks like. */
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { sha256Hex } from "../src/core/encoding.ts";
import { browserGet, browserPost, signedFetch, signedJson } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { DESK, expect, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { agent, asksToPublish, issue, type Person, person, published } from "./seed.ts";
import { TOO_FAINT, TOO_SMALL } from "./todays-look.ts";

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
  await browserPost("/watch", mika.cookie, { csrf: mika.csrf, page: id });
  await browserPost(`${page}/share`, mika.cookie, { csrf: mika.csrf });
  const [shared] = /\/s\/[\w-]+\/[\w-]+/.exec(await (await browserGet(page, mika.cookie)).text())!;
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

  const invite = crypto.randomUUID();
  await env.DB.prepare("insert into invites (token_hash, role, expires_at) values (?, 'viewer', '2999-01-01')")
    .bind(await sha256Hex(invite))
    .run();
  const secret = await send("POST", "/secrets", { label: `The gate of the harbor, ${long}` });

  for (const [name, address, words] of [
    ["All projects", "/", "Harbor"],
    ["A project", "/?project=Harbor", "Sailing plan"],
    ["A label", "/?label=plan", "Sailing plan"],
    ["A search", "/search?q=harbor", "Everything that happened"],
    ["A search without an answer", "/search?q=zeppelin", "No page"],
    ["A page", page, "Leave on Tuesday"],
    ["A page of HTML", chart, "High at noon"],
    ["The comments", `${page}?comments=1`, "Who has the"],
    ["An older version", `${page}/v/1`, "Leave on Monday"],
    ["A comparison", `${page}/diff?from=1&to=2`, "Leave on Tuesday"],
    ["The editor", `${page}/edit`, "Leave on Tuesday"],
    ["The editor of HTML", `${chart}/edit`, "High at noon"],
    ["Issues", "/issues", "Paint the boat"],
    ["The board", "/issues?view=board", "Paint the boat"],
    ["A new issue", "/issues/new?project=Harbor", "New issue"],
    ["An issue", `/issues/${key}`, "Paint the boat"],
    ["Settings of issues", "/issues/settings", "Milestones"],
    ["Notifications", "/notifications", "Who has the"],
    ["Activity", "/activity", "Sailing plan"],
    ["Settings", "/settings", "The gate of the harbor"],
    ["Settings of a project", "/projects/Harbor", "Members"],
    ["Account", "/account", "Passkeys"],
    ["A computer that asks to publish", await asksToPublish("studio"), "studio"],
    ["A public page", shared, "Leave on Tuesday"],
    ["Signing in", "/auth/login", "Sign in with a passkey"],
    ["An invite", `/invite/${invite}`, "Your name"],
    ["A secret", new URL(((await secret.json()) as { url: string }).url).pathname, "The gate of the harbor"],
    ["Nothing", "/a/nothing", "not"],
  ] as const)
    SCREENS.set(name, [address, words]);
});

/** Runs in the page: whether one has to scroll sideways. */
function tooWide(): string[] {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth > clientWidth ? [`is ${scrollWidth} px wide where ${clientWidth} are to be seen`] : [];
}

/** Runs in the page: what a finger would miss, which hits a place about 32 px wide. */
function tooSmall(known: string): string[] {
  const missed = [];
  // A link in a sentence is as high as its line.
  const all = "a[href]:not(p a), button, summary, select, textarea, input:not([type=hidden], [type=file])";
  for (const target of document.querySelectorAll<HTMLElement>(all)) {
    if (target.matches(known) || !target.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    target.scrollIntoView({ block: "center", inline: "center" });
    const { x, y, width, height } = target.getBoundingClientRect();
    const hit = (right: number, down: number) => {
      const at = document.elementFromPoint(x + width / 2 + right, y + height / 2 + down);
      return at && (target.contains(at) || at.closest("label")?.control === target);
    };
    if (hit(-15.5, 0) && hit(15.5, 0) && hit(0, -15.5) && hit(0, 15.5)) continue;
    const { tagName, className, ariaLabel, textContent } = target;
    missed.push(`${tagName}.${className} "${ariaLabel ?? textContent?.trim()}" is ${width | 0} x ${height | 0} px`);
  }
  return missed;
}

/** Runs in the page: text that is too much like what is behind it (WCAG 2.2, 1.4.3). */
function tooFaint(known: string): string[] {
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  /** Paints over what is there, and gives how light it is then, from 0 to 1. */
  const paint = (colour: string, opacity = 1): number => {
    pixel.globalAlpha = opacity;
    pixel.fillStyle = colour;
    pixel.fillRect(0, 0, 1, 1);
    const [red, green, blue] = Array.from(pixel.getImageData(0, 0, 1, 1).data, (value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const faint = new Set<string>();
  const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const words = texts.currentNode.textContent!.trim();
    const element = texts.currentNode.parentElement!;
    if (!/[\p{L}\p{N}]/u.test(words) || element.closest(`:disabled, option, ${known}`)) continue;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const around = [];
    for (let at: Element | null = element; at; at = at.parentElement) around.unshift(getComputedStyle(at));
    let behind = paint(isDark ? "black" : "white");
    for (const { backgroundColor } of around) behind = paint(backgroundColor);
    const { color, fontSize, fontWeight } = around.at(-1)!;
    const text = paint(
      color,
      around.reduce((opacity, style) => opacity * Number(style.opacity), 1),
    );
    const contrast = (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05);
    const isLarge = Number.parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24);
    if (contrast < (isLarge ? 3 : 4.5))
      faint.add(`"${words}" has a contrast of ${contrast.toFixed(1)} in the ${isDark ? "dark" : "light"}`);
  }
  return [...faint];
}

/** Of what a screen reader says, the controls that it can only call "button" or "link". */
function nameless(heard: string): string[] {
  // To do: checkboxes too. In the text of a page or an issue they have no name yet.
  const lines = heard.matchAll(/^\s*- (button|link|textbox|searchbox|combobox|radio|img)(?: \[.*\])*:?$/gm);
  return Array.from(lines, ([, kind]) => `there is a ${kind} without a name`);
}

async function problems(page: Page, byFinger: boolean): Promise<string[]> {
  const found = (await Promise.all(page.frames().map((frame) => frame.evaluate(tooWide)))).flat();
  // What is in the frame of an editor is the work of others.
  const own = page.url().endsWith("/edit") ? [page.mainFrame()] : page.frames();
  for (const frame of own) {
    found.push(...nameless(await frame.locator("body").ariaSnapshot()));
    if (byFinger) found.push(...(await frame.evaluate(tooSmall, TOO_SMALL)));
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      found.push(...(await frame.evaluate(tooFaint, TOO_FAINT)));
    }
  }
  return found;
}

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
        wrong.push(...(await problems(page, screen !== DESK)).map((problem) => `${name}: ${problem}`));
      }
      expect(wrong).toEqual([]);
    });
  }
});
