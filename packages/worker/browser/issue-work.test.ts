/** The conversations that work on issues, as a screen that stays open follows them, and as the keys reach them. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { createDevice, signedJson, type TestDevice } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { answered, comeBack, DESK, expect, open, PHONE } from "./browser.ts";
import { beside, centre, right, send, UPRIGHT } from "./project.ts";
import { agent, issue, type Person, person } from "./seed.ts";

const DECK = "https://deck.example.com";
let mika: Person;
let sam: Person;
let laptop: TestDevice;
let desk: TestDevice;
let tower: TestDevice;

beforeAll(async () => {
  [mika, sam] = [await person("Mika", "root"), await person("Sam")];
  [laptop, desk, tower] = [await agent(), await createDevice("desk"), await createDevice("tower")];
});

/** A computer tells of a conversation on an issue. */
async function tell(key: string, report: object, by = laptop): Promise<void> {
  const answer = await signedJson(by, "POST", `/api/v1/issues/${key}/work`, report);
  if (!answer.ok) throw new Error(await answer.text());
}
/** The Deck of a computer says where it is, or that it is nowhere any more. */
const deckOf = (by: TestDevice, url: string | null) => signedJson(by, "POST", "/api/v1/issues/deck", { url });
const row = (page: Page, title: string) => centre(page).getByRole("link", { name: title });
/** What the page asks the site for from now on. */
function askedBy(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  return asked;
}
/** The reader comes back to the window, which looks for what is new, and has put it where it belongs. */
async function lookAgain(page: Page, also = /\/issues\/work/): Promise<void> {
  await Promise.all([answered(page, also), comeBack(page)]);
}

describe("a list of issues that stays open", () => {
  it("follows the conversations on its issues, and reads nothing else anew for that", async () => {
    const at = { project: "Quay", key: "QUA" };
    const crane = await issue("Repair the crane", { ...at, state: "in_progress" });
    const pier = await issue("Paint the pier", { ...at, state: "todo" });
    await tell(crane, { session: "claude:crane", state: "working", name: "Mend the crane", deck: DECK });
    const page = await open("/p/Quay/issues", mika);
    // Who hears the screen is told what the light says.
    await expect(row(page, "Repair the crane")).toHaveText(/Working on laptop/);
    await expect(row(page, "Repair the crane").locator(".at-work")).toHaveClass(/working/);
    await expect(row(page, "Paint the pier").locator(".at-work")).toHaveCount(0);

    // Something on the screen that the site knows nothing of: it is gone when the screen is drawn anew.
    await row(page, "Paint the pier").evaluate((one) => one.setAttribute("data-mine", "1"));
    const asked = askedBy(page);
    await tell(crane, { session: "claude:crane", state: "asking" });
    await tell(pier, { session: "codex:pier", state: "waiting" }, desk);
    await lookAgain(page);
    await expect(row(page, "Repair the crane")).toHaveText(/laptop asks/);
    await expect(row(page, "Repair the crane").locator(".at-work")).toHaveClass(/asking/);
    await expect(row(page, "Paint the pier")).toHaveText(/desk awaits your reply/);
    await expect(row(page, "Paint the pier")).toHaveAttribute("data-mine", "1");
    expect(asked).toEqual(["/p/Quay/pulse", "/issues/work"]);

    // A conversation that has ended leaves no mark, and what is told again asks for nothing.
    await tell(pier, { session: "codex:pier", state: "ended" }, desk);
    await lookAgain(page);
    await expect(row(page, "Paint the pier").locator(".at-work")).toHaveCount(0);
    await tell(crane, { session: "claude:crane", state: "asking" });
    await lookAgain(page, /\/pulse/);
    expect(asked).toEqual(["/p/Quay/pulse", "/issues/work", "/p/Quay/pulse", "/issues/work", "/p/Quay/pulse"]);
    await expect(row(page, "Paint the pier")).toHaveAttribute("data-mine", "1");
  });

  it("follows them on the board and in the issue that is open beside it", async () => {
    const at = { project: "Wharf", key: "WHA" };
    const nets = await issue("Mend the nets", { ...at, state: "todo" });
    await deckOf(laptop, DECK);
    const page = await open(`/p/Wharf/issues?as=board&open=${nets}`, mika);
    const pane = beside(page, nets);
    await expect(pane.getByRole("link", { name: "Start in Agent Deck" })).toHaveAttribute(
      "href",
      `${DECK}/#s=new&issue=${nets}`,
    );
    // Nothing on the way says which computer that is: who points at it, or hears it, is told.
    await expect(pane.getByRole("link", { name: "Start in Agent Deck" })).toHaveAccessibleDescription(
      "laptop · deck.example.com",
    );
    await tell(nets, { session: "claude:nets", state: "working", name: "Nets", agent: "claude", deck: DECK });
    await lookAgain(page);
    await expect(row(page, "Mend the nets")).toHaveText(/Working on laptop/);
    await expect(pane.getByRole("link", { name: /^Nets/ })).toHaveText(/laptop.*claude.*Working since/);
    await expect(pane.getByRole("link", { name: "Start another in Agent Deck" })).toBeVisible();
    await deckOf(laptop, null);
  });

  it("shows somebody invited that an issue is worked on, and not what the conversation waits for", async () => {
    const at = { project: "Mole", key: "MOL" };
    const key = await issue("Sound the channel", { ...at, state: "todo" });
    await tell(key, { session: "claude:channel", state: "asking", name: "Depths, and a private word", deck: DECK });
    const page = await open(`/p/Mole/issues?open=${key}`, sam);
    await expect(row(page, "Sound the channel")).toHaveText(/Working on laptop/);
    await expect(row(page, "Sound the channel").locator(".at-work")).toHaveClass(/working/);
    const pane = beside(page, key);
    await expect(pane.locator(".work-all")).toHaveText(/Conversations at work.*laptop.*Working since/);
    await expect(pane.locator(".work-all a")).toHaveCount(0);
    await expect(page.getByText(/private word|asks|Agent Deck/)).toHaveCount(0);
    await tell(key, { session: "claude:channel", state: "idle" });
    await lookAgain(page);
    await expect(row(page, "Sound the channel")).toHaveText(/Idle on laptop/);
    await expect(page.getByText(/private word|asks|Agent Deck/)).toHaveCount(0);
  });
});

describe("a table of issues", () => {
  const LONG =
    "Order rope for the east pier, and ask the chandler whether hemp is still to be had before the winter storms";
  /** Where the sign, the title and the mark of a line of the table stand. */
  async function placesOf(page: Page, title: string) {
    const cell = centre(page).getByRole("row", { name: title }).locator(".cell");
    const box = async (what: string) => (await cell.locator(what).boundingBox())!;
    return { sign: await box("svg"), title: await box("a"), mark: await box(".at-work") };
  }
  const asTable = (project: string) =>
    send("/fronts", {
      project,
      base: 0,
      steps: [
        { put: { id: "table", show: "list", of: "issues", as: "table", fields: ["title", "key"] }, in: "centre" },
      ],
      what: "A table",
      why: "To see it",
      asked: "Do that",
    });

  it("keeps a long title beside its sign when a conversation works on the issue, and has the mark under where the title begins", async () => {
    const at = { project: "Dock", key: "DOC" };
    const rope = await issue(LONG, { ...at, state: "in_progress" });
    await issue("Tar the bollards", { ...at, state: "todo" });
    await asTable("Dock");
    const page = await open("/p/Dock", mika);
    const line = centre(page).getByRole("row", { name: LONG });
    const before = (await line.getByRole("link").boundingBox())!;
    await tell(rope, { session: "claude:rope", state: "waiting" });
    await lookAgain(page);
    await expect(line).toHaveText(/laptop awaits your reply/);
    const { sign, title, mark } = await placesOf(page, LONG);
    // The title begins beside the sign, on its line, and takes as many lines as before: nothing but the mark is new.
    expect(title.x).toBeGreaterThan(sign.x + sign.width);
    expect(title.y).toBeLessThan(sign.y + sign.height);
    expect([title.x, title.y, title.height]).toEqual([before.x, before.y, before.height]);
    expect(Math.abs(mark.x - title.x)).toBeLessThan(1);
    expect(mark.y).toBeGreaterThanOrEqual(title.y + title.height);
  });

  it("has the mark under where the title begins on a phone too, where the line of a table is a row", async () => {
    const at = { project: "Basin", key: "BAS" };
    const rope = await issue(LONG, { ...at, state: "in_progress" });
    const nets = await issue("Mend the nets", { ...at, state: "todo" });
    await tell(rope, { session: "claude:rope", state: "waiting" });
    await tell(nets, { session: "claude:nets", state: "working" });
    await asTable("Basin");
    const page = await open("/p/Basin", mika, PHONE);
    for (const name of [LONG, "Mend the nets"]) {
      const { sign, title, mark } = await placesOf(page, name);
      expect(title.x).toBeGreaterThan(sign.x + sign.width);
      expect(title.y).toBeLessThan(sign.y + sign.height);
      expect(Math.abs(mark.x - title.x)).toBeLessThan(1);
      expect(mark.y).toBeGreaterThanOrEqual(title.y + title.height);
    }
  });
});

describe("the issues of all projects", () => {
  /** The colour of the light of a conversation, as it is drawn. */
  const light = (row: ReturnType<typeof centre>) =>
    row.locator(".at-work > i").evaluate((dot) => getComputedStyle(dot).backgroundColor);

  it("show a conversation that works with a light in the colour of its project, which none that asks has", async () => {
    const at = { project: "Lock", key: "LOC" };
    const gate = await issue("Open the gate", { ...at, state: "todo" });
    const sluice = await issue("Clear the sluice", { ...at, state: "todo" });
    await tell(gate, { session: "claude:gate", state: "working" });
    await tell(sluice, { session: "claude:sluice", state: "asking" });
    const inProject = await open("/p/Lock/issues", mika);
    const colour = await light(row(inProject, "Open the gate"));
    const ink = await light(row(inProject, "Clear the sluice"));
    expect(colour).not.toBe(ink);

    for (const path of ["/issues", "/issues?as=board"]) {
      const page = await open(path, mika);
      expect(await light(row(page, "Open the gate")), path).toBe(colour);
      expect(await light(row(page, "Clear the sluice")), path).toBe(ink);
      // The other one begins to work while the screen stays open: its light is put anew, in that colour.
      await tell(sluice, { session: "claude:sluice", state: "working" });
      await lookAgain(page);
      await expect(row(page, "Clear the sluice").locator(".at-work")).toHaveClass(/working/);
      expect(await light(row(page, "Clear the sluice")), path).toBe(colour);
      await tell(sluice, { session: "claude:sluice", state: "asking" });
    }
  });
});

describe("a conversation that has gone silent", () => {
  it("says so after the computer's name in a row, and under it on a card, in one piece and with no dot left over", async () => {
    const at = { project: "Mooring", key: "MOO" };
    const hawser = await issue("Splice the hawser", { ...at, state: "backlog" });
    await tell(hawser, { session: "claude:hawser", state: "asking" }, tower);
    await env.DB.prepare("update issue_work set heard_at = ? where session = 'claude:hawser'")
      .bind(new Date(Date.now() - 20 * 36e5).toISOString())
      .run();
    for (const [locale, says] of [
      ["en-US", /^\s*· no word since (yesterday|[\d:]+)$/],
      ["ja-JP", /^\s*· (昨日|[\d:]+)から知らせがない$/],
    ] as const) {
      /** Where the name, the dot and what is said stand in the mark, and how many lines that is said in. */
      const pieces = async (path: string, screen: object = DESK) => {
        const page = await open(path, mika, { ...screen, locale });
        const mark = row(page, "Splice the hawser").locator(".at-work");
        await expect(mark).toHaveText(/^tower · /);
        const said = mark.locator("span", { hasText: says });
        await expect(said).toHaveCount(1);
        // The boxes of a piece that is broken begin at more than one height.
        const tops = await said.evaluate((one) => [...one.getClientRects()].map((box) => Math.round(box.top)));
        const box = async (of: Locator) => (await of.boundingBox())!;
        return {
          lines: new Set(tops).size,
          whole: await box(mark),
          name: await box(mark.getByText("tower")),
          dot: await box(mark.getByText("·", { exact: true })),
          said: await box(said),
          card: await box(row(page, "Splice the hawser")),
          // What lies before the edge of the mark is cut off.
          cut: await mark.evaluate((one) => getComputedStyle(one).overflowX),
        };
      };
      // A row has room for all of it in a line: the dot stands between the name and what is said.
      const inRow = await pieces("/p/Mooring/issues");
      expect(inRow.lines, locale).toBe(1);
      expect(Math.abs(inRow.said.y - inRow.name.y), locale).toBeLessThan(4);
      expect(inRow.dot.x, locale).toBeGreaterThanOrEqual(inRow.name.x + inRow.name.width - 0.5);
      expect(inRow.dot.x, locale).toBeGreaterThanOrEqual(inRow.whole.x);
      // A card has not: what is said stands under the name, at its edge, and the dot before that edge is not drawn.
      const onCard = await pieces("/p/Mooring/issues?as=board");
      expect(onCard.lines, locale).toBe(1);
      expect(onCard.said.y, locale).toBeGreaterThanOrEqual(onCard.name.y + onCard.name.height - 4);
      expect(onCard.dot.x + onCard.dot.width, locale).toBeLessThanOrEqual(onCard.whole.x + 0.5);
      expect(onCard.cut, locale).toBe("clip");
      // Among the cards of all projects on a tablet a line is too short for it: there it is broken, and stays on the card.
      const narrow = await pieces("/issues?as=board", UPRIGHT);
      expect(narrow.said.y, locale).toBeGreaterThanOrEqual(narrow.name.y + narrow.name.height - 4);
      expect(narrow.dot.x + narrow.dot.width, locale).toBeLessThanOrEqual(narrow.whole.x + 0.5);
      for (const { said, card } of [onCard, narrow])
        expect(said.x + said.width, locale).toBeLessThanOrEqual(card.x + card.width - 8);
    }
  });
});

describe("the screen of an issue", () => {
  it("has the way into the Deck of a conversation for the keys, and says where it leads", async () => {
    const at = { project: "Jetty", key: "JET" };
    const key = await issue("Tar the bollards", { ...at, state: "in_progress" });
    await tell(key, {
      session: "claude:tar",
      state: "asking",
      name: "Tar and brushes",
      agent: "claude",
      branch: "tar-the-bollards",
      deck: DECK,
    });
    await tell(key, { session: "codex:tar", state: "working" }, desk);
    await deckOf(desk, "http://desk.example:7844");
    const page = await open(`/issues/${key}`, mika);
    const pane = right(page);
    const into = pane.getByRole("link", { name: /^Tar and brushes/ });
    await expect(into).toHaveAttribute("href", `${DECK}/#s=claude%3Atar`);
    await expect(into).toHaveAttribute("rel", /\bnoreferrer\b/);
    await expect(into).toHaveAccessibleName(/^Tar and brushes laptop claude tar-the-bollards Asks since \d+:\d\d$/);
    await expect(into).toHaveAccessibleDescription("Opens in Agent Deck");
    // One whose Deck is not known is named, and is no link.
    await expect(pane.getByText("Conversation on desk")).toBeVisible();
    await expect(pane.locator(".work-all a.row")).toHaveCount(1);

    // The keys alone: the way in is reached, and so is the way to begin another one.
    await page.getByRole("heading", { name: "Tar the bollards" }).click();
    const reached: string[] = [];
    for (let k = 0; k < 40 && reached.length < 2; k++) {
      await page.keyboard.press("Tab");
      const name = await page.evaluate(() => {
        const at = document.activeElement;
        return at?.closest(".work-all") ? (at.textContent ?? "").trim() : "";
      });
      if (name && !reached.includes(name)) reached.push(name);
    }
    expect(reached.map((name) => name.slice(0, 15))).toEqual(["Tar and brushes", "Start another i"]);
    const start = pane.getByRole("link", { name: "Start another in Agent Deck" });
    await expect(start).toBeFocused();
    await expect(start).toHaveAttribute("href", `http://desk.example:7844/#s=new&issue=${key}`);
    await expect(start).toHaveAttribute("rel", /\bnoreferrer\b/);
    await expect(start).toHaveAccessibleDescription("desk · desk.example:7844");

    // It follows the conversation while it stays open, and whoever is on the link stays on it.
    await into.focus();
    await tell(key, { session: "claude:tar", state: "waiting" });
    await lookAgain(page);
    await expect(into).toHaveText(/Awaits your reply since/);
    await expect(into).toBeFocused();
    await deckOf(desk, null);
  });

  it("has them under what it is about on a phone", async () => {
    const at = { project: "Slipway", key: "SLI" };
    const key = await issue("Grease the rails", { ...at, state: "todo" });
    await tell(key, { session: "claude:rails", state: "waiting", name: "Rails", deck: DECK });
    const page = await open(`/issues/${key}`, mika, PHONE);
    const into = centre(page).getByRole("link", { name: /^Rails/ });
    await expect(into).toBeVisible();
    await expect(into).toHaveText(/laptop.*Awaits your reply since/);
    const { width } = (await into.boundingBox())!;
    expect(width).toBeLessThanOrEqual(390);
  });
});
