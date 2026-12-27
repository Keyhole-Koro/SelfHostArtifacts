/** Lines of Japanese break between phrases, never inside a word: Chromium does it by itself, the others with our script. */
import { beforeAll, describe, it } from "@rolltop/testing";
import type { Locator } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { DESK, expect, mayLog, open, PHONE, TABLET } from "./browser.ts";
import { choose, press, rail, said, send } from "./project.ts";
import { agent, issue, type Person, person, published } from "./seed.ts";

const QUESTION = "キャンセル料を、いつから、いくら取りますか";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** What stands in each line of a text. */
const linesOf = (text: Locator): Promise<string[]> =>
  text.evaluate((element) => {
    const lines: { top: number; says: string }[] = [];
    const letter = document.createRange();
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode())
      for (const [i, says] of [...texts.currentNode.nodeValue!].entries()) {
        letter.setStart(texts.currentNode, i);
        letter.setEnd(texts.currentNode, i + 1);
        const { top } = letter.getBoundingClientRect();
        const line = lines.at(-1);
        if (line && Math.abs(line.top - top) < 5) line.says += says;
        else lines.push({ top, says });
      }
    return lines.map(({ says }) => says);
  });

describe("a title in Japanese", () => {
  it("breaks between phrases, in a question and in a list", async () => {
    await issue(QUESTION, { project: "Harbor", key: "HAR", decision: "決めてください。" });
    await issue("ログインの上限回数を超えたら、メールでお知らせする", {
      project: "Harbor",
      key: "HAR",
      state: "in_progress",
    });
    const page = await open("/p/Harbor", mika, PHONE);
    const main = page.getByRole("main");
    expect(await linesOf(main.getByText(QUESTION))).toEqual(["キャンセル料を、いつから、", "いくら取りますか"]);
    expect(await linesOf(main.getByText("ログインの"))).toEqual([
      "ログインの上限回数を超えたら、",
      "メールでお知らせする",
    ]);
  });

  it("breaks so in the narrow left pane, where nothing stands beside it", async () => {
    for (const title of ["リリースノートの書き方", "画面の一覧と、それぞれの役割"])
      await published(title, `# ${title}`, { project: "Pier" });
    await issue("Paint it", { project: "Pier", key: "PIE", state: "todo" });
    const page = await open("/p/Pier", mika);
    const left = page.getByRole("complementary", { name: "Left pane" });
    expect(await linesOf(left.getByText("リリースノートの"))).toEqual(["リリースノートの", "書き方"]);
    expect(await linesOf(left.getByText("画面の一覧と"))).toEqual(["画面の一覧と、", "それぞれの役割"]);
  });

  it("breaks so under the sign of a project, however short its name is", async () => {
    await published("はじめに", "# はじめに", { project: "船乗りの教科書" });
    const page = await open("/", mika);
    expect(await linesOf(rail(page).locator(".label", { hasText: "船乗りの教科書" }))).toEqual(["船乗りの", "教科書"]);
  });

  it("stays untouched when something else on the screen changes, and is right where it is new", async () => {
    for (const title of [QUESTION, "決済サービスの切り替え"])
      await issue(title, { project: "Dock", key: "DOC", state: "todo" });
    const page = await open("/p/Dock", mika, { ...DESK, viewport: { width: 1000, height: 800 } });
    const title = page.getByRole("main").getByText(QUESTION);
    const end = await title.evaluateHandle((element) => element.lastChild);
    await title.click();
    const beside = page.getByRole("complementary", { name: "DOC-1" });
    expect(await linesOf(beside.getByRole("heading", { name: QUESTION }))).toEqual([
      "キャンセル料を、いつから、",
      "いくら取りますか",
    ]);
    expect(await title.evaluate((element, end) => element.lastChild === end, end)).toBe(true);
  });

  it("is not all that breaks so: what a script says by itself does as well", async () => {
    const share = { v: 1, iv: "A".repeat(16), ct: "A".repeat(64) };
    const made = await signedJson(await agent(), "POST", "/api/v1/secrets", { label: "門", share });
    const { url } = (await made.json()) as { url: string };
    const page = await open(url, undefined, { ...PHONE, locale: "ja" }); // without the key of the link
    const lines = await linesOf(page.getByText("リンクが途中で切れています"));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line).toMatch(/(?:。|、|届いた)$/);
  });
});

describe("a refusal in Japanese", () => {
  it("breaks between phrases as well", async () => {
    mayLog(/409/);
    const asks = { project: "Quay", key: "QUA", decision: "決めてください。", choices: ["鋼のロープ", "麻のロープ"] };
    const key = await issue("ロープを選ぶ", asks);
    const page = await open("/p/Quay", mika, { ...PHONE, locale: "ja-JP" });
    const settled = { body: "船長は、いつもの鋼のロープがよいそうです", settles: true };
    await send(`/issues/${key}/comments`, settled);
    await choose(page.getByRole("main"), "麻のロープ");
    await expect(said(page)).toContainText("と答えています");
    // Which phrases share a line is for the browser to say.
    const lines = await linesOf(said(page).locator("p"));
    expect(lines).toHaveLength(2);
    for (const phrase of ["「船長は、", "いつもの", "鋼の", "ロープが", "よいそうです」と", "答えています。"])
      expect(lines.join("|")).toContain(phrase);
  });

  it("to undo an answer has room in one line on a tablet", async () => {
    mayLog(/409/);
    const asks = { project: "Mole", key: "MOL", decision: "決めてください。", choices: ["鋼のロープ", "麻のロープ"] };
    const key = await issue("ロープを選ぶ", asks);
    const page = await open("/p/Mole", mika, { ...TABLET, locale: "ja-JP" });
    await choose(page.getByRole("main"), "麻のロープ");
    await expect(said(page)).toContainText("答えました");
    await send(`/issues/${key}/comments`, { body: "麻のロープを買いました。" });
    await press(said(page), "元に戻す");
    await expect(said(page)).toContainText("元に戻せません");
    expect(await linesOf(said(page).locator("p"))).toHaveLength(1);
  });
});
