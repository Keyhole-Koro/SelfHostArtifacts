/** Reading a page: in its frame, beside the list of its project, and through its versions. */
import { afterEach, beforeAll, describe, it, mock } from "@artifact/testing";
import { comeBack, DESK, expect, inside, mayLog, open } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

afterEach(() => mock.timers.reset());

describe("reading a page", () => {
  it("runs a page's own scripts, and lets them reach nothing of the site", async () => {
    mayLog(/./); // what is refused, the browser says there
    const address = await published(
      "Curious",
      `<!doctype html><h1></h1><ul></ul><script>
        document.querySelector("h1").textContent = "Written by a script";
        const tries = {
          "read the site": () => parent.document.title,
          "read the cookies": () => document.cookie,
          "take over the window": () => { top.location = "/settings"; },
          "ask the site": () => fetch("/api/v1/artifacts"),
          "tell somebody else": () => fetch("https://example.com/"),
        };
        for (const [what, how] of Object.entries(tries))
          new Promise((done) => done(how())).then(() => "yes", () => "no").then((answer) => {
            document.querySelector("ul").innerHTML += "<li>" + what + ": " + answer;
          });
      </script>`,
    );
    const page = await open(address, mika);
    await expect(inside(page, "Curious").getByRole("heading")).toHaveText("Written by a script");
    const answers = inside(page, "Curious").getByRole("listitem");
    await expect(answers).toHaveCount(5);
    for (const answer of await answers.allTextContents()) expect(answer).toMatch(/: no$/);
    await expect(page).toHaveURL(address);
  });

  it("does nothing in the reader's name when a page asks for it by itself", async () => {
    const pushy = await published(
      "Pushy",
      `<!doctype html><a href="${await published("Boat", "Red.")}">Boat</a><script>
        addEventListener("load", () => {
          document.querySelector("a").click();
          parent.postMessage({ type: "artifact:fill-change", version: 1, count: 1, markdown: "Taken over" }, "*");
          location.hash = "tried";
        });
      </script>`,
    );
    const page = await open(pushy, mika);
    await expect(page).toHaveURL(`${pushy}#tried`); // what it did before that has arrived, too
    await expect(page.getByRole("region", { name: "Boat" })).toHaveCount(0);
    await expect(page.getByText("Saving…")).toBeHidden();
    await inside(page, "Pushy").getByRole("link", { name: "Boat" }).click();
    await expect(page.getByRole("region", { name: "Boat" })).toBeVisible();
  });

  it("shows the contents, lists of pages and another whole page where the page asks for them", async () => {
    const more = { project: "Harbor" };
    const tides = await published("Tides", "High at noon.", more);
    const words = `{{toc}}\n\n{{children}}\n\n{{include ${tides}}}\n\n## Ropes\n\n[Weather](https://example.com/)`;
    const guide = await published("Guide", words, more);
    await published("Knots", "Three of them.", { ...more, parent: guide.slice("/a/".length) });
    const page = await open(guide, mika);
    const text = inside(page, "Guide");
    await expect(text.getByRole("navigation", { name: "Contents" }).getByRole("link", { name: "Ropes" })).toBeVisible();
    await expect(text.getByRole("listitem").getByRole("link", { name: "Knots" })).toBeVisible();
    await expect(text.getByText("High at noon.")).toBeVisible();
    // Other sites open in a tab of their own.
    await expect(text.getByRole("link", { name: "Weather" })).toHaveAttribute("target", "_blank");
  });

  it("shows Markdown as it was written when its renderer does not load", async () => {
    mayLog(/Failed to load resource/);
    const page = await open("/", mika);
    await page.route(/marked/, (route) => route.abort());
    await page.goto(await published("Boat", "The boat is **red**."));
    await expect(inside(page, "Boat").getByText("The boat is **red**.")).toBeVisible();
  });

  it("tells times by the reader's own clock", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-03-01T23:30:00Z") });
    const boat = await published("Boat", "Red.");
    const tokyo = { ...DESK, timezoneId: "Asia/Tokyo", locale: "en-US" };
    const page = await open(boat, await person("Ria", "root"), tokyo);
    await expect(page.getByTitle(/^Mar 2, 2027, 8:30\sAM$/).first()).toBeVisible();
  });

  it("opens at a place in the page, and keeps the address in step with the place", async () => {
    const lines = "A line.\n\n".repeat(60);
    const guide = await published("Guide", "To be written.");
    const words = `[Go on](#later) or [to the end](${guide}#end)\n\n${lines}## Later\n\nHalfway.\n\n${lines}## End\n\nDone.`;
    await published("Guide", words, { over: guide, base_version: 1 });
    const page = await open(`${guide}#end`, mika);
    await expect(inside(page, "Guide").getByText("Done.")).toBeInViewport();

    await page.goto(guide);
    const link = inside(page, "Guide").getByRole("link", { name: "Go on" });
    await link.click();
    await expect(inside(page, "Guide").getByText("Halfway.")).toBeInViewport();
    await expect(page).toHaveURL(`${guide}#later`);
    await page.evaluate(() => history.back());
    await expect(link).toBeInViewport();
    await expect(page).toHaveURL(guide);
    await inside(page, "Guide").getByRole("link", { name: "to the end" }).click();
    await expect(inside(page, "Guide").getByText("Done.")).toBeInViewport();
    await expect(page.getByRole("region")).toHaveCount(0); // no paper with the page in itself
    await page.goto(`${guide}#later`); // as when the person changes the address of the open page
    await expect(inside(page, "Guide").getByText("Halfway.")).toBeInViewport();
  });

  it("goes on after an hour in which nobody looked at the page", async () => {
    const files = { "tide.txt": "High at noon." };
    const ask = "fetch('tide.txt').then((answer) => answer.text()).then((tide) => this.after(tide))";
    const tides = await published("Tides", `<!doctype html><button onclick="${ask}">Tide?</button>`, { files });
    const page = await open("about:blank", mika);
    await page.clock.install();
    await page.goto(tides);
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 }); // for the site, which runs in this process
    const renewed = page.waitForResponse(/\/lease$/); // the page may ask for its files only for some minutes
    await page.clock.fastForward("01:00:00");
    await renewed;
    await inside(page, "Tides").getByRole("button", { name: "Tide?" }).click();
    await expect(inside(page, "Tides").getByText("High at noon.")).toBeVisible();
  });

  it("says that a newer version was saved, and shows it", async () => {
    const boat = await published("Boat", "The boat is red.");
    const page = await open(boat, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await published("Boat", "The boat is blue.", { over: boat, base_version: 1 });
    await comeBack(page);
    await page.getByText("laptop saved version 2 · show it").click();
    await expect(inside(page, "Boat").getByText("The boat is blue.")).toBeVisible();
  });

  it("shows an older version, and what changed since", async () => {
    const plan = await published("Plan", "Sail on Monday.\n\nTake bread.");
    await published("Plan", "Sail on Tuesday.\n\nTake bread.", { over: plan, base_version: 1 });
    const page = await open(plan, mika);
    await page.getByText("History").click();
    await page.getByRole("link", { name: "v1" }).click();
    await expect(page.getByText("Version 1 of 2")).toBeVisible();
    await expect(inside(page, "Plan").getByText("Sail on Monday.")).toBeVisible();
    await page.getByRole("link", { name: "Show the latest" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Tuesday.")).toBeVisible();

    await page.getByText("History").click();
    await page.getByRole("link", { name: "Compare versions…" }).click();
    await expect(page.getByText("Sail on Monday.")).toBeVisible();
    await expect(page.getByText("Sail on Tuesday.")).toBeVisible();
  });
});
