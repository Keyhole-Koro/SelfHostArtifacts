import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator, Page } from "playwright";
import { answered, expect, hold, mayLog, open, PHONE, signIn, TABLET } from "./browser.ts";
import { beside, centre, follow, panel, press, project, said, UPRIGHT } from "./project.ts";
import { changed, elsewhere, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const answer = (where: Page | Locator) => where.getByRole("textbox", { name: "Write your answer" });
const wish = (page: Page) => panel(page).getByRole("textbox");

describe("what one writes on the screen of a project", () => {
  it("is still there after a look at something else, until it is sent", async () => {
    const harbor = { project: "Harbor", key: "HAR" };
    await issue("Which paint?", { ...harbor, decision: "Which one do we take?" });
    await issue("Paint the pier", harbor);
    const page = await open("/p/Harbor", mika);
    await follow(centre(page), "HAR-1");
    await answer(page).last().fill("The red one, as it");
    await follow(centre(page), "Paint the pier");
    await expect(beside(page, "HAR-2")).toBeVisible();
    await follow(centre(page), "HAR-1");
    await expect(answer(beside(page, "HAR-1"))).toHaveValue("The red one, as it");
    await page.reload();
    await expect(answer(beside(page, "HAR-1"))).toHaveValue("The red one, as it");
    // The question stands in the centre too.
    await expect(centre(page).getByRole("textbox")).toHaveValue("The red one, as it");

    await centre(page).getByRole("textbox").fill("The red one, as it lasts");
    await expect(answer(beside(page, "HAR-1"))).toHaveValue("The red one, as it lasts");
    await press(centre(page), "Answer");
    await expect(said(page)).toBeVisible();
    await issue("Which paint?", { ...harbor, decision: "And which one for the mast?" });
    await page.reload();
    await expect(centre(page).getByRole("textbox")).toHaveValue("");
  });

  it("stays in the panel through its history and Escape", async () => {
    await project("Quay", "QUA");
    const page = await open("/p/Quay?panel=ask", mika);
    await wish(page).fill("Put the map");
    await follow(panel(page), "History");
    await follow(panel(page), "Ask");
    await expect(wish(page)).toHaveValue("Put the map");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await follow(page, "Change");
    await expect(wish(page)).toHaveValue("Put the map");

    await press(panel(page), "Send");
    await expect(panel(page).getByRole("listitem")).toContainText("Put the map");
    await expect(wish(page)).toHaveValue("");
    await page.reload();
    await expect(wish(page)).toHaveValue("");
  });

  it("leaves in its field what one adds while it is being sent, without the words that have arrived", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole?panel=ask", mika);
    const goOn = await hold(page, /\/wishes$/);
    await wish(page).fill("Put the map");
    await press(panel(page), "Send");
    await wish(page).press("End");
    await wish(page).pressSequentially(" on the right");
    goOn();
    await expect(panel(page).getByRole("listitem")).toContainText("Put the map");
    // As with a comment (comments.test.ts): what is sent next does not say the same words again.
    await expect(wish(page)).toHaveValue("on the right");
    await page.reload();
    await expect(wish(page)).toHaveValue("on the right");
  });

  it("stands in its field again once one takes it back", async () => {
    await issue("Which rope?", { project: "Dune", key: "DUN", decision: "What do you think?" });
    const page = await open("/p/Dune", mika);
    await answer(page).fill("Hemp, as it floats");
    await press(page, "Answer");
    await press(said(page), "Undo");
    await expect(answer(page)).toHaveValue("Hemp, as it floats");
  });

  it("stands in the field for a comment, one press away, when nobody asks for it any more", async () => {
    mayLog(/status of 4/);
    const key = await issue("Which rope?", { project: "Reef", key: "REE", decision: "What do you think?" });
    const page = await open("/p/Reef", mika, PHONE);
    await answer(page).fill("Hemp, as it floats");
    await changed(key, { state: "canceled" });
    await press(page, "Answer");
    await expect(said(page)).toContainText(`${key} is closed: Canceled.`);
    await expect(answer(page)).toHaveCount(0);
    await follow(said(page), "Show it");
    await expect(page).toHaveURL(`/issues/${key}`);
    await expect(page.getByRole("textbox", { name: "Comment" })).toHaveValue("Hemp, as it floats");
    await press(page, "Comment");
    await expect(page.getByRole("article").last()).toContainText("Hemp, as it floats");
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Comment" }), "and it is no draft any more").toHaveValue("");
  });

  it("makes room for an example only where nothing is written", async () => {
    await project("Dock", "DOC");
    const page = await open("/p/Dock?panel=ask", mika);
    const examples = panel(page).locator(".rows").first().getByRole("link");
    const [first, second] = await examples.allTextContents();
    await wish(page).fill("Put");
    await wish(page).fill("");
    await examples.first().click();
    await expect(wish(page)).toHaveValue(first!);
    await examples.nth(1).click();
    await expect(wish(page)).toHaveValue(second!);
    await wish(page).fill("Put the map");
    const address = await examples.first().getAttribute("href");
    await examples.first().click();
    await expect(page).toHaveURL(address!);
    await expect(wish(page)).toHaveValue("Put the map");
  });

  it("waits on the device while one signs in again, which leads back to it", async () => {
    await issue("Which rope?", { project: "Pier", key: "PIE", decision: "What do you think?" });
    const page = await open("/p/Pier", mika);
    await answer(page).fill("Hemp");
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    await press(page, "Answer");
    await expect(said(page)).toContainText("Not sent: you are signed out. What you wrote is kept on this device.");
    await expect(answer(page)).toHaveValue("Hemp");
    await follow(said(page), "Sign in");
    await expect(page).toHaveURL("/auth/login?next=%2Fp%2FPier");
    await page.context().addCookies(cookies);
    await page.goto(new URL(page.url()).searchParams.get("next")!);
    await expect(answer(page)).toHaveValue("Hemp");
  });

  it("is sent as well when one has signed in again in another window since", async () => {
    await issue("Which rope?", { project: "Jetty", key: "JET", decision: "What do you think?" });
    const page = await open("/p/Jetty", mika);
    await answer(page).fill("Hemp");
    await signIn(page.context(), await elsewhere(mika));
    mayLog(/status of 403/);
    await press(page, "Answer");
    await expect(centre(page).getByText("What do you think?")).toBeHidden();
    await page.goto("/p/Jetty?open=JET-1");
    await expect(beside(page, "JET-1")).toContainText("Hemp");
  });

  it("stays in its field when there is no network", async () => {
    await issue("Which rope?", { project: "Wharf", key: "WHA", decision: "What do you think?" });
    const page = await open("/p/Wharf", mika);
    mayLog(/Failed to load resource/);
    await answer(page).fill("Hemp");
    await page.context().setOffline(true);
    await press(page, "Answer");
    await expect(said(page)).toHaveText("No answer from the site: this may not have arrived.Try again");
    await expect(answer(page)).toHaveValue("Hemp");
    await page.context().setOffline(false);
    const sent = answered(page, /\/comments$/);
    await press(page, "Answer");
    await sent;
    await expect(centre(page).getByText("What do you think?")).toBeHidden();
  });
});

describe("the field for the agent beside a list", () => {
  const strand = { project: "Strand", key: "STR", body: "Knot by knot.\n\n".repeat(40) };
  const field = (page: Page, key: string) => beside(page, key).getByRole("textbox", { name: "Tell the agent" });
  /** What one sees in the last line of the pane. */
  const atTheEdge = (page: Page) =>
    page.locator(".chosen").evaluate((pane) => {
      const { left, width, bottom } = pane.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, bottom - 1)?.className;
    });

  it("stands in sight at the foot of the longest issue, and what one sends is among its comments", async () => {
    for (const screen of [TABLET, PHONE]) {
      const key = await issue("Mend the net", strand);
      const page = await open(`/p/Strand?open=${key}`, mika, screen);
      await expect(field(page, key)).toBeInViewport({ ratio: 1 });
      await expect.poll(() => atTheEdge(page), "nothing of the issue shows below it").toBe("tell");
      await field(page, key).fill("With the strong thread");
      await press(beside(page, key), "Comment");
      await expect(said(page)).toHaveText(`Sent to ${key}Undo`);
      await expect(field(page, key)).toHaveValue("");
      await expect(field(page, key).locator(".."), "one has written it").toHaveCSS("box-shadow", "none");
      await expect(beside(page, key).getByRole("article")).toContainText("With the strong thread");
      await page.close();
    }
  });

  it("does not push the issue away when there is more to read than room", async () => {
    const key = await issue("Mend the net", { ...strand, body: "Knot by knot." });
    const page = await open(`/p/Strand?open=${key}`, mika, TABLET);
    const pane = page.locator(".chosen");
    const free = await pane.evaluate((it) => it.clientHeight - it.querySelector(".detail")!.clientHeight);
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height - free + 10 });
    await field(page, key).fill("With the strong thread");
    await press(beside(page, key), "Comment");
    await expect(said(page)).toContainText("Sent");
    const [top, more] = await pane.evaluate((it) => [it.scrollTop, it.scrollHeight - it.clientHeight]);
    expect(more).toBeGreaterThan(0);
    expect(top).toBe(0);
  });

  it("has no line over it on a phone without a script either", async () => {
    const key = await issue("Mend the net", strand);
    const page = await open(`/p/Strand?open=${key}`, mika, { ...PHONE, javaScriptEnabled: false });
    await field(page, key).fill("With the strong thread");
    await press(beside(page, key), "Comment");
    const [line, box] = [(await said(page).boundingBox())!, (await field(page, key).boundingBox())!];
    expect(line.y + line.height).toBeLessThanOrEqual(box.y);
  });

  it("has the words again that one takes back, and no line lies over them", async () => {
    const words = "With the strong thread,\nwhich lies on the shelf,\nand not before the tide is in";
    for (const [size, screen] of Object.entries({ phone: PHONE, upright: UPRIGHT })) {
      const key = await issue("Mend the net", strand);
      const page = await open(`/p/Strand?open=${key}`, mika, screen);
      const isFree = async () => {
        const [line, box] = [(await said(page).boundingBox())!, (await field(page, key).boundingBox())!];
        return line.y + line.height <= box.y || line.x + line.width <= box.x;
      };
      await field(page, key).fill(words);
      await press(beside(page, key), "Comment");
      await expect(said(page)).toContainText("Sent");
      expect(await isFree(), size).toBe(true);
      await press(said(page), "Undo");
      await expect(said(page)).toHaveText("Undone");
      await expect(field(page, key)).toHaveValue(words);
      expect(await isFree(), size).toBe(true);
      await page.close();
    }
  });

  it("keeps what one has begun since then, when one takes back what one has sent", async () => {
    const key = await issue("Mend the net", strand);
    const page = await open(`/p/Strand?open=${key}`, mika);
    await field(page, key).fill("With the strong thread");
    await press(beside(page, key), "Comment");
    await expect(said(page)).toContainText("Sent");
    await field(page, key).fill("And dry it first");
    await press(said(page), "Undo");
    await expect(said(page)).toHaveText("Undone");
    await page.reload();
    await expect(field(page, key)).toHaveValue("And dry it first");
  });
});
