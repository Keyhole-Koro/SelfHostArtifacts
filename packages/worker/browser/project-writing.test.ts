import { beforeAll, describe, it } from "@artifact/testing";
import type { Page } from "playwright";
import { answered, expect, hold, mayLog, open, signIn } from "./browser.ts";
import { beside, centre, follow, panel, press, project, said } from "./project.ts";
import { elsewhere, issue, type Person, person } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const answer = (page: Page) => page.getByRole("textbox", { name: "Write your answer" });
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
    await page.goBack();
    await expect(beside(page, "HAR-1").getByRole("textbox")).toHaveValue("The red one, as it");
    await page.reload();
    await expect(beside(page, "HAR-1").getByRole("textbox")).toHaveValue("The red one, as it");
    // The question stands in the centre too.
    await expect(centre(page).getByRole("textbox")).toHaveValue("The red one, as it");

    await centre(page).getByRole("textbox").fill("The red one, as it lasts");
    await expect(beside(page, "HAR-1").getByRole("textbox")).toHaveValue("The red one, as it lasts");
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

  it("stays in its field with what one adds while it is being sent", async () => {
    await project("Mole", "MOL");
    const page = await open("/p/Mole?panel=ask", mika);
    const goOn = await hold(page, /\/wishes$/);
    await wish(page).fill("Put the map");
    await press(panel(page), "Send");
    await wish(page).press("End");
    await wish(page).pressSequentially(" on the right");
    goOn();
    await expect(panel(page).getByRole("listitem")).toContainText("Put the map");
    await expect(wish(page)).toHaveValue("Put the map on the right");
  });

  it("stands in its field again once one takes it back", async () => {
    await issue("Which rope?", { project: "Dune", key: "DUN", decision: "What do you think?" });
    const page = await open("/p/Dune", mika);
    await answer(page).fill("Hemp, as it floats");
    await press(page, "Answer");
    await press(said(page), "Undo");
    await expect(answer(page)).toHaveValue("Hemp, as it floats");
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
    await expect(said(page)).toHaveText("Not sent. Check your connection.");
    await expect(answer(page)).toHaveValue("Hemp");
    await page.context().setOffline(false);
    const sent = answered(page, /\/comments$/);
    await press(page, "Answer");
    await sent;
    await expect(centre(page).getByText("What do you think?")).toBeHidden();
  });
});
