/** The screen of a project: working on it, changing it, and answering what agents propose. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { signedFetch } from "../test/support/helpers.ts";
import { DESK, expect, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { problems } from "./checks.ts";
import {
  askAtTheRight,
  asked,
  bar,
  blocks,
  centre,
  change,
  choose,
  follow,
  left,
  panel,
  press,
  project,
  pull,
  right,
  said,
  search,
  send,
  titles,
  UPRIGHT,
} from "./project.ts";
import { agent, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

describe("the screen of a project", () => {
  it("opens an issue beside the lists, which stay where they are", async () => {
    await project("Harbor", "HAR");
    const page = await open("/p/Harbor", mika);
    const row = centre(page).getByRole("link", { name: "Paint the pier" });
    const before = (await row.boundingBox())!;
    await row.click();
    const beside = page.getByRole("complementary", { name: "HAR-2" });
    await expect(beside.getByRole("heading", { name: "Paint the pier" })).toBeVisible();
    await expect(page).toHaveURL(/\/p\/Harbor\?open=HAR-2$/);
    expect((await row.boundingBox())!.y).toBe(before.y);

    await page.reload();
    await expect(beside).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(beside).toHaveCount(0);
    await page.goBack();
    await expect(beside).toBeVisible();
  });

  it("tells whoever only hears it where an issue stands, and runs a title in its own direction", async () => {
    await project("Berth", "BER");
    await issue("שלום!", { project: "Berth", key: "BER", state: "todo" });
    const page = await open("/p/Berth", mika);
    await expect(centre(page).getByRole("link", { name: "In progress Repair the crane" })).toBeVisible();
    await expect(centre(page).getByText("שלום!")).toHaveCSS("direction", "rtl");
  });

  it("takes the answer to a question with one press, and says where it went", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock", mika);
    await choose(centre(page), "Steel");
    await expect(said(page)).toContainText("DOC-3 is answered");
    await expect(centre(page).getByText("Hemp or steel?")).toHaveCount(0);
    await follow(said(page), "Open");
    await expect(page.getByRole("complementary", { name: "DOC-3" })).toContainText("Steel");
  });

  it("is narrowed by what is picked, and shows what that is", async () => {
    await project("Pier", "PIE");
    await issue("Sweep the deck", { project: "Pier", key: "PIE", labels: ["Cleaning"], state: "todo" });
    await change("Pier", 0, [{ put: { id: "kinds", show: "pick", of: "issues", field: "label" }, in: "left" }], asked);
    const page = await open("/p/Pier", mika);
    await expect(centre(page).getByRole("link", { name: "Paint the pier" })).toBeVisible();
    await follow(left(page), /Cleaning/);
    await expect(centre(page).getByRole("link", { name: "Paint the pier" })).toHaveCount(0);
    await expect(centre(page).getByRole("link", { name: "Sweep the deck" })).toBeVisible();

    await page.setViewportSize(PHONE.viewport);
    await follow(centre(page).getByRole("group", { name: "Label" }), /^All/);
    await expect(centre(page).getByRole("link", { name: "Paint the pier" })).toBeVisible();
  });

  it("folds its panes, and keeps them so in this browser", async () => {
    await project("Wharf", "WHA");
    const page = await open("/p/Wharf", mika);
    const fold = page.getByRole("button", { name: "Left pane" });
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await fold.click();
    await expect(left(page)).toBeHidden();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await page.reload();
    await expect(left(page)).toBeHidden();
    await fold.click();
    await expect(left(page)).toBeVisible();
  });

  it("opens on a phone with the sheet that the address names", async () => {
    await project("Strand", "STR");
    for (const [name, sheet] of [
      ["left", left],
      ["projects", (page: Page) => page.getByRole("navigation", { name: "Projects" })],
    ] as const) {
      const page = await open(`/p/Strand#${name}`, mika, PHONE);
      await expect(sheet(page)).toBeInViewport();
      await page.close();
    }
  });

  it("has its panes as sheets on a phone, which are pulled down", async () => {
    await project("Marina", "MAR");
    await project("Inlet", "INL");
    const page = await open("/p/Marina", mika, PHONE);
    await expect(left(page)).toBeHidden();
    const menu = page.getByRole("navigation", { name: "Menu" });
    await follow(menu, "All");
    await expect(left(page).getByText("Map of the harbour")).toBeInViewport();
    await pull(left(page).getByRole("link", { name: "Close" }), 0, 220);
    await expect(left(page)).toBeHidden();

    await centre(page).getByRole("link", { name: "Repair the crane" }).click();
    const sheet = page.getByRole("complementary", { name: "MAR-1" });
    await expect(sheet).toBeInViewport();
    await pull(sheet.getByRole("link", { name: "Close" }).first(), 0, 260);
    await expect(sheet).toHaveCount(0);

    await page.getByRole("banner").getByRole("link", { name: "Marina" }).click();
    await follow(page.getByRole("navigation", { name: "Projects" }), "Inlet");
    await expect(page).toHaveURL(/\/p\/Inlet$/);
  });
});

describe("a screen that stays open", () => {
  /** The window with a clock of its own, on which half a minute can pass at once. */
  async function stays(path: string, screen = DESK): Promise<Page> {
    const page = await open("about:blank", mika, screen);
    await page.clock.install();
    await page.goto(path);
    return page;
  }
  const halfAMinute = (page: Page) => page.clock.runFor(31_000);

  it("follows what agents do, and what one reads stays in its place", async () => {
    await project("Quay", "QUA");
    for (let k = 1; k <= 30; k++) await issue(`Barrel ${k}`, { project: "Quay", key: "QUA", state: "todo" });
    const page = await stays("/p/Quay/issues");
    await issue("Lift the anchor", { project: "Quay", key: "QUA", state: "in_progress" });
    await halfAMinute(page);
    await expect(centre(page).getByText("Lift the anchor")).toBeInViewport();

    const reading = centre(page).getByRole("link", { name: "Barrel 5" });
    await reading.scrollIntoViewIfNeeded();
    const { y } = (await reading.boundingBox())!;
    await issue("Hoist the flag", { project: "Quay", key: "QUA", state: "in_progress" });
    await halfAMinute(page);
    await expect(centre(page).getByText("Hoist the flag")).toBeAttached();
    expect(Math.abs((await reading.boundingBox())!.y - y)).toBeLessThan(2);
  });

  it("leaves alone what one is writing, and an open menu", async () => {
    await project("Reef", "REE");
    const page = await stays("/p/Reef?panel=ask");
    const words = panel(page).getByRole("textbox");
    await words.fill("Put the map");
    await issue("Lift the anchor", { project: "Reef", key: "REE", state: "in_progress" });
    await halfAMinute(page);
    await expect(words).toHaveValue("Put the map");
    await expect(centre(page).getByText("Lift the anchor")).toHaveCount(0);
    await words.fill("");
    await halfAMinute(page);
    await expect(centre(page).getByText("Lift the anchor")).toBeVisible();
  });

  it("leaves the pane open that one has asked for", async () => {
    await project("Cove", "COV");
    const page = await stays("/p/Cove", UPRIGHT);
    await press(page, "Left pane");
    await issue("Lift the anchor", { project: "Cove", key: "COV", state: "in_progress" });
    await halfAMinute(page);
    await expect(centre(page).getByText("Lift the anchor")).toBeVisible();
    await expect(left(page)).toBeVisible();
  });

  it("stays as it is without a network, and after one has signed out", async () => {
    await project("Shoal", "SHO");
    const page = await stays("/p/Shoal");
    mayLog(/Failed to load resource/);
    await page.context().setOffline(true);
    await issue("Lift the anchor", { project: "Shoal", key: "SHO", state: "in_progress" });
    await halfAMinute(page);
    await expect(centre(page).getByText("Repair the crane")).toBeVisible();
    await page.context().setOffline(false);
    await page.context().clearCookies();
    await halfAMinute(page);
    await expect(centre(page).getByText("Repair the crane")).toBeVisible();
    await expect(page).toHaveURL(/\/p\/Shoal$/);
  });

  it("is there with the network when the way back could not reach it", async () => {
    await project("Mooring", "MOO");
    const page = await stays("/p/Mooring");
    await follow(page.getByRole("navigation", { name: "In this project" }), "Issues");
    await expect(search(page)).toBeVisible();
    await page.reload(); // It has not kept the screen before any more.
    mayLog(/Failed to load resource/);
    await page.context().setOffline(true);
    await page.goBack();
    await expect(said(page)).toContainText("cannot be reached");
    await page.context().setOffline(false);
    await halfAMinute(page);
    await expect(centre(page).getByText("Hemp or steel?")).toBeVisible();
  });
});

describe("the full lists of a project", () => {
  it("find while one writes, and one step back leads to where one began", async () => {
    await project("Jetty", "JET");
    const page = await open("/p/Jetty/issues", mika);
    await search(page).pressSequentially("paint");
    await expect.poll(() => titles(page)).toEqual(["Paint the pier"]);
    await expect(page).toHaveURL(/\/issues\?q=paint$/);
    await expect(search(page)).toBeFocused();
    await search(page).pressSequentially(" crane");
    await expect(centre(page).getByText("Nothing fits.")).toBeVisible();
    await expect(search(page)).toHaveValue("paint crane");
    await follow(centre(page), "Show all");
    await expect(search(page)).toHaveValue("");
    await expect.poll(() => titles(page)).toHaveLength(3);
    await page.goBack();
    await expect(search(page)).toHaveValue("paint crane");
    await page.goBack();
    await expect(page).toHaveURL(/\/issues$/);
    await expect(search(page)).toHaveValue("");
  });

  it("wait for the end of a word that is still being put together", async () => {
    await project("Landing", "LAN");
    const page = await open("/p/Landing/issues", mika);
    /** What the browser says while somebody writes Japanese. */
    const write = (value: string, event: string, isComposing: boolean) =>
      search(page).evaluate(
        (field: HTMLInputElement, [value, event, isComposing]) => {
          field.value = value;
          field.dispatchEvent(new InputEvent(event, { bubbles: true, isComposing }));
        },
        [value, event, isComposing] as const,
      );
    await write("くれ", "input", true);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/issues$/);
    await write("クレーン", "compositionend", false);
    await expect(page).toHaveURL(`/p/Landing/issues?q=${encodeURIComponent("クレーン")}`);
  });

  it("are narrowed in a menu, which closes with the choice", async () => {
    await project("Mole", "MOL");
    await issue("Sweep the deck", { project: "Mole", key: "MOL", labels: ["Cleaning"], state: "todo" });
    const page = await open("/p/Mole/issues", mika);
    const filter = centre(page).locator("summary", { hasText: "Filter" });
    await filter.click();
    await follow(centre(page), /^Cleaning/);
    await expect.poll(() => titles(page)).toEqual(["Sweep the deck"]);
    await expect(centre(page).getByRole("region", { name: "Label" })).toBeHidden();
    await expect(filter).toBeFocused();
    await follow(centre(page), "Show all again, not only Cleaning");
    await expect.poll(() => titles(page)).toHaveLength(4);
    await filter.click();
    await page.keyboard.press("Escape");
    await expect(centre(page).getByRole("region", { name: "Label" })).toBeHidden();
  });

  it("stay beside an issue whose state is changed, and undone", async () => {
    await project("Slip", "SLI");
    const page = await open("/p/Slip/issues?issues.state=todo", mika);
    await follow(centre(page), "Paint the pier");
    const beside = page.getByRole("complementary", { name: "SLI-2" });
    await beside.locator("summary", { hasText: "Not begun" }).click();
    await press(beside, "In review");
    await expect(said(page)).toContainText("SLI-2 is now in “In review”");
    await expect(beside.locator("summary", { hasText: "In review" })).toBeVisible();
    await expect.poll(() => titles(page)).toEqual(["Which rope?"]);
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    await expect.poll(() => titles(page)).toEqual(["Paint the pier", "Which rope?"]);
  });

  it("go on in parts, each of which begins at its top", async () => {
    await project("Weir", "WEI");
    for (let i = 1; i <= 50; i++) await issue(`Stone ${i}`, { project: "Weir", key: "WEI", state: "backlog" });
    const page = await open("/p/Weir/issues", mika);
    await follow(centre(page), "Next");
    await expect.poll(() => titles(page)).toEqual(["Stone 3", "Stone 2", "Stone 1"]);
    await expect(centre(page).getByRole("heading", { name: "Issues" })).toBeInViewport();
    await follow(centre(page), "Previous");
    await expect.poll(() => titles(page)).toHaveLength(50);
  });
});

describe("changing the screen of a project", () => {
  it("leaves words for the next agent, which can be taken away again", async () => {
    await project("Quay", "QUA");
    const page = await open("/p/Quay", mika);
    await follow(page, "Change");
    await follow(panel(page), "Put the latest pages on the right");
    const field = panel(page).getByRole("textbox", { name: "What should change?" });
    await expect(field).toHaveValue("Put the latest pages on the right");
    await field.press("End");
    await field.pressSequentially(", please");
    await press(panel(page), "Send");
    await expect(said(page)).toHaveText("Kept for the next agent");
    const kept = panel(page).getByRole("listitem");
    await expect(kept).toContainText("Put the latest pages on the right, please");
    await expect(field).toHaveValue("");
    await press(kept, "Take away");
    await expect(kept).toHaveCount(0);
  });

  it("shows an idea beside what is there; a no with its reason can be taken back", async () => {
    await project("Ferry", "FER");
    await change("Ferry", 0, askAtTheRight, { why: "The work is what you look for" });
    const page = await open("/p/Ferry", mika);
    await expect(blocks(right(page))).toHaveCount(0);
    await follow(centre(page), "Preview");
    await expect(blocks(right(page))).toContainText(["Waiting for you"]);
    const compare = bar(page, "Compare");
    await expect(compare).toContainText("The work is what you look for");
    await follow(compare, "Now");
    await expect(blocks(centre(page))).toContainText(["Waiting for you"]);
    await follow(compare, "Proposal");

    await compare.getByText("No, thanks").first().click();
    await compare.getByRole("textbox", { name: "Why not? (optional)" }).fill("I answer first");
    await press(compare, "No, thanks");
    await expect(compare).toHaveCount(0);
    await expect(centre(page).getByText("An agent proposes")).toHaveCount(0);
    const { history } = (await (await signedFetch(await agent(), "GET", "/api/v1/fronts?project=Ferry")).json()) as any;
    expect(history[0]).toMatchObject({ state: "turned_down", answer: "I answer first" });
    await press(said(page), "Undo");
    await expect(centre(page).getByText("An agent proposes")).toBeVisible();

    const phone = await open("/p/Ferry?idea=1", mika, PHONE);
    await bar(phone, "Compare").getByText("No, thanks").first().click();
    await bar(phone, "Compare").getByRole("textbox").fill("Not on a phone");
    await press(bar(phone, "Compare"), "No, thanks");
    await expect(said(phone)).toBeVisible();
  });

  it("uses an idea, and undoes that", async () => {
    await project("Canal", "CAN");
    await change("Canal", 0, askAtTheRight);
    const page = await open("/p/Canal?idea=1", mika);
    await press(page, "Use it");
    await expect(said(page)).toContainText("The screen is changed");
    await expect(blocks(right(page))).toContainText(["Waiting for you"]);
    await press(said(page), "Undo");
    await expect(blocks(right(page))).toHaveCount(0);
    await expect(blocks(centre(page))).toContainText(["Waiting for you"]);
  });

  it("says when an idea was taken back meanwhile, and shows what is there", async () => {
    await project("Lock", "LOC");
    await change("Lock", 0, askAtTheRight);
    const page = await open("/p/Lock?idea=1", mika);
    await send("/fronts", { project: "Lock", base: 0, undo: 1, what: "Not needed" });
    mayLog(/status of 409/);
    await press(page, "Use it");
    await expect(said(page)).toHaveText("This was decided already.");
    await expect(bar(page, "Compare")).toHaveCount(0);
  });

  it("asks whether what an agent added can stay", async () => {
    await project("Basin", "BAS");
    const guides: FrontStep = { put: { id: "guides", show: "list", of: "pages", title: "Guides" }, in: "left" };
    await change("Basin", 0, [guides], { what: "The guides at the left" });
    const page = await open("/p/Basin", mika);
    await press(left(page), "Remove");
    await expect(blocks(left(page)).filter({ hasText: "Guides" })).toHaveCount(0);
    await press(said(page), "Undo");
    await expect(blocks(left(page)).filter({ hasText: "Guides" })).toBeVisible();
  });

  it("goes back to an earlier screen", async () => {
    await project("Delta", "DEL");
    await change("Delta", 0, askAtTheRight, asked);
    await change("Delta", 1, [{ take_out: "next" }], { what: "Without what comes next", ...asked });
    const page = await open("/p/Delta?panel=past", mika);
    await follow(panel(page), /The questions at the right/);
    const look = bar(page, "An earlier screen");
    await expect(look).toContainText("The questions at the right");
    await expect(centre(page).getByRole("link", { name: "Paint the pier" })).toBeVisible();
    await follow(look, "Close");
    await expect(panel(page)).toBeVisible();
    await follow(panel(page), "The first screen");
    await press(look, "Go back to it");
    await expect(said(page)).toContainText("The earlier screen is back");
    await expect(blocks(centre(page))).toContainText(["Waiting for you"]);
  });
});

describe("without scripts", () => {
  it("every link and every form of a project does the same", async () => {
    await project("Skerry", "SKE");
    await change("Skerry", 0, askAtTheRight);
    const page = await open("/p/Skerry", mika, { ...DESK, javaScriptEnabled: false });
    await centre(page).getByRole("link", { name: "Paint the pier" }).click();
    await expect(page.getByRole("complementary", { name: "SKE-2" })).toBeVisible();
    await choose(centre(page), "Hemp");
    await expect(said(page)).toContainText("SKE-3 is answered");
    await follow(page, /^Change/);
    await follow(panel(page), "Preview");
    await press(page, "Use it");
    await expect(said(page)).toContainText("The screen is changed");
    await page.goto("/p/Skerry?arrange=1&block=work");
    await press(bar(page, "Arrange the blocks"), "Right");
    await expect(right(page).getByRole("link", { name: "In flight" })).toBeAttached();
  });
});

describe("every state of it", () => {
  const LONG = "Schifffahrtsgesellschaft";
  let ideaOf: number;
  beforeAll(async () => {
    const at = { project: "Lighthouse", key: "LIG" };
    await project("Lighthouse", "LIG");
    await send("/issues/milestones", { project: "Lighthouse", name: `Relit by the ${LONG}`, due: "2027-03-01" });
    const milestone = `Relit by the ${LONG}`;
    await issue(`Order a lamp that ${LONG} can see from the other side of the bay`, {
      ...at,
      milestone,
      state: "in_review",
      priority: "urgent",
      labels: ["Lamp", LONG],
      body: `# Which one\n\nAny of \`https://lamps.example/${LONG}/${LONG}\`.\n\n| Lamp | Range |\n|---|---|\n| ${LONG} | 20 |\n\n- [x] Ask\n- [ ] Order`,
      links: [{ url: "https://github.com/example/lighthouse/pull/7", title: `Lamp of ${LONG}` }],
    });
    await issue("Who keeps the key?", {
      ...at,
      decision: `The one of the ${LONG}, or somebody near:\n\n${"- Whoever has it lights the lamp.\n".repeat(9)}`,
      choices: [`${LONG} ${LONG}`, "Nobody"],
      recommended: "Nobody",
      milestone,
    });
    await change(
      "Lighthouse",
      0,
      [
        { put: { id: "goals", show: "pick", of: "issues", field: "milestone" }, in: "left", after: null },
        {
          put: {
            id: "lit",
            show: "facts",
            items: [{ label: "Relit", of: "issues", take: "done", where: { milestone } }],
          },
          in: "header",
        },
        {
          put: {
            id: "all",
            show: "list",
            of: "issues",
            as: "table",
            fields: ["title", "state", "milestone", "updated"],
          },
          in: "centre",
        },
      ],
      asked,
    );
    await change("Lighthouse", 1, [{ put: { id: "more", show: "list", of: "pages", title: LONG }, in: "left" }], {
      what: `The pages of ${LONG}`,
      why: `They read about ${LONG} most`,
    });
    ideaOf = (await change("Lighthouse", 2, askAtTheRight, { why: `Then ${LONG} is seen first` })).change;
  });

  const STATES = {
    "the front": () => "",
    "an issue": () => "?open=LIG-5",
    "an issue that asks": () => "?open=LIG-3",
    "what is picked": () => `?issues.milestone=${encodeURIComponent(`Relit by the ${LONG}`)}&issues.label=Lamp`,
    "the panel": () => "?panel=ask",
    "the history": () => "?panel=past",
    "an idea": () => `?idea=${ideaOf}`,
    "an idea beside what is there": () => `?idea=${ideaOf}&side=now`,
    "an earlier screen": () => "?look=1",
    arranging: () => "?arrange=2",
    "arranging a block": () => "?arrange=1&block=ask",
    "what was done": () => `?did=${mika.tag}.changed.1`,
    "all issues": () => "/issues",
    "the questions": () => "/issues?issues.waiting=true",
    "issues that are picked": () => `/issues?open=LIG-5&issues.label=${LONG}&issues.state=in_review`,
    "nothing that fits": () => `/issues?q=${LONG}%20whale`,
    "all pages": () => "/pages",
    "all pages as they are read": () => "/pages?order=read",
  };
  /** Where a menu is, and its name. */
  const MENUS = {
    "what narrows a list": ["/issues", "Filter"],
    "the states of an issue": ["?open=LIG-5", "In review"],
  } as const;

  for (const [size, screen] of Object.entries({
    "a desk": DESK,
    "a tablet": TABLET,
    "an upright tablet": UPRIGHT,
    "a phone": PHONE,
  })) {
    it(`fits on ${size}, and can be read and used there`, async () => {
      const page = await open("/p/Lighthouse", mika, screen);
      const wrong: string[] = [];
      const check = async (name: string, small?: string) => {
        const found = await problems(page, { byFinger: screen !== DESK, ...(small ? { small } : {}) });
        wrong.push(...found.map((problem) => `${name}: ${problem}`));
      };
      for (const [name, address] of Object.entries(STATES)) {
        await page.goto(`/p/Lighthouse${address()}`);
        if (name === "what was done") await expect(said(page)).toBeVisible();
        await check(name);
      }
      for (const [name, [address, menu]] of Object.entries(MENUS)) {
        await page.goto(`/p/Lighthouse${address}`);
        await page.locator("summary", { hasText: menu }).first().click();
        await check(name, ":not(.pop *)"); // What lies under a menu is not to be hit now.
      }
      expect(wrong).toEqual([]);
    });
  }
});
