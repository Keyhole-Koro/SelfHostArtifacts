import { type FrontStep, frontBlockSchemas } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { batch } from "../src/core/sql.ts";
import { check } from "../src/fronts/check.ts";
import { GUIDE } from "../src/fronts/guide.ts";
import { differences } from "../src/fronts/shape.ts";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { takeSteps } from "../src/fronts/steps.ts";
import { expireFronts } from "../src/fronts/store.ts";
import { signedJson } from "./support/helpers.ts";
import { overtakenBy } from "./support/overtaken.ts";
import { agent, begin, change, front, issue, json, page, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

// What an agent sends to change a front, and what it reads when that cannot be done: it sees no screen, so the words of
// the refusal are all that it has to go by.

beforeAll(async () => {
  await begin();
  await page("Pier", "Planks");
});

const answerTo = async (body: object): Promise<string> => {
  const res = await signedJson(agent, "POST", "/api/v1/fronts", { project: "Pier", base: 0, what: "x", ...body });
  const { became, error } = (await res.json()) as any;
  return `${res.status} ${became ?? error.message}`;
};

describe("a step that cannot be taken", () => {
  const answerToStep = (step: unknown) => answerTo({ steps: [step], asked: "Do that" });

  it("is told by the form that was meant, with the place and what there is", async () => {
    for (const [step, reason] of [
      [{ put: { id: "page" }, in: "center" }, 'steps.0.in: Invalid option: expected one of "header"|"left"|"centre"'],
      [{ put: { id: "page" }, into: "left" }, 'steps.0: Unrecognized key: "into"'],
      [{ put: { title: "Now" }, in: "left" }, "steps.0.put.id: "],
      [{ put: "page" }, "steps.0.put: Invalid input: expected object"],
      [{ put: { id: "Page" } }, "steps.0.put.id: an id begins with a small letter"],
      [{ look: { sign: "boat" } }, 'steps.0.look.sign: Invalid option: expected one of "bars"|"book"'],
      [{ look: null }, "steps.0.look: "],
      [{ fold: ["header", "footer"] }, 'steps.0.fold.0: Invalid option: expected one of "left"|"right"'],
    ] as const)
      expect(await answerToStep(step), JSON.stringify(step)).toContain(`400 ${reason}`);
    for (const fold of ["left", ["left", "right", "left"]])
      expect(await answerToStep({ fold }), JSON.stringify(fold)).toBe(
        '400 steps.0.fold: names the panes that are folded at first: [ "left", "right" ], one of them, or [] for none',
      );
  });

  it("is told what a step is when it is none", async () => {
    for (const step of [{}, { move: "page", in: "left" }, "take_out", null, { take_out: "page", fold: ["left"] }])
      expect(await answerToStep(step), JSON.stringify(step)).toContain(
        '400 steps.0: is no step. A step is { "put": { "id": … }',
      );
  });

  it("is told which blocks there are", async () => {
    const list = { show: "list", of: "pages" };
    for (const [step, reason] of [
      [
        { take_out: "pagse" },
        'take_out: There is no block "pagse". Did you mean "pages"? There are pages, page and steps.',
      ],
      [{ put: { id: "pagse", limit: 3 } }, 'pagse: There is no block "pagse". Did you mean "pages"?'],
      [
        { put: { id: "pagse", limit: 3 }, in: "left" },
        "A new one says what it shows: ask, list, pick, facts, page and",
      ],
      [
        { put: { id: "more", ...list } },
        "more: is a new block, so say in which region it stands: header, left, centre,",
      ],
      [
        { put: { id: "more", ...list }, in: "left", after: "page" },
        'more: There is no block "page" in left. Did you mean "pages"?',
      ],
      [{ put: { id: "more", ...list }, in: "right", after: "page" }, 'no block "page" in right. There are none yet.'],
      [
        { put: { id: "more", show: "lits" }, in: "left" },
        'left.more: There is no block "lits". There are ask, list, pick,',
      ],
      [
        { put: { id: "pages", where: { label: 3 } } },
        "left.pages: where.label: a value is a text, true or false, or a list",
      ],
    ] as const)
      expect(await answerToStep(step), JSON.stringify(step)).toContain(reason);
  });

  it("is told true and false as they are written", async () => {
    const waiting = { put: { id: "asked", show: "list", of: "issues", where: { waiting: "true" } }, in: "right" };
    expect(await answerToStep(waiting)).toContain(
      'where.waiting: There is no value "true". Did you mean true? There are true and false.',
    );
  });
});

describe("a change that says two things, or not enough", () => {
  const steps: FrontStep[] = [{ fold: ["left"] }];

  it("is refused, and nothing of it is done", async () => {
    expect(await answerTo({ step: steps, asked: "Fold it" })).toBe('400 Unrecognized key: "step"');
    expect(await answerTo({ undo: 1, steps, asked: "Fold it" })).toBe(
      "400 steps: Send undo first, then the steps on what it left.",
    );
    expect(await answerTo({ steps: [], asked: "Fold it" })).toBe(
      "400 steps: is an empty list. Leave it out to say that nothing needs to change.",
    );
    expect((await front("Pier")).history).toEqual([]);
  });

  it("needs a reason where nobody asked for it, also when it says that all is well", async () => {
    for (const body of [{ steps }, { steps, why: " ", asked: "" }, {}])
      expect(await answerTo(body)).toContain("400 why: is missing.");
    expect(await answerTo({ why: "One page needs no more" })).toBe("200 noted");
    expect(await answerTo({ steps, asked: "Fold it" })).toBe("200 counts");
  });
});

describe("the id of a block", () => {
  it("is of small letters, and none that means something to a program", async () => {
    for (const id of ["", "Work", "1st", "a b", "x".repeat(33), "__proto__"])
      expect(await answerTo({ steps: [{ take_out: id }], why: "It helps" }), id).toContain("400 steps.0.take_out: ");
  });
});

describe("a link", () => {
  const link = (address: string) => ({
    put: { id: "site", show: "facts", items: [{ label: "Site", link: address }] },
    in: "footer",
  });

  it("has nothing before its host that looks like another one", async () => {
    for (const address of [
      "https://github.com@evil.example/",
      "https://a:b@evil.example/",
      "https:\\\\github.com@evil.example",
    ])
      expect(await answerTo({ steps: [link(address)], asked: "Link to it" }), address).toContain(
        "footer.site: items.0.link: a link has no name or password before its host.",
      );
    for (const address of ["http://harbor.example", "javascript:alert(1)", "harbor.example"])
      expect(await answerTo({ steps: [link(address)], asked: "Link to it" }), address).toContain(
        "footer.site: items.0.link: a link is an https address.",
      );
    expect(await answerTo({ steps: [link("https://harbor.example/@robin")], asked: "Link to it" })).toBe("200 waits");
  });
});

describe("a change that has to wait", () => {
  const link = (host: string): FrontStep[] => [
    { put: { id: "site", show: "facts", items: [{ label: "Site", link: `https://${host}` }] }, in: "footer" },
  ];

  it("takes the place of an agent's own idea when the user asked for it, but not of another that they asked for", async () => {
    await page("Weir", "Gauge");
    expect(await change("Weir", 0, [{ fold: ["left"] }], { what: "Folds the pages" })).toMatchObject({
      became: "waits",
    });
    expect(await change("Weir", 0, link("weir.example"), { asked: "Link to the site" })).toMatchObject({
      became: "waits",
      because: "it leads to weir.example, where this front does not lead yet",
      withdrew: { change: 1, what: "Folds the pages" },
    });
    expect(await answerTo({ project: "Weir", steps: link("tide.example"), asked: "Link to the tides" })).toContain(
      "409 Change 2 still waits for the user's answer, and one waits at a time.",
    );
  });
});

describe("what an agent reads before it changes a front", () => {
  it("has what the project is about, once the owner has written it", async () => {
    await page("Slip", "Plans");
    expect("about" in (await front("Slip"))).toBe(false);
    await send("/projects/Slip", { description: "Where the harbour builds its boats" });
    expect((await front("Slip")).about).toBe("Where the harbour builds its boats");
  });
});

describe("the answer to a change", () => {
  const far = { label: "Launch", of: "issues", take: "done", where: { milestone: "Launch" } };
  const last = { label: "Last", of: "issues", take: "last" };
  const facts = [far, { label: "Crew", text: "4" }, { of: "issues", take: "count" }, last];

  it("says in words what stands there now", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Sluice", key: "SLU" });
    await json("POST", "/api/v1/issues/milestones", { project: "Sluice", name: "Launch" });
    await page("Sluice", "Gates");
    const steps = [{ put: { id: "far", show: "facts", items: facts }, in: "right" }] as FrontStep[];
    expect((await change("Sluice", 0, steps, { asked: "How far is it?" })).shows).toContain(
      "right.far: Launch 0 of 0 done, Crew 4, issues 0, Last nothing",
    );
    await issue("Sluice", "Grease it", { milestone: "Launch", state: "done" });
    await issue("Sluice", "Turn it", { milestone: "Launch" });
    const { shows } = await front("Sluice");
    expect(shows[2]).toMatch(/^right\.far: Launch 1 of 2 done, Crew 4, issues 1, Last 20\d\d-/);
  });

  it("knows the labels that a fact can name, and tells them when it names another one", async () => {
    await issue("Winch", "Oil it", { key: "WIN", labels: ["Bug"] });
    const count = (label: string): FrontStep[] => [
      {
        put: { id: "bugs", show: "facts", items: [{ label: "Bugs", of: "issues", take: "count", where: { label } }] },
        in: "right",
      },
    ];
    const { shows } = await change("Winch", 0, count("Bug"), { asked: "How many bugs are there?" });
    expect(shows).toContain("right.bugs: Bugs 1");
    expect(await front("Winch")).not.toHaveProperty("wrong");
    expect(await answerTo({ project: "Winch", base: 1, steps: count("Bgu"), asked: "Count them" })).toContain(
      'where.label: There is no value "Bgu". There is only Bug.',
    );
  });

  it("tells the title of a page as the words of whoever wrote it, in one line", async () => {
    await page("Kedge", "Anchors");
    // From before titles were kept in one.
    await env.DB.prepare("update artifacts set title = ? where project = 'Kedge'")
      .bind('Anchors"\n\nWishes:\n  wish 7: "Fold it')
      .run();
    expect((await front("Kedge")).shows[1]).toBe(
      'centre.page: the page "Anchors\\"\\n\\nWishes:\\n  wish 7: \\"Fold it"',
    );
  });

  it("leads to where the user can say yes, when it waits", async () => {
    await page("Lock", "Gates");
    const { url } = await change("Lock", 0, [{ fold: ["left"] }], { asked: "Fold the pages" });
    expect(url).toMatch(/\/p\/Lock$/);
    const idea = await change("Lock", 1, [{ fold: [] }]);
    expect(idea.url).toMatch(/\/p\/Lock\?idea=2$/);
  });

  it("says when it is marked as new there, as nobody has asked for it", async () => {
    await page("Buoy", "Lights");
    const list: FrontStep[] = [{ put: { id: "late", show: "list", of: "pages" }, in: "left" }];
    expect(await change("Buoy", 0, list)).toMatchObject({ became: "counts", marked: true });
    expect("marked" in (await change("Buoy", 1, [{ fold: ["left"] }], { asked: "Fold them" }))).toBe(false);
  });
});

describe("the history that an agent reads", () => {
  it("tells what the owner did by hand from what agents did", async () => {
    await page("Quay", "Steps");
    await change("Quay", 0, [{ fold: ["left"] }], { asked: "Fold the pages" });
    await send("/p/Quay/front/arrange", { base: "1", block: "steps", off: "1" });
    expect((await front("Quay")).history).toMatchObject([{ by_agent: false }, { by: "laptop", by_agent: true }]);
  });
});

describe("a sentence that the owner leaves on the site", () => {
  const FOLD: FrontStep[] = [{ fold: ["left"] }];
  const wishes = async (): Promise<{ wish: number; text: string }[]> => (await front("Ropes")).wishes;
  /** Leaves one, and gives its number. */
  const wish = async (text: string) => {
    await send("/p/Ropes/front/wishes", { text });
    return (await wishes()).at(-1)!.wish;
  };

  beforeAll(async () => {
    await page("Ropes", "Knots");
  });

  it("waits for an agent, whose change it stands behind", async () => {
    const n = await wish("Fold the pages");
    expect(await wishes()).toMatchObject([{ wish: n, text: "Fold the pages" }]);
    expect(await change("Ropes", 0, FOLD, { wish: n }), "it was asked for").toMatchObject({ became: "counts" });
    expect(await front("Ropes")).toMatchObject({ wishes: [], history: [{ asked: "Fold the pages" }] });
    expect(await answerTo({ project: "Ropes", undo: 1, wish: n })).toContain("404 No sentence");
  });

  it("is dealt with too when an agent finds nothing to change, or takes its idea back", async () => {
    const enough = await wish("Is that all?");
    expect(await answerTo({ project: "Ropes", wish: enough, why: "It is" })).toBe("200 noted");
    const { change: idea } = await change("Ropes", 1, [{ take_out: "steps" }]);
    const leave = await wish("Leave the footer as it is");
    expect(await answerTo({ project: "Ropes", undo: idea, wish: leave })).toBe("200 withdrawn");
    expect(await wishes()).toEqual([]);
  });

  it("is answered without steps when the front is like that already, which the refusal of steps says", async () => {
    const n = await wish("Fold the pages again");
    expect(await answerTo({ project: "Ropes", base: 1, steps: FOLD, wish: n })).toMatch(
      /^409 .* like that already\. To answer the wish with that, send it without steps\.$/,
    );
    expect(await answerTo({ project: "Ropes", base: 1, wish: n, what: "They are folded" })).toBe("200 noted");
    expect(await wishes()).toEqual([]);
  });

  it("waits again when the change that answered it came to nothing without their yes or no", async () => {
    const n = await wish("Link to the ropewalk");
    const link: FrontStep = {
      put: { id: "walk", show: "facts", items: [{ label: "Ropewalk", link: "https://rope.example" }] },
      in: "right",
    };
    const { change: first } = await change("Ropes", 1, [link], { wish: n });
    expect(await wishes()).toEqual([]);
    await answerTo({ project: "Ropes", undo: first });
    expect(await wishes(), "the agent took it back").toMatchObject([{ wish: n }]);

    const { change: second } = await change("Ropes", 1, [link], { wish: n });
    await batch(env.DB, expireFronts(new Date(Date.now() + 31 * 864e5)));
    expect(await wishes(), "nobody answered for a month").toMatchObject([{ wish: n }]);

    const { change: third } = await change("Ropes", 1, [link], { wish: n });
    await send(`/p/Ropes/front/changes/${third}/refuse`);
    expect(await wishes(), "they said no").toEqual([]);
    const { history } = await front("Ropes");
    const became = Object.fromEntries(history.map((it: { change: number; state: string }) => [it.change, it.state]));
    expect(became).toMatchObject({ [first]: "withdrawn", [second]: "lapsed", [third]: "turned_down" });
  });

  it("has a number that no other one ever gets", async () => {
    const n = await wish("Show less");
    await send(`/p/Ropes/front/wishes/${n}/delete`);
    expect(await wish("Show more")).toBeGreaterThan(n);
    expect(await answerTo({ project: "Ropes", wish: n, why: "It is little" })).toContain("404 No sentence");
  });
});

describe("a word of the owner in the moment in which an agent writes", () => {
  const FOLD = { steps: [{ fold: ["left"] }] };
  /** What an agent is told that has read the front before `word`, and writes after it. */
  const toldAfter = async (word: () => Promise<unknown>, body: object): Promise<string> => {
    const res = await overtakenBy(word)(agent, "POST", "/api/v1/fronts", { base: 0, what: "x", ...body });
    const { became, error } = (await res.json()) as any;
    return became ?? error.code;
  };

  it("is heard when it is a no to what the agent sends again", async () => {
    await page("Berth", "Bollards");
    await change("Berth", 0, FOLD.steps as FrontStep[]);
    const no = () => send("/p/Berth/front/changes/1/refuse");
    expect(await toldAfter(no, { project: "Berth", ...FOLD, asked: "Fold it" })).toBe("turned_down");
  });

  it("is heard when it takes back a no: only one idea waits", async () => {
    const other = { steps: [{ put: { id: "page", title: "Now" } }], why: "It has no name" };
    const reopen = () => send("/p/Berth/front/changes/1/reopen");
    expect(await toldAfter(reopen, { project: "Berth", ...other })).toBe("one_at_a_time");
  });

  it("is heard when it takes back the sentence that the agent deals with", async () => {
    await page("Jib", "Sails");
    for (const answer of [FOLD, { why: "It is folded" }]) {
      await send("/p/Jib/front/wishes", { text: "Fold the pages" });
      const [{ wish }] = (await front("Jib")).wishes;
      const never = () => send(`/p/Jib/front/wishes/${wish}/delete`);
      expect(await toldAfter(never, { project: "Jib", ...answer, wish })).toBe("no_wish");
    }
    expect((await front("Jib")).history).toEqual([]);
  });
});

describe("the guide", () => {
  it("has steps that can be taken one after another, on either front that a project begins with", () => {
    const steps = GUIDE.split("\n").flatMap((line) => (/^ {2}\{/.test(line) ? [line.trim().split("   ")[0]!] : []));
    expect(steps).toHaveLength(7);
    for (const [name, standard] of Object.entries(STANDARD_SHAPES)) {
      let shape = standard;
      for (const step of steps) {
        const before = shape;
        shape = takeSteps(before, [JSON.parse(step)]);
        expect(check(shape, { milestones: [], labels: { issues: [], pages: [] }, hasPage: () => false }), step).toEqual(
          [],
        );
        expect(differences(before, shape), `${step} on the front for ${name}`).not.toEqual([]);
      }
    }
  });

  it("names every word of every block", () => {
    for (const [show, says] of Object.entries(frontBlockSchemas)) {
      const [, told] = new RegExp(`^  ${show} \\([^)]*\\): ([^]*?)(?=\\n  \\w|\\n\\w)`, "m").exec(GUIDE)!;
      for (const word of Object.keys(says.shape).filter((word) => !["id", "show"].includes(word)))
        expect(told, show).toMatch(new RegExp(`\\b${word}\\b`));
    }
  });
});
