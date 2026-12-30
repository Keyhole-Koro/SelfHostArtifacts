/** What issues ask the owner, as it is drawn on a screen, and what becomes of an answer. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { browserPost, ORIGIN, signedFetch } from "./support/helpers.ts";
import { agent, begin, did, hiddenIn, issue, json, owner, page, partOf, see, wordsOf } from "./support/project.ts";

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
});

const COLOURS = { choices: ["Red", "Blue"], decision: "Which colour?" };
const api = "/api/v1/issues";
const read = async (key: string) => (await (await signedFetch(agent, "GET", `${api}/${key}`)).json()) as any;
const asking = (key: string, body: string, more: object = {}) =>
  json("POST", `${api}/${key}/comments`, { body, ask: true, ...more });

/** Sends a form of an issue, from a browser in this language. */
async function send(path: string, form: Record<string, string>, language = "en") {
  const all = { csrf: owner.csrf, ...form };
  const answer = await browserPost(`/issues/${path}`, owner.cookie, all, ORIGIN, { "accept-language": language });
  const { status, headers } = answer;
  return { status, to: headers.get("location"), about: headers.get("x-about"), text: await answer.text() };
}
/** Answers the oldest question of an issue that is still open. */
async function answer(key: string, form: Record<string, string>) {
  const [{ id, as_of }] = (await read(key)).questions;
  const all = { decides: "1", reply_to: id, as_of, back: "/p/Harbor", ...form };
  return { all, ...(await send(`${key}/comments`, all)) };
}

describe("a question", () => {
  const drawn = async (key: string, language = "en") => {
    const { html } = await see(`/p/Harbor?open=${key}`, owner, { "accept-language": language });
    return partOf(html, 'data-region="right"');
  };

  it("has its choices one under the other with numbers, and at last room for another answer", async () => {
    const key = await issue("Harbor", "Paint the boat", COLOURS);
    expect(wordsOf(await drawn(key))).toContain("Which colour? 1 Red 2 Blue Write another answer Answer");
    expect(wordsOf(await drawn(key, "ja"))).toContain("1 Red 2 Blue ほかの答えを書く 答える");
  });

  it("tells which choice is recommended", async () => {
    const key = await issue("Harbor", "Paint the pier", { ...COLOURS, recommended: "Blue" });
    expect((await read(key)).questions[0]).toMatchObject({ choices: ["Red", "Blue"], recommended: "Blue" });
    expect(wordsOf(await drawn(key))).toContain("1 Red 2 Blue Recommended Write");
    const { id } = await asking(key, "And the mast?", { choices: ["White", "Black"], recommended: "White" });
    expect((await read(key)).questions[1]).toMatchObject({ id, recommended: "White" });
    expect((await read(key)).comment_list[0].recommended).toBe("Blue");
  });

  it("recommends nothing that cannot be chosen", async () => {
    const key = await issue("Harbor", "Paint the crane");
    for (const wrong of [{ choices: ["Red"], recommended: "red" }, { recommended: "Red" }])
      await expect(asking(key, "Which colour?", wrong), JSON.stringify(wrong)).rejects.toThrow(
        /recommended has to be one of the choices, word for word/,
      );
  });

  it("offers nothing twice, also when the lines break elsewhere", async () => {
    const key = await issue("Harbor", "Paint the shed");
    for (const choices of [
      ["Red", "Blue", "Red"],
      ["Light red", "Light\nred"],
    ])
      await expect(asking(key, "Which colour?", { choices })).rejects.toThrow("choices: a choice is there twice");
  });

  it("shows the beginning of a long text, and the rest at a press", async () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `- Reason ${i + 1}`).join("\n");
    const long = await issue("Harbor", "Long", { decision: lines(9) });
    expect(await drawn(long)).toMatch(/<\/ul>\s*<\/div><details class="rest"><summary>Read on/);
    const words = await issue("Harbor", "A few lines, of which each is short on a phone", {
      decision: "word ".repeat(60),
    });
    expect(await drawn(words)).toContain('<details class="rest where-narrow">');
    const short = await issue("Harbor", "Short", { decision: lines(3) });
    expect(await drawn(short)).not.toContain("Read on");
    const link = `[here](https://example.com/${"x".repeat(600)})`;
    expect(await drawn(await issue("Harbor", "Link", { decision: link })), "addresses take no room").not.toContain(
      "Read on",
    );
    const code = (language: string) => `Like this?\n\n\`\`\`${language}\n${lines(9)}\n\`\`\`\n`;
    expect(await drawn(await issue("Harbor", "Code", { decision: code("ts") }))).toContain("Read on");
    const diagram = await issue("Harbor", "Diagram", { decision: code("mermaid") });
    expect(await drawn(diagram), "a diagram is seen as a whole").not.toContain("Read on");
  });

  it("reads like any comment while its issue is closed, since nobody asks it then", async () => {
    const key = await issue("Harbor", "Buy a second boat", { decision: "Is it worth it?" });
    const both = async () => [wordsOf((await see(`/issues/${key}`)).html), wordsOf(await drawn(key))];
    expect((await both())[0]).toContain("It waits for your answer above");
    await json("PATCH", `${api}/${key}`, { state: "canceled" });
    for (const screen of await both()) {
      expect(screen).toContain("Is it worth it?");
      expect(screen).not.toContain("It waits for your answer above");
    }
  });
});

describe("an answer", () => {
  it("that comes too late is told what counts, in the language of the reader", async () => {
    const key = await issue("Harbor", "Name the boat", { decision: "Which name?", choices: ["Gull", "Tern"] });
    const { all } = await answer(key, { choice: "Gull", body: "**Not** the other one." });
    const late = await send(`${key}/comments`, { ...all, choice: "Tern" }, "en");
    expect(late).toMatchObject({ status: 409, text: `${key} is answered already: “Gull”`, about: `/issues/${key}` });
    expect((await send(`${key}/comments`, all, "ja")).text).toBe(`${key}には、もう「Gull」と答えています。`);
    const agentAsks = json("POST", `${api}/${key}/comments`, { body: "Tern", settles: true, reply_to: all.reply_to });
    await expect(agentAsks, "an agent reads what to do next").rejects.toThrow(/Read what was decided first/);
  });

  it("to a question that somebody found settled is told so", async () => {
    const key = await issue("Harbor", "Sell the boat", { decision: "Sell it?" });
    const { all } = await answer(key, { settle: "1" });
    expect((await send(`${key}/comments`, { ...all, settle: "", body: "Yes" })).text).toBe(
      `${key} is off the list: nothing to decide.`,
    );
  });

  it("to an issue that waited without a question, and does not any more, leads to it", async () => {
    const key = await issue("Harbor", "Look at the anchor");
    await json("PATCH", `${api}/${key}`, { waiting: true });
    await send(`${key}/comments`, { decides: "1", settle: "1" });
    expect(await send(`${key}/comments`, { decides: "1", body: "It is fine." })).toMatchObject({
      status: 409,
      about: `/issues/${key}`,
    });
  });

  it("is not taken on an issue that was closed meanwhile", async () => {
    const key = await issue("Harbor", "Lend the boat", COLOURS);
    const [{ id, as_of }] = (await read(key)).questions;
    await json("PATCH", `${api}/${key}`, { state: "canceled" });
    const form = { decides: "1", reply_to: id, as_of, choice: "Red" };
    expect(await send(`${key}/comments`, form)).toMatchObject({
      status: 400,
      text: `${key} is closed: Canceled. To answer, open it again first.`,
      about: `/issues/${key}`,
    });
    expect((await send(`${key}/comments`, { ...form, settle: "1" }, "ja")).text).toBe(
      `${key}は取りやめになっています。答えるなら、先に状態を戻してください。`,
    );
    await json("PATCH", `${api}/${key}`, { state: "todo" });
    expect((await read(key)).questions, "opened again, it asks as before").toMatchObject([{ id }]);
    await json("PATCH", `${api}/${key}`, { state: "canceled" });
    await json("POST", `${api}/${key}/comments`, { body: "They said red.", settles: true });
    expect((await read(key)).comments, "an agent may still write down what was decided").toBe(2);
  });
});

describe("the line after an answer", () => {
  const lineAt = async (address: string | null, language = "en"): Promise<string> =>
    partOf((await see(address!, owner, { "accept-language": language })).html, 'class="toast"');
  /** Answers, and gives the line that the front of the project has then, or the screen `at` another address. */
  async function line(key: string, form: Record<string, string>, language = "en", at = "/p/Harbor"): Promise<string> {
    const { to } = await answer(key, { back: `${at}?${did(`answered.${key}`)}`, ...form });
    expect(to).toMatch(new RegExp(`^${at}\\?`));
    return lineAt(to, language);
  }
  /** Presses what takes it back. */
  const takeBack = (key: string, line: string, language?: string) => {
    const [, action] = new RegExp(`/issues/(${key}/comments/[^"]+)`).exec(line)!;
    return send(action!, hiddenIn(line, `/issues/${action}`), language);
  };

  it("says what was answered, the beginning of what is long, and no mark of how it was written", async () => {
    const key = await issue("Harbor", "Mend the net", COLOURS);
    await asking(key, "How?");
    expect(wordsOf(await line(key, { choice: "Red" }, "ja"))).toContain(`${key}に「Red」と答えました 元に戻す`);
    expect(
      wordsOf(await line(key, { body: "**Twice**, with the thread that was left over.\n\nNot today." })),
    ).toContain(`${key} is answered: “Twice, with the thread that w…” Undo`);
  });

  it("quotes nothing of an answer without words", async () => {
    const key = await issue("Harbor", "Draw the line", COLOURS);
    expect(wordsOf(await line(key, { body: "---" }))).toContain(`${key} is answered Undo`);
    await asking(key, "Where?");
    expect(wordsOf(await line(key, { body: "---" }, "ja"))).toContain(`${key}に答えました 元に戻す`);
  });

  it("stands on a page as well, where one can answer beside it", async () => {
    const at = `/a/${await page("Harbor", "Map")}`;
    const key = await issue("Harbor", "Tar the deck", COLOURS);
    expect(wordsOf(await line(key, { choice: "Red" }, "en", at))).toContain(`${key} is answered: “Red” Undo`);
    await asking(key, "How?");
    expect(wordsOf(await line(key, { settle: "1" }, "en", at)), "it is about no comment on the page").toMatch(
      new RegExp(`^${key} is off your list(?! Undo)`),
    );
  });

  it("takes it back, unless somebody has gone on from it", async () => {
    const key = await issue("Harbor", "Clean the hull", COLOURS);
    const first = await line(key, { choice: "Red" });
    expect(await takeBack(key, first)).toMatchObject({ status: 303, to: `/p/Harbor?${did("undone")}` });
    expect((await read(key)).questions).toHaveLength(1);
    const again = await line(key, { choice: "Blue" });
    await json("POST", `${api}/${key}/comments`, { body: "Blue it is. I have bought the paint." });
    expect(await takeBack(key, again)).toMatchObject({
      status: 409,
      text: `${key} has moved on since, so this can’t be undone. Write a comment instead.`,
      about: `/issues/${key}`,
    });
    expect((await takeBack(key, again, "ja")).text).toContain("元に戻せません");
    expect((await read(key)).questions).toEqual([]);
  });

  it("is about that answer, whatever they have answered since, and is none when it is gone", async () => {
    const key = await issue("Harbor", "Coil the ropes", COLOURS);
    await asking(key, "How many?");
    const back = `/p/Harbor?${did(`answered.${key}`)}`;
    const { to } = await answer(key, { back, choice: "Red" });
    await answer(key, { back, body: "Two" });
    expect(wordsOf(await lineAt(to))).toContain(`${key} is answered: “Red” Undo`);
    const [red] = (await read(key)).comment_list.filter((comment: any) => comment.answers);
    await send(`${key}/comments/${red.id}/delete`, { back: "/p/Harbor" });
    expect(await lineAt(to)).toBe("");
  });

  it("is about nothing that somebody else wrote", async () => {
    const key = await issue("Harbor", "Stow the ropes", COLOURS);
    const { id } = await json("POST", `${api}/${key}/comments`, { body: "They said red.", settles: true });
    expect(await lineAt(`/p/Harbor?${did(`answered.${key}.${id}`)}`)).toBe("");
  });
});

describe("an answer that is taken back", () => {
  const takeBack = async (key: string) => {
    const given = (await read(key)).comment_list.findLast((comment: any) => comment.answers);
    return send(`${key}/comments/${given.id}/delete`, { back: "/p/Harbor?did=undone" });
  };

  it("leaves its question as it was, and no other one", async () => {
    const key = await issue("Harbor", "Buy sails", COLOURS);
    await answer(key, { choice: "Red" });
    await asking(key, "How many?");
    const before = await read(key);
    await answer(key, { body: "Two" });
    expect((await read(key)).decision_since).toBeNull();
    expect(await takeBack(key)).toMatchObject({ status: 303, to: "/p/Harbor?did=undone" });
    expect(await read(key)).toMatchObject({ decision_since: before.decision_since, questions: before.questions });
    expect(wordsOf((await see(`/issues/${key}`)).html)).toMatch(/You took back an answer \d+:\d\d/);
  });

  it("has an issue wait again that waited without a question", async () => {
    const key = await issue("Harbor", "Look at the rudder");
    await json("PATCH", `${api}/${key}`, { waiting: true });
    await send(`${key}/comments`, { decides: "1", body: "It is fine." });
    expect((await read(key)).decision_since).toBeNull();
    await takeBack(key);
    expect((await read(key)).decision_since).not.toBeNull();
  });

  it("wakes no issue that is closed", async () => {
    const key = await issue("Harbor", "Caulk the deck", COLOURS);
    await answer(key, { choice: "Blue" });
    await json("PATCH", `${api}/${key}`, { state: "done" });
    await takeBack(key);
    expect((await read(key)).decision_since).toBeNull();
  });
});
