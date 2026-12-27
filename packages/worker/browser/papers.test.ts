/** Papers: a link in a page opens the other page inside it, beside what the person is reading. */
import { beforeAll, describe, it } from "@rolltop/testing";
import { signedJson, uploadBlob } from "../test/support/helpers.ts";
import {
  DESK,
  expect,
  inside,
  kept,
  mayLog,
  onPaper,
  open,
  openPapers,
  PHONE,
  paper,
  papers,
  TABLET,
} from "./browser.ts";
import { openBeside } from "./page.ts";
import { agent, type Person, person, published } from "./seed.ts";

let mika: Person;
let map: string;
let boat: string;
let engine: string;
beforeAll(async () => {
  mika = await person("Mika", "root");
  const more = { project: "Harbor" };
  engine = await published("Engine", "It needs oil.", more);
  boat = await published("Boat", `Red, with an [engine](${engine}).`, more);
  const garden = await published("Garden", "Beans and tomatoes.", more);
  const links = `The [boat](${boat}), the [garden](${garden}) and [nothing](/a/0000000000000000).`;
  map = await published("Map", links, more);
});

describe("papers", () => {
  it("open where a link is clicked, one inside another, and are closed", async () => {
    const page = await open(map, mika);
    const openBoth = async () => {
      await inside(page, "Map").getByRole("link", { name: "boat" }).click();
      await onPaper(page, "Boat").getByRole("link", { name: "engine" }).click();
      await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    };
    await openBoth();
    await expect(page).toHaveURL(map);
    await paper(page, "Engine").getByRole("button", { name: "Float" }).click();
    await paper(page, "Boat").getByRole("button", { name: "Close" }).click(); // which closes the one from inside, too
    await expect(papers(page)).toHaveCount(0);

    await openBoth();
    await paper(page, "Engine").getByText("Engine").click();
    await page.keyboard.press("Escape");
    await expect(paper(page, "Engine")).toHaveCount(0);
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
  });

  it("open by a finger, and only once", async () => {
    const page = await open(map, mika, TABLET);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    // The garden is a tab: a tablet has room for one paper beside the page.
    await expect(openPapers(page)).toHaveCount(3);
    await expect(papers(page)).toHaveCount(2);
  });

  it("lead to the page itself, and are there again on the way back and after a reload", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect.poll(() => kept(page)).toContain(boat.slice("/a/".length));
    await page.reload();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();

    await paper(page, "Boat").getByRole("link", { name: "Go to page" }).click();
    await expect(page).toHaveURL(boat);
    await expect(inside(page, "Boat").getByText("Red")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(map);
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(boat);
  });

  it("open at the version and the place that a link names, and lead there", async () => {
    const lines = "A line.\n\n".repeat(60);
    const guide = await published("Guide", "To be written.");
    const words = `Straight [to the end](${guide}#end).\n\n${lines}## End\n\nDone.`;
    await published("Guide", words, { over: guide, base_version: 1 });
    const shelf = await published(
      "Shelf",
      `The [first](${guide}/v/1), the [latest](${guide}), [its end](${guide}#end).`,
    );
    const page = await open(shelf, mika);
    await inside(page, "Shelf").getByRole("link", { name: "first" }).click();
    await expect(onPaper(page, "Guide").getByText("To be written.")).toBeVisible();
    await expect(paper(page, "Guide").getByRole("link", { name: "Go to page" })).toHaveAttribute(
      "href",
      `${guide}/v/1`,
    );
    await paper(page, "Guide").getByRole("button", { name: "Close" }).click();

    await inside(page, "Shelf").getByRole("link", { name: "latest" }).click();
    const end = onPaper(page, "Guide").getByText("Done.");
    await expect(end).not.toBeInViewport();
    await onPaper(page, "Guide").getByRole("link", { name: "to the end" }).click(); // where it is already
    await expect(end).toBeInViewport();
    await expect(papers(page)).toHaveCount(1);
    await paper(page, "Guide").getByRole("button", { name: "Close" }).click();

    await inside(page, "Shelf").getByRole("link", { name: "its end" }).click();
    await expect(end).toBeInViewport();
    await paper(page, "Guide").getByRole("link", { name: "Go to page" }).click();
    await expect(page).toHaveURL(`${guide}#end`);
  });

  it("show another place of a page in the paper that has the page already, and open no second one", async () => {
    const lines = "A line.\n\n".repeat(60);
    const guide = await published("Guide", `It begins.\n\n${lines}## End\n\nDone.`);
    const shelf = await published("Shelf", `The [guide](${guide}), and [its end](${guide}#end).`);
    const page = await open(shelf, mika);
    await inside(page, "Shelf").getByRole("link", { name: "guide" }).click();
    const [beginning, end] = ["It begins.", "Done."].map((words) => onPaper(page, "Guide").getByText(words));
    await expect(beginning!).toBeInViewport();
    await inside(page, "Shelf").getByRole("link", { name: "its end" }).click();
    await expect(end!).toBeInViewport();
    await expect(papers(page)).toHaveCount(1);
    // The paper leads to that place from now on, and is there again at it.
    await expect(paper(page, "Guide").getByRole("link", { name: "Go to page" })).toHaveAttribute(
      "href",
      `${guide}#end`,
    );
    await expect.poll(() => kept(page)).toContain("#end");

    // Whoever has read on elsewhere in it comes to the place again with the same link, and stays with the other one.
    await beginning!.scrollIntoViewIfNeeded();
    await expect(end!).not.toBeInViewport();
    await inside(page, "Shelf").getByRole("link", { name: "guide" }).click();
    await expect(beginning!).toBeInViewport();
    await inside(page, "Shelf").getByRole("link", { name: "its end" }).click();
    await expect(end!).toBeInViewport();
    await expect(papers(page)).toHaveCount(1);
  });

  it("cover the page on a phone, but not while what is said about it is open", async () => {
    const page = await open(map, mika, PHONE);
    await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    expect((await paper(page, "Boat").boundingBox())!.width).toBeGreaterThan(380);
    const comments = await openBeside(page, "Comments");
    await expect(comments.getByText("Map", { exact: true })).toBeVisible(); // the page, and not that paper
    await expect(paper(page, "Boat")).toBeHidden();
    await comments.getByRole("link", { name: "Close" }).last().tap();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await paper(page, "Boat").getByRole("button", { name: "Close" }).tap();
    await inside(page, "Map").getByRole("link", { name: "garden" }).tap();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
  });

  it("are closed by the way back on a phone, one after the other", async () => {
    const page = await open("/pages", mika, PHONE);
    await page.getByRole("link", { name: "Map" }).tap();
    const openBoth = async () => {
      await inside(page, "Map").getByRole("link", { name: "boat" }).tap();
      await onPaper(page, "Boat").getByRole("link", { name: "engine" }).tap();
      await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    };
    await openBoth();
    await page.goBack();
    await expect(paper(page, "Engine")).toHaveCount(0);
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await page.goBack();
    await expect(papers(page)).toHaveCount(0);
    await expect(page).toHaveURL(map);

    // Whoever has closed them by their button does not go back through them once more.
    await openBoth();
    await paper(page, "Engine").getByRole("button", { name: "Close" }).tap();
    await expect(paper(page, "Engine")).toHaveCount(0);
    await paper(page, "Boat").getByRole("button", { name: "Close" }).tap();
    await expect(papers(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL("/pages");
  });

  it("open for the links between the files of a folder that was published together", async () => {
    const files = { "map.html": `<a href="sea/tides.html">Tides</a>`, "sea/tides.html": "High at noon." };
    const sent: Record<string, string> = {};
    for (const [path, words] of Object.entries(files)) sent[path] = `sha256:${await uploadBlob(await agent(), words)}`;
    const pages = [
      { key: "map", title: "Sea map", entry: "map.html" },
      { key: "tides", title: "Tides", entry: "sea/tides.html" },
    ];
    const made = await signedJson(await agent(), "POST", "/api/v1/sets", { key: "sea", files: sent, pages });
    const [seaMap] = ((await made.json()) as { pages: { id: string }[] }).pages;
    const page = await open(`/a/${seaMap!.id}`, mika);
    await inside(page, "Sea map").getByRole("link", { name: "Tides" }).click();
    await expect(onPaper(page, "Tides").getByText("High at noon.")).toBeVisible();
  });

  it("explain themselves until the person has understood", async () => {
    const page = await open(map, mika);
    const tip = page.getByText(/^Links open here, inside the page\./);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(tip).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(tip).toBeHidden();
    await page.reload();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    await expect(tip).toBeHidden();
  });

  it("go on after an hour in which nobody looked at them", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(map);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    const renewed = page.waitForResponse((response) => response.url().endsWith(`${boat}/lease`));
    await page.clock.fastForward("01:00:00");
    expect((await renewed).ok()).toBe(true);
  });

  it("are kept within reach no longer when they have closed", async () => {
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(map);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await onPaper(page, "Boat").getByRole("link", { name: "engine" }).click();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    const renewed: string[] = [];
    page.on("request", (request) => renewed.push(new URL(request.url()).pathname));
    await page.clock.fastForward("01:00:00");
    await expect.poll(() => renewed).toEqual(expect.arrayContaining([`${boat}/lease`, `${engine}/lease`]));

    await paper(page, "Engine").getByRole("button", { name: "Close" }).click();
    renewed.length = 0;
    await page.clock.fastForward("01:00:00");
    await expect.poll(() => renewed).toEqual(expect.arrayContaining([`${boat}/lease`, `${map}/lease`]));
    await page.evaluate(() => fetch("/health").then((response) => response.text())); // after what would be asked now
    expect(renewed).not.toContain(`${engine}/lease`);
  });

  it("are closed by Escape one after the other, when nothing else is open that it closes", async () => {
    const page = await open(map, mika);
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();
    await inside(page, "Map").getByRole("link", { name: "garden" }).click();
    await expect(onPaper(page, "Garden").getByText("Beans")).toBeVisible();
    const comments = await openBeside(page, "Comments");
    await comments.getByPlaceholder("Comment on this page").click();
    await page.keyboard.press("Escape");
    await expect(comments).toBeHidden();
    await expect(papers(page)).toHaveCount(2);

    await page.keyboard.press("Escape");
    await expect(paper(page, "Garden")).toHaveCount(0); // which was used last
    await expect(paper(page, "Boat")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(papers(page)).toHaveCount(0);
  });

  it("open for what a page can know of a person's click, and for nothing else that it says", async () => {
    const id = boat.slice("/a/".length);
    const tries: object[] = [
      { type: "artifact:navigate", path: "/settings" },
      { type: "artifact:navigate", path: `https://example.com${boat}` },
      { type: "artifact:navigate", path: `${boat}/edit` },
      { type: "artifact:paper", file: "../sails.pdf" },
      { type: "artifact:paper", file: "/files/sails.pdf", page: 2 },
      { type: "artifact:carry", item: { page: id, hash: "", label: "Boat" }, x: -400, y: 300 }, // begins outside of it
      { type: "artifact:carry-drop", x: 500, y: 300 },
      { type: "artifact:carry", item: { page: "../boat", hash: "", label: "Boat" }, x: 300, y: 300 },
      { type: "artifact:carry-drop", x: 500, y: 300 },
      { type: "artifact:carry", item: null, x: 300, y: 300 },
      { type: ["artifact:navigate"], path: boat },
      { type: { toString: null }, path: boat }, // cannot be made a string
    ];
    // Another window than those of the papers: a frame in the page.
    const stranger = `<script>top.postMessage({ type: "artifact:navigate", path: "${boat}" }, "*"); parent.postMessage("said", "*")</script>`;
    const pushy = `<!doctype html><a href="${engine}">Engine</a> <button>Try</button><script>
      document.querySelector("button").onclick = () => {
        for (const message of [null, "text", ...${JSON.stringify(tries)}]) parent.postMessage(message, "*");
        document.body.append(Object.assign(document.createElement("iframe"), { srcdoc: ${JSON.stringify(stranger).replace("</", "<\\/")} }));
      };
      addEventListener("message", ({ data }) => {
        if (data === "said") parent.postMessage({ type: "artifact:navigate", path: "${map}" }, "*");
      });
    </script>`;
    const page = await open(await published("Pushy", pushy), mika);
    await inside(page, "Pushy").getByRole("link", { name: "Engine" }).click();
    await expect(onPaper(page, "Engine").getByText("It needs oil.")).toBeVisible();
    await inside(page, "Pushy").getByRole("button", { name: "Try" }).click();
    await expect(onPaper(page, "Map").getByText("The boat")).toBeVisible(); // the last that it said
    await expect(papers(page)).toHaveCount(2);
  });

  it("are thirty at most", async () => {
    const shelf = await published("Shelf", `The [boat](${boat}).`);
    const ids = [shelf, map].map((address) => address.slice("/a/".length)) as [string, string];
    const of = (page: string, hash: string, kids: object[] = []) => ({ page, version: 0, hash, w: 1, cw: 1, kids });
    const inIt = Array.from({ length: 29 }, (_, i) => of(ids[1], `#${i}`));
    const page = await open(shelf, mika);
    await page.addInitScript(
      ([key, papers]) => top === window && localStorage.setItem(key!, papers!),
      [`artifact.papers:${ids[0]}`, JSON.stringify({ v: 1, cw: 1, kids: [of(ids[1], "", inIt)] })],
    );
    await page.setViewportSize({ width: 2600, height: DESK.viewport.height });
    await page.reload();
    await expect(openPapers(page)).toHaveCount(30);
    await inside(page, "Shelf").getByRole("link", { name: "boat" }).click();
    await expect(page.locator('.desk > .pp[aria-label="Map"]')).toHaveCount(30);
    await expect(openPapers(page)).toHaveCount(30);
  });

  it("say so when a page cannot be opened, or does not exist", async () => {
    mayLog(/Failed to load resource|404/);
    const page = await open(map, mika);
    await page.route(/\/token\?/, (route) => route.abort(), { times: 1 });
    await inside(page, "Map").getByRole("link", { name: "boat" }).click();
    await expect(paper(page, "Page").getByText("This page could not be opened.")).toBeVisible();
    await paper(page, "Page").getByRole("button", { name: "Try again" }).click();
    await expect(onPaper(page, "Boat").getByText("Red")).toBeVisible();

    await inside(page, "Map").getByRole("link", { name: "nothing" }).click();
    await expect(page.getByText("This page does not exist, or you cannot see it.")).toBeVisible();
  });
});
