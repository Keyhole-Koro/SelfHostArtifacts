import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { signedJson } from "./support/helpers.ts";
import { agent, begin, front, page } from "./support/project.ts";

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
      [{ fold: "left" }, "steps.0.fold: Invalid input: expected array"],
      [{ fold: ["header", "footer"] }, 'steps.0.fold.0: Invalid option: expected one of "left"|"right"'],
    ] as const)
      expect(await answerToStep(step), JSON.stringify(step)).toContain(`400 ${reason}`);
  });

  it("is told what a step is when it is none", async () => {
    for (const step of [{}, { move: "page" }, "take_out", null, { take_out: "page", fold: ["left"] }])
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
