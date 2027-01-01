/** Reading a page: in its frame, beside the list of its project, and through its versions. */
import { afterEach, beforeAll, describe, it, mock } from "@codesk/testing";
import type { Page } from "playwright";
import { BROWSER, comeBack, DESK, expect, inside, mayLog, open, PHONE, paper } from "./browser.ts";
import { beside, openBeside, strip } from "./page.ts";
import { said } from "./project.ts";
import { issue, type Person, person, published, shared } from "./seed.ts";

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

  it("lets no page take what it holds to another site by going there in its frame", async () => {
    mayLog(/frame-src|ERR_BLOCKED_BY_CSP/);
    const script = 'location = "https://example.com/?" + document.querySelector("h1").textContent';
    const address = await published("Leaving", `<!doctype html><h1>The code is 1234</h1><script>${script}</script>`);
    const page = await open("/", mika);
    const told: string[] = [];
    await page.route("https://example.com/**", (route) => {
      told.push(route.request().url());
      return route.abort();
    });
    const refused = page.waitForEvent("console", (message) => message.text().includes("frame-src"));
    await page.goto(address);
    await refused;
    expect(told).toEqual([]);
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

  it("lists the pages that have a label, and those that were changed last with the day", async () => {
    const next = new Date().getUTCFullYear() + 1; // of a day of this year, the year is not said
    mock.timers.enable({ apis: ["Date"], now: Date.parse(`${next}-03-01T12:00:00Z`) });
    const more = { project: "Shed" };
    const oars = await published("Oars", "Two.", { ...more, labels: ["gear"] });
    mock.timers.setTime(Date.parse(`${next}-03-02T12:00:00Z`));
    const words = "{{label gear}}\n\n---\n\n{{label  none }}\n\n---\n\n{{recent}}\n\n---\n\n{{children}}";
    const shed = await published("Shed", words, more);
    const page = await open(shed, await person("Ria", "root"), { ...DESK, locale: "en-US", timezoneId: "UTC" });
    const text = inside(page, "Shed");
    await expect(text.getByRole("list").first()).toHaveText("Oars");
    await expect(text.getByRole("link", { name: "Oars" }).first()).toHaveAttribute("href", oars);
    const last = text.getByRole("list").last().getByRole("listitem");
    await expect(last).toHaveText([`Shed Mar 2, ${next}`, `Oars Mar 1, ${next}`]);
    await expect(text.getByText("No pages yet.")).toHaveCount(2);
  });

  it("shows a macro only where one stands on a line of its own, and says why it shows none", async () => {
    mayLog(/Failed to load resource/);
    const moon = await published("Moon", "Far away.", { project: "Sky" });
    const words = `Not {{toc}} here.\n\n    {{recent}}\n\n{{include ${moon}}}\n\n{{toc}}\n{{unknown}}\n`;
    const guide = await published("Guide", words, { project: "Harbor" });
    const page = await open(guide, mika);
    const text = inside(page, "Guide");
    await expect(text.getByText("Not {{toc}} here.")).toBeVisible();
    await expect(text.getByRole("code")).toHaveText("{{recent}}");
    await expect(text.getByText("{{unknown}}")).toBeVisible();
    await expect(text.getByText("Only a page of the same project can be embedded.")).toBeVisible();
    await expect(text.getByText("No sections yet.")).toBeVisible();

    await page.route(/macros\.json/, (route) => route.abort());
    await page.reload();
    await expect(text.getByText("This list could not be loaded.")).toBeVisible();
    await expect(text.getByText("No sections yet.")).toBeVisible(); // which it needs to ask nobody for
  });

  it("keeps the words in a table whole on a phone, and lets one move it in its box", async () => {
    const long = "Everything that one has to know before the boat leaves, and what to do when it does not.";
    const far = `https://example.com/${"a".repeat(200)}`;
    const text = `| Who | Wind | 状態 | Notes |\n|---|---|---|---|\n| Mika | north | 進行中 | ${long.repeat(3)} |\n| Noa | west | 済み | ${far} |`;
    const page = await open(await published("Crew", text), mika, PHONE);
    const table = inside(page, "Crew").getByRole("table");
    const lines = await table.locator("tr > :nth-child(-n + 3)").evaluateAll((cells) =>
      cells.map((cell) => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        return words.getClientRects().length;
      }),
    );
    expect(lines).toEqual(Array(9).fill(1));
    expect(await table.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeGreaterThan(0);
    expect(await table.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  it("shows no other pages on a public link", async () => {
    const guide = await published("Guide", "{{toc}}\n\n{{children}}\n\n## Ropes\n\nMade by {{field: Sam}}.");
    const text = inside(await open(await shared(guide, mika)), "Guide");
    await expect(text.getByRole("link", { name: "Ropes" })).toBeVisible();
    await expect(text.getByText("Not shown on a public link.")).toBeVisible();
    await expect(text.getByText("Made by Sam.")).toBeVisible();
  });

  it("gives each section an address of its own", async () => {
    const words = `{{toc}}\n\n## Tides\n\n### High & low\n\n## Tides\n\n<h2 id="wind">Winds</h2>\n\n## 潮の香り\n\n## …\n`;
    const links = inside(await open(await published("Guide", words), mika), "Guide").getByRole("link");
    await expect(links).toHaveText(["Tides", "High & low", "Tides", "Winds", "潮の香り", "…"]);
    const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")));
    expect(hrefs).toEqual(["#tides", "#high-low", "#tides-2", "#wind", "#潮の香り", "#section"]);
  });

  it("leaves it to the browser when the person wants a link in another tab, or its file", async () => {
    const boat = await published("Boat", "Red.");
    const html = `<!doctype html><a href="${boat}">Boat</a> <a href="${boat}" target="_blank">In a tab</a>
      <a href="sails.pdf" download>Keep</a>`;
    const page = await open(await published("Desk", html, { files: { "sails.pdf": "%PDF-" } }), mika);
    const link = (name: string) => inside(page, "Desk").getByRole("link", { name });
    for (const click of [() => link("In a tab").click(), () => link("Boat").click({ modifiers: ["ControlOrMeta"] })]) {
      const [tab] = await Promise.all([page.context().waitForEvent("page"), click()]);
      await expect(tab).toHaveURL(new RegExp(boat.slice("/a/".length))); // or to sign in for it, for the tab is new
      await tab.close();
    }
    await Promise.all([page.waitForRequest(/sails\.pdf$/), link("Keep").click()]);
    await expect(page.getByRole("region")).toHaveCount(0);
  });

  it("opens another screen of the site, which no frame can show, in a tab, and keeps the page", async () => {
    const key = await issue("Mend the pier");
    const words = `The [pier](/issues/${key}) and the [harbour](/p/Harbor).`;
    const html = `<!doctype html><a href="/issues/${key}">pier</a>`;
    const plan = await published("Harbor plan", words, { project: "Harbor" });
    for (const [address, title, name, leadsTo] of [
      [plan, "Harbor plan", "pier", `/issues/${key}`],
      [plan, "Harbor plan", "harbour", "/p/Harbor"],
      [await published("Harbor map", html), "Harbor map", "pier", `/issues/${key}`],
    ] as const) {
      const page = await open(address, mika);
      const link = inside(page, title).getByRole("link", { name, exact: true });
      const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
      await expect(tab).toHaveURL(leadsTo);
      await expect(tab.getByRole("main")).toBeVisible();
      await expect(link).toBeVisible();
    }
  });

  const exceptInWebKit = { skip: BROWSER === "webkit" }; // which drags the link itself, whatever is selected
  it("lets the person drag words that they have selected, also those of a link", exceptInWebKit, async () => {
    const link = `<a href="${await published("Boat", "Red.")}">North harbour</a>`;
    const page = await open(await published("Desk", `<!doctype html>${link}<p><textarea></textarea></p>`), mika);
    const [words, box] = [inside(page, "Desk").getByRole("link"), inside(page, "Desk").getByRole("textbox")];
    await words.selectText();
    await words.dragTo(box);
    await expect(box).toHaveValue("North harbour");
  });

  it("follows a link in a drawing like any other", async () => {
    const drawing = (href: string) => `<svg><a href="${href}"><text y="20">Boat</text></a></svg>`;
    const desk = await published("Desk", `<!doctype html>${drawing(await published("Boat", "Red."))}`);
    const page = await open(desk, mika);
    await inside(page, "Desk").getByText("Boat").click();
    await expect(page.getByRole("region", { name: "Boat" })).toBeVisible();

    await page.goto(await published("Shed", `The ${drawing("https://example.com/")} is there.`)); // in Markdown
    await expect(inside(page, "Shed").locator("svg a")).toHaveAttribute("target", "_blank");
  });

  it("shows Markdown as it was written when its renderer does not load", async () => {
    mayLog(/Failed to load resource/);
    const page = await open("/", mika);
    await page.route(/marked/, (route) => route.abort());
    await page.goto(await published("Boat", "The boat is **red**."));
    await expect(inside(page, "Boat").getByText("The boat is **red**.")).toBeVisible();
  });

  it("says so when the site does not give the text, and shows nothing else in its place", async () => {
    mayLog(/Failed to load resource/);
    const page = await open("/", mika);
    await page.route(/index\.md/, (route) => route.fulfill({ status: 410, body: "This link has expired" }));
    await page.goto(await published("Boat", "Red."));
    await expect(inside(page, "Boat").getByRole("main")).toHaveText("This page could not be loaded.");
  });

  it("tells times by the reader's own clock", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-03-01T23:30:00Z") });
    const boat = await published("Boat", "Red.");
    const tokyo = { ...DESK, timezoneId: "Asia/Tokyo", locale: "en-US" };
    const page = await open(`${boat}?versions=1`, await person("Ria", "root"), tokyo);
    await expect(beside(page).getByTitle("Mar 2, 2027 8:30")).toBeVisible();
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

  it("is at the same place again on the way back from another screen, and after a reload", async () => {
    const lines = "A line.\n\n".repeat(60);
    const page = await open(await published("Log", `${lines}Halfway.\n\n${lines}`), mika);
    const halfway = inside(page, "Log").getByText("Halfway.");
    const spot = () => halfway.evaluate((words) => Math.round(words.getBoundingClientRect().top));
    await halfway.scrollIntoViewIfNeeded();
    const before = await spot();
    // The page tells how far it is a moment after the last movement.
    await expect
      .poll(() => page.evaluate(() => (history.state as { spot?: number } | null)?.spot ?? 0))
      .toBeGreaterThan(0);
    await page.getByRole("link", { name: "Search", exact: true }).first().click();
    await expect(page).toHaveTitle(/^Search/);
    await page.goBack();
    await expect(halfway).toBeInViewport();
    expect(Math.abs((await spot()) - before)).toBeLessThanOrEqual(1);
    await page.reload();
    await expect(halfway).toBeInViewport();
    expect(Math.abs((await spot()) - before)).toBeLessThanOrEqual(1);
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
    const boat = await published("Boat", "The boat is red.", { project: "Quay" });
    const page = await open(boat, mika);
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await published("Boat", "The boat is blue.", { over: boat, base_version: 1 });
    await comeBack(page);
    await expect(strip(page)).toContainText("laptop saved version 2");
    await expect(inside(page, "Boat").getByText("The boat is red.")).toBeVisible();
    await strip(page).getByRole("button", { name: "Show it" }).click();
    await expect(inside(page, "Boat").getByText("The boat is blue.")).toBeVisible();
    await expect(strip(page)).toBeEmpty();
  });

  it("shows an older version, and what changed since", async () => {
    const plan = await published("Plan", "Sail on Monday.\n\nTake bread.");
    await published("Plan", "Sail on Tuesday.\n\nTake bread.", { over: plan, base_version: 1 });
    const page = await open(plan, mika);
    const versions = await openBeside(page, "Versions");
    await versions.getByRole("link", { name: "Version 1" }).click();
    const bar = page.getByRole("group", { name: "Version 1" });
    await expect(bar).toBeVisible();
    await expect(inside(page, "Plan").getByText("Sail on Monday.")).toBeVisible();
    await bar.getByRole("link", { name: "Show the latest" }).click();
    await expect(inside(page, "Plan").getByText("Sail on Tuesday.")).toBeVisible();
    await expect(bar).toBeHidden();

    await versions.getByRole("link", { name: "Changes" }).click();
    await expect(page.getByRole("deletion")).toHaveText("Sail on Monday.");
    await expect(page.getByRole("insertion")).toHaveText("Sail on Tuesday.");
  });

  it("compares two others as soon as one of them is chosen, which is no step of the way back", async () => {
    const plan = await published("Plan", "Sail on Monday.");
    await published("Plan", "Sail on Tuesday.", { over: plan, base_version: 1 });
    await published("Plan", "Sail on Friday.", { over: plan, base_version: 2 });
    const page = await open(`${plan}/diff`, mika);
    const from = page.getByRole("combobox", { name: "Before" });
    await expect(page.getByRole("deletion")).toHaveText("Sail on Tuesday.");
    await page.evaluate(() => document.body.append("the same document"));
    const steps = await page.evaluate(() => history.length);
    await from.selectOption("Version 1");
    await expect(page.getByRole("deletion")).toHaveText("Sail on Monday.");
    await expect(page).toHaveURL(/diff\?from=1&to=3$/);
    // Escape closes something, or does nothing: it is no search, whose words it takes away.
    await from.press("Escape");
    await expect(from).toHaveValue("1");
    await expect(page.getByText("the same document")).toBeAttached();
    expect(await page.evaluate(() => history.length)).toBe(steps);
    await page.getByRole("link", { name: "Plan" }).first().click();
    await expect(inside(page, "Plan").getByText("Sail on Friday.")).toBeVisible();
  });

  it("goes back to an older version, which is a new one then", async () => {
    const plan = await published("Plan", "Sail on Monday.");
    await published("Plan", "Sail on Tuesday.", { over: plan, base_version: 1 });
    const page = await open(`${plan}/v/1?versions=1`, mika);
    await page.getByRole("button", { name: "Go back to this version" }).click();
    await expect(said(page)).toContainText("Version 1 is the latest again, as a new version");
    await expect(page).toHaveURL(new RegExp(`${plan}\\?versions=1`));
    await expect(inside(page, "Plan").getByText("Sail on Monday.")).toBeVisible();
    await expect(beside(page).locator(".row[aria-current]")).toContainText(["Version 3"]);
  });
});

describe("the files of a page in Markdown", () => {
  const drawing = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" />`;
  const picture = (page: Page, title: string) => inside(page, title).getByRole("img", { name: "Drawing" });
  const link = (page: Page, title: string, name: string) => inside(page, title).getByRole("link", { name });

  /** Follows a link that opens a tab, and closes that. Gives what is written there. */
  async function readInTab(page: Page, title: string, name: string): Promise<string> {
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link(page, title, name).click()]);
    const text = await tab.locator("body").innerText();
    await tab.close();
    return text;
  }

  it("are shown in it, and open beside it or in a tab", async () => {
    mayLog(/InvalidPDF/); // sails.pdf is only called so
    const lines = "A line.\n\n".repeat(60);
    const words = `![Drawing](boat.svg)\n\n[Sails](sails.pdf) [Tide](tide.txt) [Go on](#end)\n\n${lines}## End\n\n${lines}`;
    const files = { "boat.svg": drawing(30), "sails.pdf": "%PDF-", "tide.txt": "High at noon." };
    const page = await open(await published("Boat", words, { files }), mika);
    await expect(picture(page, "Boat")).toHaveJSProperty("naturalWidth", 30);
    expect(await readInTab(page, "Boat", "Tide")).toBe("High at noon.");
    await link(page, "Boat", "Sails").click();
    await expect(paper(page, "sails.pdf")).toBeVisible();
    await link(page, "Boat", "Go on").click();
    await expect(inside(page, "Boat").getByRole("heading", { name: "End" })).toBeInViewport();
  });

  it("are found from the folder of the text, however it names them, and on a public link", async () => {
    const words = `![Drawing](boat.svg) ![Drawing](../shed/boat.svg) <img alt="Drawing" src="./boat.svg#x">
      <img alt="Drawing" srcset="boat.svg 1x, ../shed/boat.svg 2x"> <svg><image href="boat.svg" /></svg>
      [Tide](../tide.txt) [Harbor](/a/harbor) [Mail](mailto:sam@example.com) [This](#this)`;
    const files = {
      "docs/boat.md": words,
      "docs/boat.svg": drawing(30),
      "shed/boat.svg": drawing(40),
      "boat.svg": drawing(50),
      "tide.txt": "High at noon.",
    };
    const boat = await published("Boat", "", { entry: "docs/boat.md", files });
    for (const page of [await open(boat, mika), await open(await shared(boat, mika))]) {
      await expect(picture(page, "Boat")).toHaveCount(4);
      const pictures = await picture(page, "Boat").all();
      const widths = [30, 40, 30, 30];
      for (const [i, one] of pictures.entries()) await expect(one).toHaveJSProperty("naturalWidth", widths[i]);
      expect(await readInTab(page, "Boat", "Tide")).toBe("High at noon.");
      const named = inside(page, "Boat").locator("main [href]");
      const hrefs = await named.evaluateAll((all) => all.map((element) => element.getAttribute("href")));
      expect(hrefs).toEqual([
        "../docs/boat.svg",
        "../docs/../tide.txt",
        "/a/harbor",
        "mailto:sam@example.com",
        "#this",
      ]);
    }
  });

  it("are those of the page that is embedded, not of the page around it", async () => {
    const more = { project: "Harbor", files: { "boat.svg": drawing(30), "tide.txt": "High at noon." } };
    const words = "![Drawing](boat.svg) [Tide](tide.txt)";
    const shed = await published("Shed", words, more);
    const page = await open(await published("Guide", `{{include ${shed}}}`, more), mika);
    await expect(inside(page, "Guide").getByRole("img", { name: "Drawing" })).not.toHaveAttribute("src");
    await link(page, "Guide", "Tide").click();
    await expect(paper(page, "Shed")).toBeVisible(); // which has the file
  });
});
