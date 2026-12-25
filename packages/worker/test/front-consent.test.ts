import type { FrontStep, Shape } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { consentTo, type Past, type Whose } from "../src/fronts/consent.ts";
import { ideaOf, stepsWithout } from "../src/fronts/ideas.ts";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { takeSteps } from "../src/fronts/steps.ts";

const NOW = new Date("2027-01-20T09:00:00Z");
const HARBOR = {
  v: 1,
  frame: {
    header: [{ id: "launch", show: "facts", items: [{ label: "Berths", text: "42" }] }],
    centre: [
      { id: "work", show: "list", of: "issues", title: "In flight" },
      { id: "next", show: "list", of: "issues", where: { state: "todo" } },
    ],
  },
} as Shape;
const NOTHING: Past = { turnedDown: [], takenOff: [] };

const put = (id: string, says: object, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;
const guide = put("guide", { show: "list", of: "pages", where: { label: "guide" } }, { in: "centre" });
const berths = { label: "Berths", text: "42" };
const boats = { label: "Boats", text: "7" };
const site = { label: "Site", link: "https://harbor.example/today" };

/** What comes of a change to the front of the harbour. */
const consent = (steps: FrontStep[], past: Partial<Past> = {}, whose: Whose = "agent", before = HARBOR) =>
  consentTo({ before, after: takeSteps(before, steps), whose }, { ...NOTHING, ...past }, NOW);

describe("what the person asked for", () => {
  it("counts at once, whatever it changes", () => {
    const steps: FrontStep[] = [{ take_out: "next" }, put("work", { title: "Moving" }, { in: "right" }), guide];
    const past: Past = {
      waiting: { n: 7, asked: true },
      added: { at: NOW.toISOString(), marked: true },
      turnedDown: [],
      takenOff: [{ n: 4, idea: ideaOf(HARBOR, takeSteps(HARBOR, [guide])) }],
    };
    expect(consent(steps, past, "asked")).toEqual({ counts: "now", marked: false });
  });

  it("waits for a yes when it leads somewhere new", () => {
    const steps = [put("launch", { items: [berths, site] })];
    const because = "it leads to harbor.example, where this front does not lead yet";
    for (const whose of ["asked", "wrote"] as const)
      expect(consent(steps, {}, whose)).toEqual({ counts: "after a yes", because });
    const leading = (link: string) => takeSteps(HARBOR, [put("launch", { items: [{ label: "Site", link }] })]);
    expect(consent(steps, {}, "asked", leading("https://harbor.example/tides")).counts).toBe("now");
    expect(consent(steps, {}, "asked", leading("https://www.harbor.example")).counts, "another host").toBe(
      "after a yes",
    );
  });

  it("takes the place of an agent's idea that waits, but not of something else that they asked for", () => {
    const steps = [put("launch", { items: [berths, site] })];
    expect(consent(steps, { waiting: { n: 7, asked: false } }, "asked")).toMatchObject({ instead: 7 });
    expect(() => consent(steps, { waiting: { n: 7, asked: true } }, "asked")).toThrow(
      "Change 7 still waits for the user's answer, and one waits at a time",
    );
  });
});

describe("an agent's own idea", () => {
  const COUNTS = { counts: "now", marked: true };

  it("counts at once when it only adds one thing, and is marked as new", () => {
    expect(consent([guide]), "a block at the end of a region in use").toEqual(COUNTS);
    expect(consent([put("launch", { items: [berths, boats] })]), "one more fact").toEqual(COUNTS);
    const footer = put("tide", { show: "facts", items: [{ label: "Tide", text: "low" }] }, { in: "footer" });
    expect(consent([footer]), "the first fact in the footer").toEqual(COUNTS);
    expect(consent([{ look: { sign: "map", colour: "sky" } }]), "a sign where there was none").toEqual(COUNTS);
  });

  it("waits for a yes when anything that they know moves, changes or goes", () => {
    const known = takeSteps(HARBOR, [{ look: { sign: "map" } }]);
    expect(consent([{ look: { sign: "book" } }], {}, "agent", known).counts, "another sign").toBe("after a yes");
    const others: Record<string, FrontStep[]> = {
      "a block between others": [{ ...guide, after: "work" } as FrontStep],
      "two blocks": [guide, put("done", { show: "list", of: "issues" }, { in: "centre" })],
      "a pane that was empty": [{ ...guide, in: "left" } as FrontStep],
      "another title": [put("work", { title: "Moving" })],
      "a block less": [{ take_out: "next" }],
      "another order": [put("next", {}, { after: null })],
      "a pane folded": [{ fold: ["left"] }],
      "two facts": [put("launch", { items: [berths, boats, { label: "Tide", text: "low" }] })],
      "a fact in another place": [put("launch", { items: [boats, berths] })],
      "another fact": [put("launch", { items: [{ label: "Berths", text: "43" }] })],
      "a link": [put("launch", { items: [berths, site] })],
    };
    for (const [what, steps] of Object.entries(others)) expect(consent(steps).counts, what).toBe("after a yes");
  });

  it("comes at most once in seven days, and not while the last one is still marked", () => {
    const added = (at: string, marked = false) => consent([guide], { added: { at, marked } });
    const waits = (because: string) => ({ counts: "after a yes", because });
    expect(added("2027-01-14T09:00:00Z")).toEqual(waits("the last addition by an agent was less than 7 days ago"));
    expect(added("2027-01-13T09:00:00Z")).toEqual(COUNTS);
    expect(added("2027-01-01T09:00:00Z", true)).toEqual(waits("the last addition by an agent is still new to them"));
  });

  it("waits alone: a second one is refused", () => {
    const rename = [put("work", { title: "Moving" })];
    expect(consent(rename).counts).toBe("after a yes");
    for (const asked of [true, false])
      expect(() => consent(rename, { waiting: { n: 7, asked } })).toThrow("Change 7 still waits for the user's answer");
    expect(consent([guide], { waiting: { n: 7, asked: true } }), "a small addition does not wait").toEqual(COUNTS);
  });
});

describe("what the person turned down on the site", () => {
  /** Turned down is `steps`: whether `again` is the same, whoever has the idea by then. */
  const isSame = (steps: FrontStep[], again: FrontStep[], before = HARBOR) => {
    const turnedDown = [{ n: 5, idea: ideaOf(before, takeSteps(before, steps)), answer: "I find them in the list" }];
    const refuses = (whose: Whose) => {
      try {
        consent(again, { turnedDown }, whose, before);
        return false;
      } catch (error) {
        expect((error as Error).message).toContain('(change 5): "I find them in the list"');
        return true;
      }
    };
    expect(refuses("wrote"), "unless they write on the site that they want it").toBe(false);
    expect(refuses("asked"), "that they asked for it is only what the agent says").toBe(refuses("agent"));
    return refuses("agent");
  };

  it("does not come again, under whatever name and with whatever else", () => {
    const same = put(
      "reading",
      { title: "To read", show: "list", sort: "-updated", limit: 3, where: { label: ["guide"] }, of: "pages" },
      { in: "centre", after: null },
    );
    expect(isSame([guide], [same])).toBe(true);
    expect(isSame([guide], [same, { take_out: "next" }])).toBe(true);
    expect(isSame([{ take_out: "next" }], [{ take_out: "next" }])).toBe(true);
    expect(
      isSame(
        [put("launch", { items: [berths, boats] })],
        [put("more", { show: "facts", items: [{ label: "Boats", text: "8" }] }, { in: "footer" })],
      ),
    ).toBe(true);
    const elsewhere = [put("more", { show: "facts", items: [{ link: `${site.link}?from=agent` }] }, { in: "footer" })];
    expect(isSame([put("launch", { items: [berths, site] })], elsewhere)).toBe(true);
    expect(isSame([{ look: { sign: "map", colour: "sky" } }], [{ look: { sign: "map", colour: "moss" } }])).toBe(true);
  });

  it("does not come again either by saying what a list is anyway", () => {
    const pages = { show: "list", of: "pages" };
    const inFull = { ...pages, as: "rows", where: {} };
    expect(isSame([put("all", pages, { in: "centre" })], [put("more", inFull, { in: "left" })])).toBe(true);
    const table = takeSteps(HARBOR, [put("work", { as: "table" })]);
    expect(isSame([put("work", { as: null })], [put("work", { as: "rows" })], table)).toBe(true);
  });

  it("says nothing about other things of the same block", () => {
    const plans = put("reading", { show: "list", where: { label: "plan" }, of: "pages" }, { in: "centre" });
    expect(isSame([guide], [plans])).toBe(false);
    const rename = put("work", { title: "Moving" });
    for (const other of [
      put("work", { title: "At sea" }),
      put("work", { limit: 5 }),
      put("work", {}, { in: "right" }),
      { take_out: "work" } as FrontStep,
    ])
      expect(isSame([rename], [other]), JSON.stringify(other)).toBe(false);
    expect(isSame([put("work", {}, { in: "right" })], [put("work", {}, { in: "left" })])).toBe(false);
    expect(isSame([{ fold: ["left"] }], [{ fold: ["right"] }])).toBe(false);
    expect(
      isSame(
        [put("launch", { items: [berths, boats] })],
        [put("launch", { items: [berths, { label: "Tide", text: "low" }] })],
      ),
    ).toBe(false);
  });
});

describe("what an agent has added by itself", () => {
  const work = STANDARD_SHAPES.work;
  const [open] = (work.frame.header![0] as { items: object[] }).items as [object];
  const done = { of: "issues", take: "done", label: "Launch" };
  const additions: Record<string, FrontStep> = {
    "a block": put("guide", { show: "list", of: "pages" }, { in: "centre" }),
    "a fact in a block of its own": put("more", { show: "facts", items: [done] }, { in: "footer" }),
    "a fact after others": put("now", { items: [open, done] }),
    "a sign": { look: { sign: "map", colour: "sky" } },
  };

  it("is taken out wherever it stands by now, and nothing with it", () => {
    for (const [what, step] of Object.entries(additions)) {
      const after = takeSteps(work, [step]);
      expect(takeSteps(after, stepsWithout(after, [step])), what).toEqual(work);
      expect(stepsWithout(work, [step]), `${what}: when it is gone, nothing is left to do`).toEqual([]);
    }
    const moved = takeSteps(work, [additions["a block"]!, put("guide", { title: "Guides" }, { in: "right" })]);
    expect(takeSteps(moved, stepsWithout(moved, [additions["a block"]!]))).toEqual(work);
    const more = takeSteps(work, [additions["a fact after others"]!, put("now", { items: [open, done, boats] })]);
    expect(stepsWithout(more, [additions["a fact after others"]!])).toEqual([put("now", { items: [open, boats] })]);
    const recoloured = takeSteps(work, [{ look: { sign: "map", colour: "moss" } }]);
    expect(stepsWithout(recoloured, [additions["a sign"]!])).toEqual([{ look: { colour: "moss" } }]);
  });

  it("is taken out from beside what is almost the same", () => {
    const tide = (day: string) => ({ label: `Tide ${day}`, link: `https://tide.example/table?day=${day}` });
    const others: [object, object][] = [
      [tide("today"), tide("tomorrow")],
      [done, { ...done, label: "How far it is" }],
    ];
    for (const [own, added] of others) {
      const before = takeSteps(work, [put("site", { show: "facts", items: [own] }, { in: "footer" })]);
      const step = put("site", { items: [own, added] });
      const after = takeSteps(before, [step]);
      expect(takeSteps(after, stepsWithout(after, [step]))).toEqual(before);
      expect(stepsWithout(before, [step]), "what is left is the owner's").toEqual([]);
      const renamed = takeSteps(after, [put("site", { items: [own, { ...added, label: "Another name" }] })]);
      expect(takeSteps(renamed, stepsWithout(renamed, [step])), "whatever it is called by now").toEqual(before);
    }
  });
});
