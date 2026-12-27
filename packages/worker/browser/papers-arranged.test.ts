/** Papers have their places: a person moves them, floats them, shares the room between them, and drops links. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { BROWSER, expect, inside, kept, mayLog, onPaper, open, paper, papers, TABLET } from "./browser.ts";
import { openBeside, openLine } from "./page.ts";
import { finger, left, UPRIGHT } from "./project.ts";
import { type Person, person, published } from "./seed.ts";

const more = { project: "Harbor" };
let mika: Person;
let boat: string;
let garden: string;
let map: string;
let chart: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const engine = await published("Engine", "It needs oil.", more);
  boat = await published("Boat", `Red, with an [engine](${engine}).`, more);
  garden = await published("Garden", "Beans and tomatoes.", more);
  map = await published("Map", `The [boat](${boat}) and the [garden](${garden}).`, more);
  chart = await published("Chart", `The [boat](${boat}), the [garden](${garden}) and the [engine](${engine}).`, more);
});

const place = async (page: Page, title: string) => (await paper(page, title).boundingBox())!;

/** Presses the mouse at one point of the window, and lets go at another. */
async function drag(page: Page, from: [x: number, y: number], to: [x: number, y: number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

/** Takes a paper by its bar and holds it over a point of the window. */
async function hold(page: Page, title: string, over: [x: number, y: number]): Promise<void> {
  await paper(page, title).getByText(title, { exact: true }).hover();
  await page.mouse.down();
  await page.mouse.move(...over, { steps: 8 });
}

/** Chooses how papers open. `then`: how they do after that. */
async function arrange(page: Page, name: string, then = name): Promise<void> {
  const choice = await openLine(page, "How papers open");
  await choice.getByRole("radio", { name }).click();
  await expect(choice.getByRole("radio", { name: then })).toBeChecked();
  await page.getByRole("link", { name: "This page" }).click();
  await expect(choice).toBeHidden();
}
const SIMPLE = "Simple";
const PAPER_IN_PAPER = "Paper in paper";

/** So far from the left edge of the window is the left side of the page, on the widest of the screens. */
const LEFT = 340;
/** A window in which the page and two papers have room to spare: each can be made narrower, and still be read. */
const WIDE = { viewport: { width: 1920, height: 900 } };

describe("papers", () => {
  it("are moved by their bar, and share the room as the line between them is dragged", async () => {
    const page = await open(map, mika, WIDE);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    const [boatAt, gardenAt] = [await place(page, "Boat"), await place(page, "Garden")];
    expect(gardenAt.x).toBeGreaterThan(boatAt.x);
    await drag(page, [gardenAt.x - 3, 500], [gardenAt.x - 63, 500]);
    await expect.poll(async () => (await place(page, "Garden")).width).toBeGreaterThan(gardenAt.width + 40);

    const carryToTheLeft = async () => {
      await paper(page, "Garden").getByText("Garden").hover();
      await page.mouse.down();
      await page.mouse.move(LEFT, 500, { steps: 8 });
      await expect(page.getByText("Moves here")).toBeVisible();
    };
    await carryToTheLeft();
    await page.keyboard.press("Escape"); // it stays where it was
    await expect(page.getByText("Moves here")).toBeHidden(); // the key comes by way of the paper, which has the keys
    await page.mouse.up();
    expect((await place(page, "Garden")).x).toBeGreaterThan(boatAt.x);
    await carryToTheLeft();
    await page.mouse.up();
    await expect.poll(async () => (await place(page, "Garden")).x).toBeLessThan(boatAt.x);
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("float above the page, where they are moved, sized and found again, and are put back", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Float" }).click();
    const first = await place(page, "Boat");
    await drag(page, [first.x + 150, first.y + 16], [first.x + 50, first.y + 46]);
    const moved = { ...first, x: first.x - 100, y: first.y + 30 };
    await expect.poll(() => place(page, "Boat")).toEqual(moved);
    const [right, bottom] = [moved.x + moved.width, moved.y + moved.height];
    await drag(page, [right - 4, bottom - 4], [right - 64, bottom - 54]);
    const sized = { ...moved, width: moved.width - 60, height: moved.height - 50 };
    await expect.poll(() => place(page, "Boat")).toEqual(sized);
    await expect.poll(() => kept(page)).toContain(`"w":${sized.width},"h":${sized.height}`);
    await page.reload();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await expect.poll(() => place(page, "Boat")).toEqual(sized);
    await paper(page, "Boat").getByRole("button", { name: "Put back" }).click();
    await expect(paper(page, "Boat").getByRole("button", { name: "Float" })).toBeVisible();
  });

  it("float, and are put back, when their button is pressed for as long as a person presses it", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    for (const name of ["Float", "Put back", "Float"])
      await paper(page, "Boat").getByRole("button", { name }).click({ delay: 100 }); // the papers are drawn meanwhile
    await expect(paper(page, "Boat").getByRole("button", { name: "Put back" })).toBeVisible();
  });

  it("open where a link is dropped, be it from the page or from the list beside it", async () => {
    const page = await open(map, mika);
    const carryToTheRight = async (link: Locator) => {
      await link.hover();
      await page.mouse.down();
      await page.mouse.move(1300, 500, { steps: 20 });
      await expect(page.getByText("Opens here")).toBeVisible();
    };
    await carryToTheRight(inside(page, "Map").getByRole("link", { name: "garden" }));
    await page.keyboard.press("Escape"); // nothing opens
    await page.mouse.up();

    await carryToTheRight(left(page).getByRole("link", { name: "Boat" }));
    await page.mouse.up();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await expect(page).toHaveURL(map);
    await carryToTheRight(inside(page, "Map").getByRole("link", { name: "garden" }));
    await page.mouse.up();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(papers(page)).toHaveCount(2);
    expect((await place(page, "Garden")).y).toBeGreaterThan((await place(page, "Boat")).y); // in it, below its bar
  });

  it("keep what a person has typed in them, wherever they go", async () => {
    const note = await published("Note", "<!doctype html><label>To do <input></label>", more);
    const desk = await published("Desk", `A [note](${note}) and the [garden](${garden}).`, more);
    const page = await open(desk, mika);
    await inside(page, "Desk").getByRole("link", { name: "note" }).click();
    const typed = onPaper(page, "Note").getByLabel("To do");
    await typed.fill("Paint the boat");
    await inside(page, "Desk").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();

    await hold(page, "Note", [LEFT, 500]);
    await page.mouse.up();
    await expect.poll(async () => (await place(page, "Note")).x).toBeLessThan(LEFT);
    await paper(page, "Note").getByRole("button", { name: "Float" }).click();
    await arrange(page, PAPER_IN_PAPER);
    await arrange(page, SIMPLE);
    const at = await place(page, "Garden");
    await page.keyboard.down("Shift"); // out of the air, into the garden
    await hold(page, "Note", [at.x + at.width / 2, at.y + at.height - 20]);
    await expect(page.getByText("Moves here")).toBeVisible();
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect(paper(page, "Note").getByRole("button", { name: "Float" })).toBeVisible();
    await expect(paper(page, "Note")).toContainText("Garden/Note"); // its bar says where it is
    await expect(typed).toHaveValue("Paint the boat");
  });

  it("are as they were when the page is opened again", async () => {
    const page = await open(map, mika, WIDE);
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).click();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await hold(page, "Garden", [LEFT, 500]);
    await page.mouse.up();
    const start = await place(page, "Boat");
    await drag(page, [start.x - 3, 500], [start.x - 103, 500]);
    const engineAt = await place(page, "Engine");
    await drag(page, [engineAt.x + 60, engineAt.y - 3], [engineAt.x + 60, engineAt.y - 83]);
    const places = () => Promise.all(["Garden", "Boat", "Engine"].map((title) => place(page, title)));
    const were = await places();
    expect(were[0]!.x).toBeLessThan(LEFT);
    expect(were[1]!.width).toBeGreaterThan(start.width + 80);
    expect(were[2]!.height).toBeGreaterThan(engineAt.height + 60);
    await page.waitForTimeout(500); // more than it takes until all of it is kept
    await page.reload();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    expect(await places()).toEqual(were);
  });

  it("show the one that is open when its link is clicked again", async () => {
    const page = await open(map, mika);
    for (const _ of [1, 2]) await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(papers(page)).toHaveCount(2);
  });

  it("float over each other, the last one touched on top, and leave the page's own button free", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    for (const title of ["Boat", "Garden"]) {
      await paper(page, title).getByRole("button", { name: "Float" }).click();
      const { x, y } = await place(page, title);
      await drag(page, [x + 100, y + 16], [title === "Boat" ? 1000 : 1040, 70]);
    }
    const onTop = () => page.evaluate(() => document.elementFromPoint(1100, 300)?.closest("section")?.ariaLabel);
    expect(await onTop()).toBe("Garden");
    await page.mouse.click((await place(page, "Boat")).x + 10, 70); // where the garden does not cover it
    await expect.poll(onTop).toBe("Boat");
    await inside(page, "Map").getByText("The boat").dblclick();
    // It says so when anything lies above it.
    await page.getByRole("button", { name: "Comment here" }).click({ trial: true });
    await paper(page, "Boat").getByRole("button", { name: "Close" }).click();
    await expect.poll(onTop).toBe("Garden");
  });

  it("stay where they are when a link that is carried is given up", async () => {
    const id = boat.slice("/a/".length);
    // A page that begins to carry a link, and then says nothing more.
    const silent = `<!doctype html><button>Take it</button><script>
      document.querySelector("button").onclick = () => {
        parent.postMessage({ type: "artifact:carry", item: { page: "${id}", hash: "", label: " A boat " }, x: 60, y: 60 }, "*");
        parent.postMessage({ type: "artifact:carry-move", x: 300, y: 300 }, "*");
      };
      document.onkeyup = (e) => e.key === "r" && location.reload();
    </script>`;
    const page = await open(await published("Silent", silent), mika);
    const carried = page.getByText("A boat", { exact: true });
    const take = async () => {
      await inside(page, "Silent").getByRole("button", { name: "Take it" }).click();
      await expect(carried).toBeVisible();
      await expect(page.getByText("Opens here")).toBeVisible();
    };
    const waysToGiveUp: (() => Promise<unknown>)[] = [
      () => openBeside(page, "Comments"), // a press beside the page
      () => inside(page, "Silent").getByRole("button").press("r"), // the page is loaded anew
      () => page.clock.fastForward(16_000), // nobody has said anything for a while
    ];
    await page.clock.install();
    for (const giveUp of waysToGiveUp) {
      await take();
      await giveUp();
      await expect(carried).toBeHidden();
      await expect(page.getByText("Opens here")).toBeHidden();
    }
    await expect(papers(page)).toHaveCount(0);
  });

  it("cover the page in a window that has become narrow, where none is moved, and go back to their places", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    const boatAt = await place(page, "Boat");
    await page.setViewportSize({ width: 540, height: 900 });
    await expect.poll(() => place(page, "Garden")).toMatchObject({ x: 0, width: 540 });
    await expect(paper(page, "Garden").getByRole("button", { name: "Float" })).toBeHidden();
    const { y } = await place(page, "Garden");
    await drag(page, [150, y + 20], [150, 500]);
    await expect(page.getByText("Moves here")).toBeHidden();
    await paper(page, "Garden").getByRole("button", { name: "Close" }).click();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).hover();
    await page.mouse.down();
    await page.mouse.move(300, 600, { steps: 8 });
    await expect(page.getByText("Opens here")).toBeHidden(); // nor is a link carried
    await page.mouse.up();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => (await place(page, "Boat")).x).toBeGreaterThan(boatAt.x);
  });

  it("become tabs, the one used longest ago first, when there is no room to read one more beside the page", async () => {
    const page = await open(chart, mika);
    const widths = () =>
      page
        .locator(".desk")
        .evaluate((desk) =>
          [...desk.querySelectorAll<HTMLElement>(":scope > iframe, .pp:not(.pp-away)")].map(
            (one) => one.getBoundingClientRect().width,
          ),
        );
    const tab = (title: string) => page.getByRole("main").getByRole("button", { name: title, exact: true });
    for (const link of ["boat", "garden"]) await inside(page, "Chart").getByRole("link", { name: link }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await onPaper(page, "Boat")
      .locator("body")
      .evaluate((body) => body.insertAdjacentHTML("beforeend", "<input>"));
    await onPaper(page, "Boat").locator("input").fill("Oars");
    await paper(page, "Garden").getByText("Garden", { exact: true }).click();

    // A third one: the page and two papers stay wide enough to read, and the first paper is a tab at the edge.
    await inside(page, "Chart").getByRole("link", { name: "engine" }).click();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(paper(page, "Boat")).toBeHidden();
    await expect(tab("Boat")).toBeVisible();
    // (A paper lies a little inside its part of the room.)
    expect(await widths()).toHaveLength(3);
    for (const width of await widths()) expect(width).toBeGreaterThanOrEqual(340 - 12);
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();

    // The tab brings it back as it was, with a key too, and the keys are in it. Then the next one is a tab.
    await tab("Boat").focus();
    await page.keyboard.press("Enter");
    await expect(onPaper(page, "Boat").locator("input")).toHaveValue("Oars");
    await expect(paper(page, "Garden")).toBeHidden();
    await expect(tab("Garden")).toBeVisible();
    await expect(tab("Boat")).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".pp")?.ariaLabel)).toBe("Boat");
    // Escape closes the paper that has the keys, and there is room for all again.
    await page.keyboard.press("Escape");
    await expect(paper(page, "Boat")).toHaveCount(0);
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(tab("Garden")).toBeHidden();
    expect((await inside(page, "Chart").locator("body").boundingBox())!.x).toBeLessThan(LEFT);

    // In a narrower window there is room for one beside the page, and in a still narrower one for none.
    await page.setViewportSize({ width: 1194, height: 834 });
    await expect(tab("Garden")).toBeVisible();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    for (const width of await widths()) expect(width).toBeGreaterThanOrEqual(340 - 12);
    await page.setViewportSize({ width: 1000, height: 834 });
    await expect(tab("Garden")).toBeHidden();
    await expect.poll(async () => (await place(page, "Engine")).width).toBeGreaterThan(600);
  });

  it("find room again when a tablet is turned", async () => {
    const page = await open(map, mika, TABLET);
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await page.setViewportSize({ width: 834, height: 1194 });
    await expect.poll(() => place(page, "Garden").then(({ x, width }) => x + width)).toBeLessThanOrEqual(834);
  });

  for (const [size, screen, along] of [
    ["beside the page", TABLET, "x"],
    ["below it, on an upright tablet", UPRIGHT, "y"],
  ] as const)
    it(`are sized by a finger that comes down a little beside the line, on either side of it: ${size}`, async () => {
      const page = await open(map, mika, screen);
      await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
      await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
      const line = page.getByRole("main").getByRole("separator");
      const long = along === "x" ? "width" : "height";
      const middle = async () => {
        const at = (await line.boundingBox())!;
        return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
      };
      /** A point so far from the middle of the line: towards the paper, or with less than nothing towards the page. */
      const beside = async (far: number) => {
        const at = await middle();
        return { ...at, [along]: at[along] + far };
      };
      for (const far of [-12, 12]) {
        const at = await beside(far);
        const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, at);
        expect(under, `${far} px beside the line`).toContain("pp-line");
      }
      // A finger is never so exact: it takes the line on the paper's side, and makes the paper larger by 100.
      const before = (await place(page, "Garden"))[long];
      const from = await beside(12);
      const to = { ...from, [along]: from[along] - 100 };
      if (BROWSER === "chromium") {
        const hand = await finger(page);
        await hand.put(from);
        await hand.move(from, to);
        await hand.lift();
      } else await drag(page, [from.x, from.y], [to.x, to.y]);
      await expect.poll(async () => (await place(page, "Garden"))[long] - before).toBeGreaterThan(90);
      // Nothing was carried away by its bar meanwhile.
      await expect(page.getByText("Moves here")).toBeHidden();
      await expect(paper(page, "Garden")).not.toHaveClass(/floating|lifted/);
      // Away from its middle the line leaves what lies beside it to the paper and the page.
      const far = await beside(12);
      const off = { ...far, [along === "x" ? "y" : "x"]: far[along === "x" ? "y" : "x"] + 120 };
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, off)).not.toContain(
        "pp-line",
      );
    });

  it("are arranged the way the person has chosen, and become tabs when there is no room for all", async () => {
    const page = await open(map, mika, TABLET);
    await arrange(page, PAPER_IN_PAPER);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    const tab = page.getByRole("button", { name: "Boat", exact: true });
    await tab.tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await expect(tab).toHaveCount(0);

    await page.reload();
    await expect((await openLine(page, "How papers open")).getByRole("radio", { name: PAPER_IN_PAPER })).toBeChecked();
  });

  it("have their tabs beside the words of the page in that layout too, not on them", async () => {
    const page = await open(map, mika, TABLET);
    await arrange(page, PAPER_IN_PAPER);
    const words = inside(page, "Map").getByText("The boat");
    const left = async (what: Locator) => (await what.boundingBox())!.x;
    const [edge, shown] = [await left(page.locator(".desk")), page.locator(".desk > iframe")];
    expect(await left(shown)).toBe(edge); // without a tab the page begins at the edge
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    const tab = page.getByRole("button", { name: "Boat", exact: true });
    await expect(tab).toBeVisible();
    // (For a finger a tab reaches a little further than it is drawn, which is 26 wide: papers.css.)
    const drawn = (await left(tab)) + 26;
    await expect.poll(() => left(shown)).toBeGreaterThanOrEqual(drawn);
    expect(await left(words)).toBeGreaterThan(drawn);
    // The papers begin after the tab as well: the room of the folded one, with the engine in it, lies under the page.
    expect(await left(paper(page, "Engine"))).toBeGreaterThanOrEqual(drawn);
  });

  it("are arranged the simple way when the browser remembers something that cannot be chosen", async () => {
    const page = await open(map, mika);
    await page.evaluate(() => localStorage.setItem("artifact.paperLayout", "auto"));
    await page.reload();
    await expect((await openLine(page, "How papers open")).getByRole("radio", { name: SIMPLE })).toBeChecked();
  });

  it("stay arranged the simple way when the other cannot be loaded, which is tried again", async () => {
    mayLog(/ERR_FAILED/);
    const page = await open(map, mika);
    await page.route(/\/assets\/paper-pip\.js/, (route) => route.abort(), { times: 1 });
    // "Simple" is ticked by every screen that comes while the other is on its way, such as the one that the tab of the
    // details asks for once more. Only a press after it has failed asks for it again: the test waits for that.
    const failed = page.evaluate(
      () =>
        new Promise<void>((done) => document.addEventListener("error", () => done(), { capture: true, once: true })),
    );
    await arrange(page, PAPER_IN_PAPER, SIMPLE);
    await failed;
    // The press itself ticks what is pressed. That it has come this time, the screen says when it is drawn again.
    await arrange(page, PAPER_IN_PAPER);
    await expect.poll(() => page.evaluate(() => "PaperPip" in globalThis)).toBe(true);
    await expect((await openLine(page, "How papers open")).getByRole("radio", { name: PAPER_IN_PAPER })).toBeChecked();
  });

  it("float on when paper-in-paper closes the one they were opened in", async () => {
    const page = await open(map, mika);
    await arrange(page, PAPER_IN_PAPER);
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).click();
    await paper(page, "Engine").getByRole("button", { name: "Float" }).click();
    await expect(paper(page, "Engine")).toContainText("Boat/Engine"); // its bar says where it is
    const { x, y, width, height } = await place(page, "Engine");
    await drag(page, [x + width - 4, y + height - 4], [x, y]); // as small as it gets
    await drag(page, [x + 40, y + 16], [340, 80]);
    const used = paper(page, "Garden").getByText("Garden", { exact: true });
    for (let i = 0; i < 80; i++) await used.click(); // and nobody has used the boat for so long
    await expect(paper(page, "Engine")).toContainText("Map/Engine");
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
  });
});
