/** A PDF of a page opens in a paper: at the page that the link names, to find words in, to make bigger and to keep. */
import { readFile } from "node:fs/promises";
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { expect, inside, kept, mayLog, onPaper, open, PHONE, paper } from "./browser.ts";
import { openBeside } from "./page.ts";
import { type Person, person, published, shared } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/**
 * What a PDF says when it opens with a password, which is "anchor" here: /O and /U come from it as the standard has it
 * (ISO 32000-1, 7.6.3). The words themselves are not encrypted.
 */
const LOCK = `/ID [<${"00".repeat(16)}> <${"00".repeat(16)}>] /Encrypt << /Filter /Standard /V 4 /R 4 /Length 128 /P -4
  /O <d677bcd8605482b2d2fb06636fbb56b9476b59687160b3b436f6e6183508c9a3>
  /U <bdf57b0f478e71d0ba0d9a4caac72a8000000000000000000000000000000000>
  /CF << /StdCF << /CFM /V2 /AuthEvent /DocOpen /Length 16 >> >> /StmF /Identity /StrF /Identity >>`;

/** A PDF with these words on a page each. */
function pdf(pages: string[], lock = ""): string {
  const kids = pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} /MediaBox [0 0 600 800] >>`,
    ...pages.flatMap((words, i) => {
      const drawn = `BT /F 40 Tf 60 700 Td (${words}) Tj ET`;
      const font = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>";
      return [
        `<< /Type /Page /Parent 2 0 R /Contents ${4 + 2 * i} 0 R /Resources << ${font} >> >>`,
        `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
      ];
    }),
  ];
  let file = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const place = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return `${file}xref\n0 ${size}\n0000000000 65535 f \n${places.join("")}trailer << /Size ${size} /Root 1 0 R ${lock} >>\nstartxref\n${file.length}\n%%EOF\n`;
}

describe("a PDF", () => {
  it("opens at the page that the link names, and finds words", async () => {
    const files = { "sails.pdf": pdf(["Main sail", "Engine", "Small sail"]) };
    const plans = await published("Plans", `<!doctype html><a href="sails.pdf#page=3">Sails</a>`, { files });
    const page = await open(await published("Desk", `My [plans](${plans}).`), mika);
    await inside(page, "Desk").getByRole("link", { name: "plans" }).click();
    await onPaper(page, "Plans").getByRole("link", { name: "Sails" }).click();
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await expect.poll(() => kept(page)).toContain("sails.pdf");
    await page.reload();
    await expect(sails.getByText("Small sail")).toBeInViewport();

    await sails.getByText("Small sail").click();
    await page.keyboard.press("ControlOrMeta+F");
    await page.keyboard.type("sail");
    await expect(sails.getByText("2 / 2")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(sails.getByText("Main sail")).toBeInViewport();
    await page.keyboard.press("Escape"); // ends the search
    await page.keyboard.press("Escape");
    await expect(paper(page, "sails.pdf")).toHaveCount(0);
  });

  it("goes to another page in the paper that has it open, and opens no second paper", async () => {
    const files = { "sails.pdf": pdf(["Main sail", "Engine", "Small sail"]) };
    const html = `<!doctype html><a href="sails.pdf">Sails</a> <a href="sails.pdf#page=3">The small one</a>`;
    const page = await open(await published("Plans", html, { files }), mika);
    await inside(page, "Plans").getByRole("link", { name: "Sails" }).click();
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("Main sail")).toBeInViewport();
    await inside(page, "Plans").getByRole("link", { name: "The small one" }).click();
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await expect(sails.getByText("3 / 3")).toBeVisible();
    await expect(page.getByRole("main").getByRole("region")).toHaveCount(1);
    // It opens at that page the next time.
    await expect.poll(() => kept(page)).toContain('"page":3');
    await inside(page, "Plans").getByRole("link", { name: "Sails", exact: true }).click();
    await expect(page.getByRole("main").getByRole("region")).toHaveCount(1);
    await expect(sails.getByText("3 / 3")).toBeVisible();
  });

  /** Opens a new page with a link to sails.pdf, which is this file, and follows it. */
  async function opened(file: string, before?: (page: Page) => Promise<unknown>): Promise<Page> {
    const html = `<!doctype html><a href="sails.pdf">Sails</a>`;
    const page = await open(await published("Plans", html, { files: { "sails.pdf": file } }), mika);
    await before?.(page);
    await inside(page, "Plans").getByRole("link", { name: "Sails" }).click();
    return page;
  }

  it("is made bigger and smaller, fits the paper again, and is saved", async () => {
    const page = await opened(pdf(["Main sail"]));
    const sails = onPaper(page, "sails.pdf");
    const words = sails.getByText("Main sail");
    const width = async () => (await words.boundingBox())?.width ?? Number.NaN; // while it is drawn again
    const fit = sails.getByRole("button", { name: "Fit" });
    const first = await width();
    await expect(fit).toHaveAttribute("aria-pressed", "true");
    await sails.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(width).toBeGreaterThan(first);
    await expect(fit).toHaveAttribute("aria-pressed", "false");
    await sails.getByRole("button", { name: "Zoom out" }).click();
    await sails.getByRole("button", { name: "Zoom out" }).click();
    await expect.poll(width).toBeLessThan(first);
    await fit.click();
    await expect.poll(width).toBeCloseTo(first, 0);
    await page.setViewportSize({ width: 1300, height: 900 }); // and it goes on fitting as the paper gets narrower
    await expect.poll(width).toBeLessThan(first);
    const saved = page.waitForEvent("download");
    await paper(page, "sails.pdf").getByRole("link", { name: "Download" }).click();
    expect((await saved).suggestedFilename()).toBe("sails.pdf");
  });

  it("opens in a tab on a public link, where it can be saved as well", async () => {
    const files = { "plans/sails.pdf": pdf(["Main sail", "Engine", "Small sail"]) };
    const address = await published("Plans", "The [sails](plans/sails.pdf#page=3).", { files });
    const page = await open(await shared(address, mika));
    const link = inside(page, "Plans").getByRole("link", { name: "sails" });
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await expect(tab.getByText("Small sail")).toBeInViewport();
    await expect(tab).toHaveTitle("sails.pdf");
    const saved = tab.waitForEvent("download");
    await tab.getByRole("button", { name: "Download" }).click();
    expect((await saved).suggestedFilename()).toBe("sails.pdf");
    expect(await readFile(await (await saved).path(), "utf8")).toBe(files["plans/sails.pdf"]);
  });

  /** So many pages, with "Sheet 1", "Sheet 2" and so on written on them. */
  const sheets = (count: number): string => pdf(Array.from({ length: count }, (_, i) => `Sheet ${i + 1}`));

  it("is read with the keys as soon as it is open, and after a press on anything in it", async () => {
    const page = await opened(sheets(12));
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("1 / 12")).toBeVisible();
    await page.keyboard.press("End");
    await expect(sails.getByText("12 / 12")).toBeVisible();
    await sails.getByRole("button", { name: "Zoom out" }).click(); // the keys are on a button of the bar now,
    await page.keyboard.press("Home");
    await expect(sails.getByText("1 / 12")).toBeVisible();
    await sails.getByText("1 / 12").click(); // and now on nothing
    await page.keyboard.press("PageDown");
    await page.keyboard.press("PageDown");
    await expect(sails.getByText("1 / 12")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(paper(page, "sails.pdf")).toHaveCount(0);
  });

  it("is read with the keys in a tab of its own, too", async () => {
    const address = await published("Plans", "The [sails](sails.pdf).", { files: { "sails.pdf": sheets(12) } });
    const page = await open(await shared(address, mika));
    const link = inside(page, "Plans").getByRole("link", { name: "sails" });
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await expect(tab.getByText("1 / 12")).toBeVisible();
    await tab.keyboard.press("End");
    await expect(tab.getByText("12 / 12")).toBeVisible();
    // The pages glide there. Pressed on the way, Home stops in WebKit as far from the top as it was from the end.
    const at = () => tab.locator("#container").evaluate((el) => el.scrollTop);
    await expect
      .poll(async () => {
        const before = await at();
        await tab.waitForTimeout(400);
        return (await at()) === before;
      })
      .toBe(true);
    await tab.keyboard.press("Home");
    await expect(tab.getByText("Sheet 1", { exact: true })).toBeInViewport();
    await tab.keyboard.press("Space");
    await expect(tab.getByText("Sheet 1", { exact: true })).not.toBeInViewport();
  });

  it("is made bigger and smaller with Ctrl and the wheel, and with Ctrl and plus, minus and 0", async () => {
    const page = await opened(sheets(3));
    const sails = onPaper(page, "sails.pdf");
    const words = sails.getByText("Sheet 1", { exact: true });
    const fit = sails.getByRole("button", { name: "Fit" });
    await expect(sails.getByText("1 / 3")).toBeVisible();
    const box = async () =>
      (await words.boundingBox()) ?? { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: 0 };
    const width = async () => (await box()).width;
    const first = await box();
    const pointer = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await page.keyboard.down("ControlOrMeta");
    for (let turn = 0; turn < 4; turn++) await page.mouse.wheel(0, -100);
    await page.keyboard.up("ControlOrMeta");
    await expect.poll(width).toBeGreaterThan(first.width * 1.5);
    await expect(fit).toHaveAttribute("aria-pressed", "false");
    const now = await box(); // what the pointer is on stays under it
    expect(Math.abs(now.x + now.width / 2 - pointer.x)).toBeLessThan(now.width / 2);
    expect(Math.abs(now.y + now.height / 2 - pointer.y)).toBeLessThan(now.height / 2);

    await page.keyboard.press("ControlOrMeta+0");
    await expect.poll(width).toBeCloseTo(first.width, 0);
    await expect(fit).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ControlOrMeta+Minus");
    await expect.poll(width).toBeLessThan(first.width);
    await page.keyboard.press("ControlOrMeta+Equal");
    await page.keyboard.press("ControlOrMeta+Shift+Equal"); // "+" on most keyboards
    await expect.poll(width).toBeGreaterThan(first.width);
    await page.keyboard.press("ControlOrMeta+0");
    await page.mouse.wheel(0, 900); // and without Ctrl the wheel scrolls, as ever
    await expect(words).not.toBeInViewport();
    await expect(fit).toHaveAttribute("aria-pressed", "true");
  });

  it("is made bigger by two fingers on a trackpad as Safari says them", async () => {
    const page = await opened(sheets(3));
    const sails = onPaper(page, "sails.pdf");
    const words = sails.getByText("Sheet 1", { exact: true });
    await expect(sails.getByText("1 / 3")).toBeVisible();
    const width = async () => (await words.boundingBox())?.width ?? Number.NaN;
    const first = await width();
    // No browser of the tests has fingers: the three things that Safari says of them, as it says them.
    await sails.locator("#container").evaluate((pages) => {
      const say = (type: string, scale: number) => {
        const said = new Event(type, { bubbles: true, cancelable: true });
        pages.dispatchEvent(Object.assign(said, { scale, clientX: 100, clientY: 100 }));
      };
      say("gesturestart", 1);
      say("gesturechange", 1.2);
      say("gesturechange", 1.6);
    });
    await expect.poll(width).toBeGreaterThan(first * 1.5);
    await expect.poll(width).toBeLessThan(first * 1.7);
    await expect(sails.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");
  });

  /** What this step in the history of the browser has with it, such as the place in a PDF. */
  const keptWithStep = (page: Page): Promise<string> => page.evaluate(() => JSON.stringify(history.state));

  /**
   * A PDF says where the reader is a moment after it rests. Resolves when what `read` gives is like this, and has been
   * the same for longer than that moment.
   */
  async function hasSaid(read: () => string | Promise<string>, like: RegExp): Promise<void> {
    let last = "";
    const isSaid = async () => {
      const [before, now] = [last, await read()];
      last = now;
      return now === before && like.test(now);
    };
    await expect.poll(isSaid, { intervals: [400] }).toBe(true);
  }

  it("is at the same lines and as large after a reload, and on the way back from another screen", async () => {
    const files = { "sails.pdf": sheets(12) };
    const text = "The [sails](sails.pdf#page=3), and the [ropes](#ropes) below.\n\n## Ropes\n\nHemp.";
    const page = await open(await published("Plans", text, { files }), mika);
    const link = inside(page, "Plans").getByRole("link", { name: "sails" });
    await link.click();
    const sails = onPaper(page, "sails.pdf");
    const fit = sails.getByRole("button", { name: "Fit" });
    const last = sails.locator(".page").last();
    const top = async () => Math.round((await last.boundingBox())?.y ?? Number.NaN);
    const width = async () => Math.round((await last.boundingBox())?.width ?? Number.NaN);
    await expect(sails.getByText("3 / 12")).toBeVisible();
    await sails.getByRole("button", { name: "Zoom in" }).click();
    await page.keyboard.press("End");
    for (let line = 0; line < 4; line++) await page.keyboard.press("ArrowUp");
    await expect(sails.getByText("12 / 12")).toBeVisible();
    await hasSaid(() => keptWithStep(page), /"page":1[12]/); // the page that is at the upper edge
    let before = await top();
    const wide = await width();
    const isThereAgain = async () => {
      await expect(fit).toHaveAttribute("aria-pressed", "false");
      await expect.poll(top).toBeCloseTo(before, -0.5); // to a few pixels
      expect(await width()).toBe(wide);
    };

    await page.reload();
    await isThereAgain();
    await page.getByRole("link", { name: "Search", exact: true }).first().click();
    await expect(page).toHaveTitle(/^Search/);
    await page.goBack();
    await isThereAgain();
    // What opens beside the page is another step for the browser, and the place goes along.
    await openBeside(page, "Details");
    await isThereAgain();
    await page.reload();
    await isThereAgain();
    // So is another place in the page. The step before it knows an older place in the PDF, and learns the new one.
    await inside(page, "Plans").getByRole("link", { name: "ropes" }).click();
    await expect(page).toHaveURL(/#ropes$/);
    await page.reload();
    await isThereAgain();
    await sails.locator("#container").press("Home");
    await sails.locator("#container").press("PageDown");
    await hasSaid(() => keptWithStep(page), /"page":[12],/);
    before = await top();
    await page.goBack();
    await expect(page).not.toHaveURL(/#ropes$/);
    await page.reload();
    await isThereAgain();

    // Whoever closes the paper and presses the link once more gets what the link says.
    await paper(page, "sails.pdf").getByRole("button", { name: "Close" }).click();
    await link.click();
    await expect(sails.getByText("3 / 12")).toBeVisible();
    await expect(fit).toHaveAttribute("aria-pressed", "true");
  });

  it("is at the same lines after a step to another file of its page, when the screen is loaded anew there", async () => {
    const other = "<!doctype html><title>Other</title><h1>Other file</h1>";
    const home = `<!doctype html><title>Plans</title><a href="sails.pdf#page=3">sails</a> <a href="other.html">other</a>`;
    const files = { "sails.pdf": sheets(12), "other.html": other };
    const page = await open(await published("Plans", home, { files }), mika);
    await inside(page, "Plans").getByRole("link", { name: "sails" }).click();
    const sails = onPaper(page, "sails.pdf");
    const last = sails.locator(".page").last();
    const top = async () => Math.round((await last.boundingBox())?.y ?? Number.NaN);
    await expect(sails.getByText("3 / 12")).toBeVisible();
    await sails.getByRole("button", { name: "Zoom in" }).click();
    await page.keyboard.press("End");
    for (let line = 0; line < 4; line++) await page.keyboard.press("ArrowUp");
    await hasSaid(() => keptWithStep(page), /"page":1[12]/);
    const [before, wide] = [await top(), (await last.boundingBox())!.width];

    await inside(page, "Plans").getByRole("link", { name: "other" }).click();
    await expect(inside(page, "Plans").getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (history.state as { file?: string } | null)?.file)).toBe("other.html");
    await page.reload();
    await expect(inside(page, "Plans").getByRole("heading", { name: "Other file" })).toBeVisible();
    await expect(sails.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(top).toBeCloseTo(before, -0.5);
    expect((await last.boundingBox())!.width).toBeCloseTo(wide, 0);
  });

  it("is at the same lines again on a phone, where it covers the page", async () => {
    const files = { "sails.pdf": sheets(12) };
    const page = await open(await published("Plans", "The [sails](sails.pdf#page=3).", { files }), mika, PHONE);
    await inside(page, "Plans").getByRole("link", { name: "sails" }).tap();
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("3 / 12")).toBeVisible();
    // A finger pushes the pages up to the last but one.
    await sails.locator("#container").tap();
    await sails
      .locator("#container")
      .evaluate((pages) => pages.scrollTo(0, pages.scrollHeight - 2 * pages.clientHeight));
    await hasSaid(() => keptWithStep(page), /"page":1[01]/);
    const last = sails.locator(".page").last();
    const top = async () => Math.round((await last.boundingBox())?.y ?? Number.NaN);
    const before = await top();
    await page.reload();
    await expect.poll(top).toBeCloseTo(before, -0.5);
    await page.goBack();
    await expect(paper(page, "sails.pdf")).toHaveCount(0);
  });

  it("is at the same lines again when its own tab is loaded anew", async () => {
    const address = await published("Plans", "The [sails](sails.pdf#page=3).", { files: { "sails.pdf": sheets(12) } });
    const page = await open(await shared(address, mika));
    const link = inside(page, "Plans").getByRole("link", { name: "sails" });
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    const last = tab.locator(".page").last();
    const top = async () => Math.round((await last.boundingBox())?.y ?? Number.NaN);
    await expect(tab.getByText("3 / 12")).toBeVisible();
    await tab.keyboard.press("ControlOrMeta+Minus");
    await tab.keyboard.press("End");
    await tab.keyboard.press("ArrowUp");
    await hasSaid(() => tab.url(), /#file=sails\.pdf&page=1[12]&zoom=\d/); // the address goes along
    const before = await top();
    await tab.reload();
    await expect(tab.getByText("12 / 12")).toBeVisible();
    await expect(tab.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(top).toBeCloseTo(before, -0.5);

    // Whoever writes another page into the address goes there, in the PDF as it is open.
    await tab.evaluate(() => location.replace(location.hash.replace(/&page=.*/, "&page=7")));
    await expect(tab.getByText("7 / 12")).toBeVisible();
    await expect(tab.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");
  });

  it("goes through the places with the words, forward and back, and says when there are none", async () => {
    const page = await opened(pdf(["Main sail", "Engine", "Small sail"]));
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("1 / 3")).toBeVisible();
    const box = sails.getByRole("searchbox", { name: "Find in this PDF" });
    await box.fill("sail");
    await expect(sails.getByText("1 / 2")).toBeVisible();
    await sails.getByRole("button", { name: "Next match" }).click();
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await expect(sails.getByText("2 / 2")).toBeVisible();
    await sails.getByRole("button", { name: "Previous match" }).click();
    await expect(sails.getByText("Main sail")).toBeInViewport();
    await box.press("Shift+Enter"); // from the first to the last
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await box.fill("whale");
    await expect(sails.getByText("0", { exact: true })).toBeVisible();
    await box.fill("");
    await expect(sails.getByText("0", { exact: true })).toBeHidden();
    await expect(sails.getByText("3 / 3")).toBeVisible(); // a paper this narrow has room for the pages again
  });

  it("asks for its password until it is right", async () => {
    const sails = onPaper(await opened(pdf(["Main sail"], LOCK)), "sails.pdf");
    await expect(sails.getByText("Loading")).toBeHidden();
    await sails.getByLabel("This PDF needs a password.").fill("rope");
    await sails.getByRole("button", { name: "Open" }).click();
    await sails.getByLabel("That password is not right. Try again.").fill("anchor");
    await sails.getByLabel(/password/).press("Enter");
    await expect(sails.getByText("Main sail")).toBeVisible();
    await expect(sails.getByLabel(/password/)).toBeHidden();
  });

  it("says why it is not shown", async () => {
    mayLog(/./); // there it says so in the words of the browser and of PDF.js
    await expect(onPaper(await opened("Sails"), "sails.pdf").getByText("not a PDF, or it is damaged.")).toBeVisible();
    const plans = await open(await published("Plans", `<!doctype html><a href="oars.pdf">Oars</a>`), mika);
    await inside(plans, "Plans").getByRole("link", { name: "Oars" }).click();
    await expect(onPaper(plans, "oars.pdf").getByText("This page has no file oars.pdf.")).toBeVisible();
    const page = await opened(pdf(["Main sail"]), (it) => it.route(/pdfjs-dist/, (route) => route.abort()));
    await expect(onPaper(page, "sails.pdf").getByText("PDF.js did not load.")).toBeVisible();
  });

  it("opens in a browser of two years ago, too", async () => {
    const withoutWhatIsNew = (page: Page) =>
      page.addInitScript(() => {
        Reflect.deleteProperty(Map.prototype, "getOrInsertComputed");
        Reflect.deleteProperty(Uint8Array.prototype, "toHex");
        Reflect.deleteProperty(Promise, "try");
        Reflect.deleteProperty(URL, "parse");
        Reflect.deleteProperty(globalThis, "Iterator");
      });
    const page = await opened(pdf(["Main sail"]), withoutWhatIsNew);
    await expect(onPaper(page, "sails.pdf").getByText("Main sail")).toBeVisible();
  });

  it("is found from a folder as well, by the way that the page gives", async () => {
    const files = { "plans/sails.pdf": pdf(["Main sail"]) };
    const html = `<!doctype html><base href="plans/"><a href="sails.pdf" target="_blank">Sails</a>`;
    const page = await open(await published("Plans", html, { files }), mika);
    await inside(page, "Plans").getByRole("link", { name: "Sails" }).click();
    await expect(onPaper(page, "sails.pdf").getByText("Main sail")).toBeVisible();
  });
});
