import type { FrontBlock, FrontStep, Region, Shape } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { differences, idsIn, placeOf } from "../src/fronts/shape.ts";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { mergeSteps, partName, stepsBack, takeSteps } from "../src/fronts/steps.ts";

const list = (id: string, more: object = {}) => ({ id, show: "list", of: "issues", ...more }) as FrontBlock;
const HARBOR: Shape = {
  v: 1,
  frame: {
    left: [{ id: "goals", show: "pick", of: "issues", field: "milestone" }],
    centre: [list("work", { title: "In flight", limit: 10 }), list("next"), list("done")],
  },
};
const put = (id: string, says: object, more: object = {}): FrontStep =>
  ({ put: { id, ...says }, ...more }) as FrontStep;

describe("the steps that change a front", () => {
  it("changes only the words that are given, and takes away those that are null", () => {
    const after = takeSteps(HARBOR, [put("work", { limit: 20, title: null, sort: "-updated" })]);
    expect(placeOf(after, "work")).toEqual({ region: "centre", block: list("work", { limit: 20, sort: "-updated" }) });
    expect(idsIn(after, "centre"), "it stays in its place").toEqual(["work", "next", "done"]);
    expect(HARBOR.frame.centre![0], "the shape that it began with is as it was").toMatchObject({ limit: 10 });
  });

  it("puts a new block last, first, or after another one", () => {
    const with_ = (after?: string | null) =>
      idsIn(
        takeSteps(HARBOR, [put("ask", { show: "ask" }, { in: "centre", ...(after === undefined ? {} : { after }) })]),
        "centre",
      );
    expect(with_()).toEqual(["work", "next", "done", "ask"]);
    expect(with_(null)).toEqual(["ask", "work", "next", "done"]);
    expect(with_("work")).toEqual(["work", "ask", "next", "done"]);
  });

  it("moves a block within its region and into another one", () => {
    expect(idsIn(takeSteps(HARBOR, [put("work", {}, { after: "next" })]), "centre")).toEqual(["next", "work", "done"]);
    const moved = takeSteps(HARBOR, [put("goals", {}, { in: "right" })]);
    expect(moved.frame.left, "a region without blocks is left out").toBeUndefined();
    expect(moved.frame.right).toEqual(HARBOR.frame.left);
  });

  it("gives the project a sign, and takes it away again", () => {
    const known = takeSteps(HARBOR, [{ look: { sign: "map", colour: "sky" } }]);
    expect(known.look).toEqual({ sign: "map", colour: "sky" });
    expect(takeSteps(known, [{ look: {} }])).toEqual(HARBOR);
  });

  it("takes a block out, and folds panes", () => {
    expect(idsIn(takeSteps(HARBOR, [{ take_out: "next" }]), "centre")).toEqual(["work", "done"]);
    const folded = takeSteps(HARBOR, [{ fold: ["left"] }]);
    expect(folded.folded).toEqual(["left"]);
    expect(takeSteps(folded, [{ fold: [] }])).toEqual(HARBOR);
  });

  it("refuses all steps when one cannot be taken, and says what to do instead", () => {
    const say =
      (...steps: FrontStep[]) =>
      () =>
        takeSteps(HARBOR, [{ take_out: "next" }, ...steps]);
    expect(say({ take_out: "nxt" })).toThrow('there is no block "nxt"');
    expect(say(put("runs", { show: "list" }))).toThrow(
      "say in which region it stands: header, left, centre, right, footer",
    );
    expect(say(put("work", { show: "facts" }))).toThrow("is a list and stays one");
    expect(say(put("done", {}, { after: "next" }))).toThrow('there is no block "next" in centre');
    expect(say(put("done", {}, { after: "done" })), "a block after itself").toThrow(
      'there is no block "done" in centre',
    );
  });
});

describe("two changes of one front", () => {
  const rename = put("work", { title: "Moving" });
  const read = HARBOR;

  it("go together when they touch different parts", () => {
    const now = takeSteps(read, [rename, put("ask", { show: "ask" }, { in: "centre", after: null })]);
    const both = mergeSteps(read, now, [put("next", { limit: 3 }), { take_out: "done" }]);
    expect(idsIn(both, "centre")).toEqual(["ask", "work", "next"]);
    expect(placeOf(both, "work")?.block).toMatchObject({ title: "Moving" });
    expect(placeOf(both, "next")?.block).toMatchObject({ limit: 3 });
  });

  it("do not when they meet: the second one is told where", () => {
    const now = takeSteps(read, [rename]);
    for (const mine of [put("work", { limit: 5 }), put("work", {}, { in: "right" }), { take_out: "work" }])
      expect(() => mergeSteps(read, now, [mine]), JSON.stringify(mine)).toThrow(
        'somebody else changed the block "work"',
      );
    const ordered = takeSteps(read, [put("done", {}, { after: null })]);
    expect(() => mergeSteps(read, ordered, [put("next", {}, { after: null })])).toThrow("changed the order in centre");
  });
});

describe("taking a change back", () => {
  /** What stands there after `mine` was taken back out of a front that others changed by `since`. */
  const back = (mine: FrontStep[], since: FrontStep[] = []) => {
    const after = takeSteps(HARBOR, mine);
    const now = takeSteps(after, since);
    const { steps, stays } = stepsBack(HARBOR, after, now);
    return { shape: takeSteps(now, steps), stays };
  };

  it("brings back what was there before", () => {
    const changes: Record<string, FrontStep[]> = {
      words: [put("work", { title: "Moving", limit: null, sort: "-updated" })],
      "a new block": [put("ask", { show: "ask" }, { in: "centre", after: null })],
      "one that went": [{ take_out: "next" }],
      "one that moved away": [put("next", { limit: 3 }, { in: "right" })],
      "the order": [put("done", {}, { after: null }), put("work", {}, { after: "next" })],
      "a pane that is folded": [{ fold: ["left", "right"] }],
      "a sign": [{ look: { sign: "map" } }],
      "all at once": [
        { take_out: "work" },
        put("done", { limit: 1 }, { after: null }),
        { take_out: "goals" },
        { fold: ["left"] },
      ],
    };
    for (const [what, steps] of Object.entries(changes))
      expect(back(steps), what).toEqual({ shape: HARBOR, stays: [] });
  });

  it("leaves what somebody changed since, and names it", () => {
    const { shape, stays } = back(
      [put("work", { title: "Moving" }), put("next", { limit: 3 }), { take_out: "done" }],
      [put("work", { limit: 50 }), put("ask", { show: "ask" }, { in: "centre", after: null })],
    );
    expect(stays.map(partName)).toEqual(['the block "work"']);
    expect(idsIn(shape, "centre")).toEqual(["ask", "work", "next", "done"]);
    expect(placeOf(shape, "work")?.block).toMatchObject({ title: "Moving", limit: 50 });
    expect(placeOf(shape, "next")?.block).toEqual(list("next"));
  });

  it("does not bring back a block that somebody else took out since", () => {
    const { shape } = back([put("done", {}, { after: null })], [{ take_out: "next" }]);
    expect(idsIn(shape, "centre")).toEqual(["work", "done"]);
  });

  it("does so for any change", () => {
    const random = numbers(20261225);
    for (let round = 0; round < 500; round++) {
      let before = STANDARD_SHAPES.work;
      for (let i = 0; i < 4; i++) before = takeSteps(before, [anyStep(before, random)]);
      let after = before;
      const steps: FrontStep[] = [];
      for (let i = 0; i < 1 + (round % 4); i++) {
        steps.push(anyStep(after, random));
        after = takeSteps(after, steps.slice(-1));
      }
      const { steps: undo, stays } = stepsBack(before, after, after);
      expect(stays).toEqual([]);
      expect(differences(takeSteps(after, undo), before), JSON.stringify({ before, steps, undo })).toEqual([]);
    }
  });
});

/** The same row of numbers from 0 to 1 every time. */
function numbers(seed: number): () => number {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

function anyStep(shape: Shape, random: () => number): FrontStep {
  const one = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)]!;
  const regions: Region[] = ["left", "centre", "right"];
  const all = regions.flatMap((region) => idsIn(shape, region).map((id) => ({ region, id })));
  const fresh = `b${Math.floor(random() * 1e6)}`;
  const kind = all.length ? one(["new", "words", "move", "order", "out", "fold", "look"]) : "new";
  if (kind === "new") return put(fresh, list(fresh, { limit: 7 }), { in: one(regions) });
  if (kind === "fold") return { fold: one([[], ["left"], ["left", "right"]]) };
  if (kind === "look") return { look: one([{}, { sign: "map" }, { sign: "book", colour: "sky" }]) };
  const { region, id } = one(all);
  if (kind === "words") return put(id, { title: one([null, "One", "Two"]) });
  if (kind === "out") return { take_out: id };
  const to = kind === "move" ? one(regions) : region;
  return put(id, {}, { in: to, after: one([null, ...idsIn(shape, to).filter((other) => other !== id)]) });
}
