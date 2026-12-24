/** Reading a page: in its frame, beside the list of its project, and through its versions. */
import { afterEach, beforeAll, describe, it, mock } from "@artifact/testing";
import { comeBack, expect, inside, mayLog, open } from "./browser.ts";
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

  it("opens at a place in the page, and keeps the address in step with the place", async () => {
    const lines = "A line.\n\n".repeat(60);
    const guide = await published(
      "Guide",
      `[Go on](#later)\n\n${lines}## Later\n\nHalfway.\n\n${lines}## End\n\nDone.\n`,
    );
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
    await page.goto(`${guide}#end`); // as when the person changes the address of the open page
    await expect(inside(page, "Guide").getByText("Done.")).toBeInViewport();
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
