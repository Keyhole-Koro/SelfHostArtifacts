import type { FrontStep, Shape } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { consentTo, ideaOf, type Past } from "../src/fronts/consent.ts";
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
const NOTHING: Past = { hosts: [], turnedDown: [] };

const put = (id: string, says: object, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;
const guide = put("guide", { show: "list", of: "pages", where: { label: "guide" } }, { in: "centre" });
const berths = { label: "Berths", text: "42" };
const site = { label: "Site", link: "https://harbor.example/today" };

/** What comes of a change to the front of the harbour. */
const consent = (steps: FrontStep[], past: Partial<Past> = {}, asked = false) =>
  consentTo({ before: HARBOR, after: takeSteps(HARBOR, steps), asked }, { ...NOTHING, ...past }, NOW);

describe("what the person asked for", () => {
  it("counts at once, whatever it changes", () => {
    const steps: FrontStep[] = [{ take_out: "next" }, put("work", { title: "Moving" }, { in: "right" }), guide];
    const past: Past = {
      hosts: [],
      waiting: 7,
      added: { at: NOW.toISOString(), marked: true },
      turnedDown: [{ n: 3, idea: ideaOf(HARBOR, takeSteps(HARBOR, [guide])) }],
    };
    expect(consent(steps, past, true)).toEqual({ counts: "now", marked: false });
  });

  it("waits for a yes when it leads somewhere new, and takes the place of what waited", () => {
    const steps = [put("launch", { items: [berths, site] })];
    const because = "it leads to harbor.example, where this front never led before";
    expect(consent(steps, {}, true)).toEqual({ counts: "after a yes", because });
    expect(consent(steps, { waiting: 7 }, true)).toEqual({ counts: "after a yes", because, instead: 7 });
    expect(consent(steps, { hosts: ["harbor.example"] }, true)).toEqual({ counts: "now", marked: false });
    expect(consent(steps, { hosts: ["example", "www.harbor.example"] }, true).counts).toBe("after a yes");
  });
});

describe("an agent's own idea", () => {
  const COUNTS = { counts: "now", marked: true };

  it("counts at once when it only adds one thing, and is marked as new", () => {
    expect(consent([guide]), "a block at the end of a region in use").toEqual(COUNTS);
    expect(consent([put("launch", { items: [berths, { label: "Boats", text: "7" }] })]), "one more fact").toEqual(
      COUNTS,
    );
    const footer = put("tide", { show: "facts", items: [{ label: "Tide", text: "low" }] }, { in: "footer" });
    expect(consent([footer]), "the first fact in the footer").toEqual(COUNTS);
  });

  it("waits for a yes when anything that they know moves, changes or goes", () => {
    const others: Record<string, FrontStep[]> = {
      "a block between others": [{ ...guide, after: "work" } as FrontStep],
      "two blocks": [guide, put("done", { show: "list", of: "issues" }, { in: "centre" })],
      "a pane that was empty": [{ ...guide, in: "left" } as FrontStep],
      "another title": [put("work", { title: "Moving" })],
      "a block less": [{ take_out: "next" }],
      "another order": [put("next", {}, { after: null })],
      "a pane folded": [{ fold: ["left"] }],
      "two facts": [put("launch", { items: [berths, { label: "Boats", text: "7" }, { label: "Tide", text: "low" }] })],
      "a fact in another place": [put("launch", { items: [{ label: "Boats", text: "7" }, berths] })],
      "another fact": [put("launch", { items: [{ label: "Berths", text: "43" }] })],
      "a link": [put("launch", { items: [berths, site] })],
    };
    for (const [what, steps] of Object.entries(others)) expect(consent(steps).counts, what).toBe("after a yes");
    const left = takeSteps(HARBOR, [
      guide,
      put("goals", { show: "pick", of: "pages", field: "label" }, { in: "left" }),
    ]);
    const narrows = takeSteps(left, [
      put("m", { show: "pick", of: "issues", field: "milestone", start: "latest" }, { in: "left" }),
    ]);
    expect(
      consentTo({ before: left, after: narrows, asked: false }, NOTHING, NOW).counts,
      "one that narrows the others",
    ).toBe("after a yes");
  });

  it("comes at most once in seven days, and not while the last one is still marked", () => {
    const added = (at: string, marked = false) => consent([guide], { added: { at, marked } }).counts;
    expect(added("2027-01-14T09:00:00Z")).toBe("after a yes");
    expect(added("2027-01-13T09:00:00Z")).toBe("now");
    expect(added("2027-01-01T09:00:00Z", true)).toBe("after a yes");
  });

  it("waits alone: a second one is refused", () => {
    const rename = [put("work", { title: "Moving" })];
    expect(consent(rename).counts).toBe("after a yes");
    expect(() => consent(rename, { waiting: 7 })).toThrow("Change 7 still waits for the user's answer");
    expect(consent([guide], { waiting: 7 }), "a small addition does not wait").toEqual(COUNTS);
  });

  it("does not come again after a no, under whatever name", () => {
    const turnedDown = [{ n: 5, idea: ideaOf(HARBOR, takeSteps(HARBOR, [guide])), answer: "I find them in the list" }];
    const same = put(
      "reading",
      { title: "To read", show: "list", where: { label: "guide" }, of: "pages" },
      { in: "centre", after: null },
    );
    expect(() => consent([same], { turnedDown })).toThrow(
      'turned this down already (change 5): "I find them in the list"',
    );
    expect(() => consent([same, { take_out: "next" }], { turnedDown }), "with something else").toThrow("change 5");
    const other = put("reading", { show: "list", where: { label: "plan" }, of: "pages" }, { in: "centre" });
    expect(consent([other], { turnedDown })).toEqual(COUNTS);

    const gone = [{ n: 6, idea: ideaOf(HARBOR, takeSteps(HARBOR, [{ take_out: "next" }])) }];
    expect(() => consent([{ take_out: "next" }], { turnedDown: gone })).toThrow("(change 6). Leave it");
  });
});
