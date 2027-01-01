/** What only a person can tell of what was made, as they read it: with its issue, and all that is left of a project. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { sessionCookie } from "./support/helpers.ts";
import {
  agent,
  begin,
  chips,
  did,
  dock,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
const JA = { "accept-language": "ja" };
const TURN = { title: "Turn the phone", expect: "The map fills the screen", device: "iPhone" };
const PRINT = { title: "Print the map", expect: "It is one sheet", url: "https://example.com/map?of=harbor" };
let robin: Who;

beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

const project = (name: string, key: string) => json("POST", "/api/v1/issues/trackers", { project: name, key });
const change = (key: string, update: object) => json("PATCH", `/api/v1/issues/${key}`, update);
const handed = async (name: string, title: string, tries: object[], more: object = {}): Promise<string> => {
  const key = await issue(name, title);
  await change(key, { report: "It is done.", tries, ...more });
  return key;
};
/** Where each thing to try that stands there is answered. */
const answers = (html: string): string[] => [
  ...new Set([...html.matchAll(/action="(\/issues\/[\w-]+\/tries\/\w+)"/g)].map(([, path]) => path!)),
];
/** What they read of the things to try that stand with an issue. */
const tries = (html: string): string => {
  const [, part = ""] = html.split('<div class="tries">');
  const words = wordsOf(`>${part.split("</section>")[0]}`.replace(/<details.*?<\/details>/gs, "…"));
  return words.split(/ (?:They stay until|Said since|Everything about)/)[0]!;
};
const review = async (name: string, key: string, who = owner, headers = {}) =>
  (await see(`/p/${name}/review?issue=${key}`, who, headers)).html;
const decide = (html: string): string => wordsOf(partOf(html, 'class="decide"').split("</section>")[0]!);
const toast = (html: string): string => wordsOf(partOf(html, 'class="toast"').split("</div>")[0]!);

describe("where an issue is received", () => {
  it("stands what there is to try, with who looked at it before, and then what they said of it", async () => {
    await project("Harbor", "HAR");
    const key = await handed("Harbor", "Draw the map", [TURN, PRINT], { checked: "Another agent found one hole." });
    const html = await review("Harbor", key);
    expect(read(html, "centre")).toContain("It is done. Checked Another agent found one hole. Things to try 0/2");
    expect(tries(html)).toBe(
      "Turn the phone The map fills the screen iPhone … It is right Print the map It is one sheet example.com Open … It is right",
    );
    expect(linkTo(html, "Open")).toBe(PRINT.url);
    expect(html).toMatch(/<a [^>]*href="https:\/\/example.com\/map[^>]*target="_blank" rel="noopener noreferrer"/);
    expect(read(html, "left")).toMatch(new RegExp(`Draw the map ${key} \\S+ Checked 2 to try`));
    const ja = await review("Harbor", key, owner, JA);
    expect(read(ja, "centre")).toContain("QA済み Another agent found one hole. 試すこと 0/2");
    expect(read(ja, "left")).toContain("QA済み 試すこと 2");

    const [turn, print] = answers(html) as [string, string];
    const back = hiddenIn(html, turn)["back"]!;
    expect(back).toBe(`/p/Harbor/review?issue=${key}`);
    expect((await send(turn, { good: "1", back })).to).toBe(back);
    await send(print, { body: "It is **two** sheets.\n\nThe second one is empty.", back });
    const after = await review("Harbor", key);
    expect(read(after, "centre")).toContain("Things to try 2/2");
    expect(tries(after)).toBe(
      "Turn the phone The map fills the screen iPhone It is right Take back Print the map It is one sheet example.com Not right It is two sheets. Take back",
    );
    expect(linkTo(after, "It is two sheets.")).toMatch(new RegExp(`^/issues/${key}#c-\\w+$`));
    expect(read(after, "left")).not.toContain("to try");
  });

  it("is given back with that alone, and receiving it is not what is most likely pressed any more", async () => {
    await project("Pier", "PIE");
    const key = await handed("Pier", "Mend the pier", [TURN, PRINT]);
    const html = await review("Pier", key);
    expect(decide(html)).toMatch(/^Once you receive it, the issue is done\./);
    await send(answers(html)[0]!, { body: "It is black." });
    const after = await review("Pier", key);
    expect(decide(after)).toBe(
      "Given back, the one thing that is not right goes to whoever works on it. Receive Give back",
    );
    expect(partOf(after, 'class="decide"')).toMatch(
      /<button class="btn">(?:(?!button).)*Receive.*class="btn go">Give back/s,
    );
    expect(partOf(after, 'class="decide"')).not.toContain("<textarea");
    await send(answers(after)[1]!, { body: "It is two sheets." });
    expect(decide(await review("Pier", key))).toContain("the 2 things that are not right go to");
    expect(decide(await review("Pier", key, owner, JA))).toBe(
      "戻すと、おかしい2件が、作った会話に届きます。 受け取る 戻す",
    );
    const form = hiddenIn(after, `/issues/${key}/return`);
    const { html: then } = await see((await send(`/issues/${key}/return`, form)).to);
    expect(toast(then)).toContain(`${key} is given back`);
    expect(wordsOf(partOf((await see(`/issues/${key}`)).html, 'data-region="centre"'))).not.toContain("Things to try");
  });

  it("is told to whoever does not receive it, who has nothing to press", async () => {
    await project("Cove", "COV");
    const key = await handed("Cove", "Mend the cove", [TURN]);
    for (const path of [`/p/Cove/review?issue=${key}`, `/issues/${key}`]) {
      const { html } = await see(path, guest);
      expect(answers(html)).toEqual([]);
      expect(tries(html)).toBe("Turn the phone The map fills the screen iPhone Nobody has tried it yet");
      expect(wordsOf(html)).not.toContain("They stay until you have said");
    }
  });
});

describe("the issue itself", () => {
  it("keeps what there is to try once it is done, and its history tells what was said", async () => {
    await project("Quay", "QUA");
    const key = await handed("Quay", "Mend the quay", [TURN, PRINT], { state: "in_review" });
    await change(key, { state: "done" });
    const { html } = await see(`/issues/${key}`);
    const [turn, print] = answers(html) as [string, string];
    expect(read(html, "centre")).toContain("They stay until you have said how it was, also after the merge.");
    await send(turn, { good: "1" });
    await send(turn, { take_back: "1" });
    await change(key, { tries: [PRINT] });
    await send(print, { body: "Two sheets." });
    const told = async (headers = {}) => read((await see(`/issues/${key}?all=1`, owner, headers)).html, "centre");
    expect(await told()).toContain("named what there is to try: “Turn the phone”, “Print the map”");
    expect(await told()).toContain("tried “Turn the phone”: it is right");
    expect(await told()).toContain("took back how “Turn the phone” was");
    expect(await told()).toContain("left out “Turn the phone” to try");
    expect(await told()).toContain("tried “Print the map”: it is not right");
    expect(await told(JA)).toContain("「Print the map」を試し、「おかしい」と回答");
  });
});

describe("all that is left to try in a project", () => {
  it("is a place of it while there is something, with how much waits for the reader", async () => {
    await project("Shoal", "SHO");
    const places = async (who = owner, headers = {}) =>
      wordsOf(partOf((await see("/p/Shoal", who, headers)).html, 'class="places"').split("</nav>")[0]!);
    const key = await issue("Shoal", "Mend the shoal", { state: "done" });
    expect(await places()).toBe("Top Sprint Issues 0");
    await change(key, { tries: [TURN, PRINT] });
    expect(await places()).toBe("Top Sprint To try 2 Issues 0");
    expect(await places(owner, JA)).toBe("トップ スプリント 試すこと 2 課題 0");
    expect(await places(guest), "who tries none of it").toBe("Top Issues 0");
    const home = async (who = owner) =>
      wordsOf(partOf((await see("/", who)).html, 'class="paper to-try"').split("</section>")[0]!);
    expect(await home()).toMatch(/^For you to try \d Sh Shoal 2 things/);
    await send(`/issues/${key}/receiver`, { receiver: robin.userId });
    expect(await places()).toBe("Top Sprint Issues 0");
    expect(await places(robin)).toContain("To try 2");
    expect(await home(robin)).toContain("Shoal");
    expect(await home()).not.toContain("Shoal");
    // It holds nothing up, so it is not among what the project counts as waiting.
    expect((await see("/", robin)).html).not.toMatch(/<title>\(\d/);
  });

  it("comes by device, what is in review first, and one after the other", async () => {
    await project("Reef", "REE");
    const isDone = await handed("Reef", "Mend the light", [{ ...TURN, title: "Look at the light" }]);
    await change(isDone, { state: "done" });
    const now = await handed("Reef", "Mend the reef", [
      { ...TURN, device: "iphone" },
      PRINT,
      { ...TURN, title: "Shake the phone" },
    ]);
    const at = async (on = "", who = owner, headers = {}) => see(`/p/Reef/try${on}`, who, headers);
    const titles = (html: string) =>
      [...html.matchAll(/<summary class="q-top">.*?<\/summary>/gs)].map(([s]) => wordsOf(`>${s}`));
    const { html } = await at();
    expect(chips(html)).toEqual(["[iphone 3]", "On any device 1"]);
    expect(titles(html)).toEqual([`Turn the phone ${now}`, `Shake the phone ${now}`, `Look at the light ${isDone}`]);
    expect(html.match(/<details class="q"[^>]* open>/g), "the first one is open").toHaveLength(1);
    expect(read(html, "centre")).toContain("For: Mend the reef");
    expect(dock(html)).toEqual([expect.stringMatching(/^Home \d$/), "Menu", "To try 4"]);
    const { html: any } = await at("?on=", owner, JA);
    expect(chips(any)).toEqual(["iphone 3", "[どの端末でも 1]"]);
    expect(titles(any)).toEqual([`Print the map ${now}`]);
    expect(linkTo(partOf(any, 'data-region="centre"'), "開く")).toBe(PRINT.url);
    expect(titles((await at("?on=IPHONE")).html)).toHaveLength(3);
    expect(titles((await at("?on=Watch")).html), "a device of which there is nothing any more").toHaveLength(3);
  });

  it("goes on with the next one, and the line that says so takes it back", async () => {
    await project("Dune", "DUN");
    const isDone = await handed("Dune", "Mend the dune", [TURN, { ...TURN, title: "Shake the phone" }]);
    await change(isDone, { state: "done" });
    const now = await handed("Dune", "Mend the fence", [PRINT]);
    const on = "/p/Dune/try?on=iPhone";
    const { html } = await see(on);
    const [turn, shake] = answers(html) as [string, string];
    const press = async (path: string, form: Record<string, string>) => {
      const { to } = await send(path, form);
      return { to, html: (await see(to)).html };
    };
    /** Each way to say how it was leads somewhere else. */
    const ways = (html: string, path: string) =>
      [...html.matchAll(new RegExp(`action="${path}".*?name="back" value="([^"]*)"`, "gs"))].map(([, back]) =>
        back!.replaceAll("&amp;", "&"),
      );
    const [bad, good] = ways(html, turn) as [string, string];
    const after = await press(turn, { good: "1", back: good });
    expect(after.to).toBe(`${on}&${did(`right.${isDone}.${turn.split("/").at(-1)}`)}`);
    expect(toast(after.html)).toBe("You said that it is right Undo");
    expect(answers(partOf(after.html, 'data-region="centre"'))).toEqual([shake]);
    const undo = hiddenIn(partOf(after.html, 'class="toast"'), turn);
    expect(answers(partOf((await press(turn, undo)).html, 'data-region="centre"'))).toEqual([turn, shake]);

    const returned = await press(turn, { body: "Black.", back: bad });
    expect(toast(returned.html)).toBe(`${isDone} is given back Undo`);
    expect(read(returned.html, "centre"), "nothing of it is there while it is made again").not.toContain("phone");
    expect(answers(partOf(returned.html, 'data-region="centre"')), "what else there is").toHaveLength(1);

    const inReview = (await see("/p/Dune/try")).html;
    const [print] = answers(inReview) as [string];
    const wrong = await press(print, { body: "Two sheets.", back: ways(inReview, print)[0]! });
    expect(toast(wrong.html)).toBe(`What is not right stands in ${now} now Undo`);
    expect(read(wrong.html, "centre")).toContain("There is nothing for you to try.");
    expect(wrong.html).not.toMatch(/class="chips"/);
  });

  it("is there for whoever sees the project, and a browser that only looks has nothing to press", async () => {
    await project("Slip", "SLI");
    await handed("Slip", "Mend the slip", [TURN]);
    await env.DB.prepare(
      "insert or replace into spaces (name, access, created_at) values ('Slip', 'members', '2027-01-01')",
    ).run();
    expect((await see("/p/Slip/try", guest)).status).toBe(404);
    expect((await see("/p/Nowhere/try")).status).toBe(404);
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    const { html } = await see("/p/Slip/try", looking);
    expect(read(html, "centre")).toContain("Turn the phone");
    expect(answers(html)).toEqual([]);
  });

  it("does not believe an address that tells of something else", async () => {
    await project("Spit", "SPI");
    for (const what of ["right.nothing", "right.SPI-1.a/b", "other.SPI-1.abc", "right"])
      expect((await see(`/p/Spit/try?${did(what)}`)).html).not.toContain('class="toast"');
  });
});
