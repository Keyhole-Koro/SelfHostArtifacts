/** Where the owner reviews an issue, what comes of that by what it says there, and what the lists show of it. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { createDevice, sessionCookie, signedJson, type TestDevice } from "./support/helpers.ts";
import { agent, begin, guest, hiddenIn, issue, json, owner, partOf, see, send, wordsOf } from "./support/project.ts";
import { env } from "./support/runtime.ts";

let desk: TestDevice;
/** The owner in a browser that a link from their computer has signed in: it only looks. */
let looking: typeof owner;
const HOUR = 36e5;

beforeAll(async () => {
  await begin();
  desk = await createDevice("desk");
  looking = await sessionCookie({ userId: owner.userId });
  await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/trackers", { project: "Lighthouse", key: "LIG" });
});

/** The computers that take up reviewed issues, and of which projects. Null: of none. */
async function take(projects: string[] | null, by = agent): Promise<void> {
  const answer = await signedJson(by, "POST", "/api/v1/issues/takes", { projects });
  if (!answer.ok) throw new Error(await answer.text());
}
/** As if a computer had not said so again for so many hours. */
const silentFor = (name: string, hours: number) =>
  env.DB.prepare("update devices set takes_at = ? where name = ?")
    .bind(new Date(Date.now() - hours * HOUR).toISOString(), name)
    .run();

/** What the issue says of it, on its own screen and beside a list: both say the same. */
async function says(key: string, who = owner, lang = "en"): Promise<string> {
  const headers = { "accept-language": lang };
  const [own, beside] = [
    (await see(`/issues/${key}`, who, headers)).html,
    (await see(`/p/Harbor/issues?open=${key}`, who, headers)).html,
  ].map((html) => wordsOf(/<div class="reviewing">(?:<div class="is">.*?<\/div>)?.*?<\/div>/s.exec(html)?.[0] ?? ""));
  expect(beside).toBe(own!);
  return own!;
}
const press = async (key: string, path = `/issues/${key}`) =>
  send(`/issues/${key}/reviewed`, hiddenIn((await see(path)).html, `/issues/${key}/reviewed`));

describe("an issue that nobody has begun", () => {
  it("can be reviewed where a computer takes up issues by itself, and has nothing to press elsewhere", async () => {
    const key = await issue("Harbor", "Mend the crane", { body: "It creaks." });
    expect(await says(key)).toBe("");
    await take(["Lighthouse"]);
    expect(await says(key)).toBe("");
    await take(["harbor", "Lighthouse"]);
    expect(await says(key)).toBe("Mark as reviewed Then laptop starts on it by itself.");
    expect(await says(key, owner, "ja")).toBe(
      "レビュー済みにする laptopのエージェントが、自分で始めるようになります。",
    );
    await take(["Harbor"], desk);
    expect(await says(key)).toBe("Mark as reviewed Then desk or laptop starts on it by itself.");
    // It is the owner's to say, with their passkey.
    for (const who of [guest, looking]) expect(await says(key, who)).toBe("");
    await take(null, desk);
  });

  it("says who starts on it once it is reviewed, and leads back to where the button was pressed", async () => {
    const key = await issue("Harbor", "Mend the winch");
    const list = `/p/Harbor/issues?open=${key}`;
    expect(await press(key, list)).toMatchObject({ status: 303, to: list });
    expect(await says(key)).toMatch(
      /^Reviewed (just now|\d+:\d\d) Take back laptop starts on it as soon as it is free\.$/,
    );
    expect(await says(key, owner, "ja")).toMatch(
      /^レビュー済み .* 取り消す laptopのエージェントが、空きしだい始めます。$/,
    );
    // Whoever cannot take it back is told, and whoever is not the owner no more than that.
    expect(await says(key, looking)).toMatch(/^Reviewed \S+( \S+)? laptop starts on it as soon as it is free\.$/);
    expect(await says(key, guest)).toMatch(/^Reviewed (just now|\d+:\d\d)$/);
    expect(await press(key)).toMatchObject({ to: `/issues/${key}` });
    expect(await says(key)).toBe("Mark as reviewed Then laptop starts on it by itself.");
  });

  it("says what it waits for before somebody starts on it", async () => {
    const [rope, hook] = [await issue("Harbor", "Order the rope"), await issue("Harbor", "Order the hook")];
    const [asks, blocked, whole] = [
      await issue("Harbor", "Choose the flag", { decision: "Which one?" }),
      await issue("Harbor", "Hang the rope", { blocked_by: [rope] }),
      await issue("Harbor", "Mend the roof"),
    ];
    await issue("Harbor", "Mend the gutter", { parent: whole });
    for (const key of [asks, blocked, whole]) await press(key);
    const word = async (key: string) => (await says(key)).replace(/^.* Take back /, "");
    expect(await word(asks)).toBe("laptop starts on it once the question is answered.");
    expect(await word(blocked)).toBe(`laptop starts on it once ${rope} is done.`);
    expect(await word(whole)).toBe("laptop starts on it once its parts are done.");
    await json("PATCH", `/api/v1/issues/${blocked}`, { blocked_by: [hook] });
    expect(await word(blocked)).toBe(`laptop starts on it once ${rope}, ${hook} are done.`);
    // A computer that is off comes before all that, and one that takes up nothing any more starts on nothing.
    await silentFor("laptop", 14);
    expect(await word(blocked)).toBe("laptop starts on it once it is on again.");
    await take(null);
    expect(await word(blocked)).toBe("Just now, no computer starts on issues by itself.");
    await take(["Harbor"]);
  });

  it("is not to be reviewed any more once somebody has begun it", async () => {
    const key = await issue("Harbor", "Mend the pier");
    await press(key);
    await json("PATCH", `/api/v1/issues/${key}`, { state: "in_progress" });
    expect(await says(key)).toBe("");
  });
});

describe("the lists of issues", () => {
  const rows = async (path: string, who = owner): Promise<string> =>
    wordsOf(partOf((await see(path, who)).html, 'data-region="centre"'));

  it("show which are reviewed, and can be narrowed to those or to the others that nobody has begun", async () => {
    const [lens, wick] = [await issue("Lighthouse", "Clean the lens"), await issue("Lighthouse", "Trim the wick")];
    await issue("Lighthouse", "Count the ships", { state: "in_progress" });
    const menu = async (path: string, who = owner) =>
      wordsOf(
        /<div class="pop"(>.*?)<\/div><\/details>/s.exec((await see(path, who)).html.split("list-head")[1]!)![1]!,
      );
    // While nothing is reviewed there is nothing to choose.
    expect(await menu("/p/Lighthouse/issues")).toBe("Settings of issues");
    await take(["Lighthouse"], desk);
    await press(wick);

    for (const path of ["/p/Lighthouse/issues", "/p/Lighthouse/issues?as=board", "/p/Lighthouse"])
      expect(await rows(path), path).toMatch(new RegExp(`Trim the wick ${wick} Reviewed`));
    expect(await rows("/p/Lighthouse/issues")).toMatch(new RegExp(`Clean the lens ${lens} (?!Reviewed)`));
    expect(await rows("/p/Lighthouse/issues", guest)).toContain(`${wick} Reviewed`);

    expect(await menu("/p/Lighthouse/issues")).toBe("Review All Reviewed 1 Not reviewed 1 Settings of issues");
    expect((await see("/p/Lighthouse/issues", guest)).html).not.toContain("Not reviewed");
    const [those, others] = [
      await rows("/p/Lighthouse/issues?issues.reviewed=true"),
      await rows("/p/Lighthouse/issues?issues.reviewed=false"),
    ];
    expect(those).toContain("Trim the wick");
    expect(those).not.toMatch(/Clean the lens|Count the ships/);
    expect(others).toContain("Clean the lens");
    expect(others).not.toMatch(/Trim the wick|Count the ships/);
    // Once the last one is begun there is nothing to choose, and the way out of the list stays.
    await json("PATCH", `/api/v1/issues/${wick}`, { state: "in_progress" });
    expect(await menu("/p/Lighthouse/issues?issues.reviewed=true")).toBe("Settings of issues");
    expect(await rows("/p/Lighthouse/issues?issues.reviewed=true")).toContain("Nothing fits. Show all");
  });
});

describe("the computers in the settings", () => {
  it("tell which of them start on reviewed issues by themselves", async () => {
    await take(["Harbor", "Lighthouse"]);
    await take(null, desk);
    const page = wordsOf((await see("/settings/devices")).html);
    expect(page.match(/Starts on reviewed issues of [\w, ]+ by itself/g)).toEqual([
      "Starts on reviewed issues of Harbor, Lighthouse by itself",
    ]);
    // One that is removed does nothing any more.
    await send(`/settings/devices/${agent.id}/revoke`);
    expect((await env.DB.prepare("select takes, takes_at from devices where id = ?").bind(agent.id).first())!).toEqual({
      takes: null,
      takes_at: null,
    });
  });
});
