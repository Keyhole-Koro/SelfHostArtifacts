import type { FrontBlock, FrontStep, Region, Shape } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { type Move, roomFor, stepsOf } from "../src/fronts/arranging.ts";
import { linesOf } from "../src/fronts/history.ts";
import { differences, idsIn, movedIn, placeOf } from "../src/fronts/shape.ts";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";
import { mergeSteps, partName, stepsBack, takeSteps } from "../src/fronts/steps.ts";
import type { ChangeRow } from "../src/fronts/store.ts";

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
    const { shape, meet } = mergeSteps(read, now, [put("next", { limit: 3 }), { take_out: "done" }]);
    expect(meet).toEqual([]);
    expect(idsIn(shape, "centre")).toEqual(["ask", "work", "next"]);
    expect(placeOf(shape, "work")?.block).toMatchObject({ title: "Moving" });
    expect(placeOf(shape, "next")?.block).toMatchObject({ limit: 3 });
  });

  it("do not when they meet: the second one learns where", () => {
    const now = takeSteps(read, [rename]);
    for (const mine of [put("work", { limit: 5 }), put("work", {}, { in: "right" }), { take_out: "work" }])
      expect(mergeSteps(read, now, [mine]).meet.map(partName), JSON.stringify(mine)).toEqual(['the block "work"']);
    const ordered = takeSteps(read, [put("done", {}, { after: null })]);
    expect(mergeSteps(read, ordered, [put("next", {}, { after: null })]).meet.map(partName)).toEqual([
      "the order in centre",
    ]);
    expect(mergeSteps(read, now, [rename]).meet, "both want the same").toEqual([]);
  });

  it("are only what they change: what one of them says again undoes nothing of the other one", () => {
    const again = put("work", { title: "In flight", limit: 10, sort: "-updated" }, { in: "centre", after: null });
    expect(mergeSteps(read, read, [again]).steps).toEqual([put("work", { sort: "-updated" })]);
    const now = takeSteps(read, [put("work", {}, { after: "done" })]);
    expect(idsIn(mergeSteps(read, now, [again]).shape, "centre")).toEqual(["next", "done", "work"]);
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

  it("brings back a block whose id another kind of block has by now", () => {
    const facts = put("next", { show: "facts", items: [{ label: "Berths", text: "42" }] }, { in: "footer" });
    expect(back([{ take_out: "next" }, facts]).shape).toEqual(HARBOR);
    expect(back([{ take_out: "work" }], [{ take_out: "next" }, facts]).shape.frame.footer).toHaveLength(1);
  });

  it("does not move a block of which it takes back only the words", () => {
    const { shape, stays } = back([put("work", { title: "Moving" })], [put("done", {}, { after: null })]);
    expect(idsIn(shape, "centre")).toEqual(["done", "work", "next"]);
    expect(placeOf(shape, "work")?.block).toMatchObject({ title: "In flight" });
    expect(stays).toEqual([]);
  });

  it("has nothing to say of what somebody has made as it was before", () => {
    const { steps, stays } = stepsBack(HARBOR, takeSteps(HARBOR, [put("work", { limit: 3 })]), HARBOR);
    expect({ steps, stays }).toEqual({ steps: [], stays: [] });
  });

  it("takes one step for what one step did", () => {
    const after = takeSteps(HARBOR, [put("done", {}, { after: null })]);
    expect(stepsBack(HARBOR, after, after).steps).toEqual([{ put: { id: "done" }, in: "centre", after: "next" }]);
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

describe("any two changes", () => {
  const ROUNDS = 1000;
  const partsOf = (one: Shape, other: Shape) => new Set(differences(one, other));

  it("are taken back in any order, and what the other one did stays", () => {
    const random = numbers(7);
    for (let round = 0; round < ROUNDS; round++) {
      const mine = anySteps(HARBOR, random, 4);
      const since = anySteps(mine.shape, random, 3);
      const { steps, stays } = stepsBack(HARBOR, mine.shape, since.shape);
      const say = JSON.stringify([mine.steps, since.steps, steps]);
      const left = partsOf(HARBOR, takeSteps(since.shape, steps));
      const theirs = partsOf(mine.shape, since.shape);
      for (const part of partsOf(HARBOR, mine.shape)) {
        if (stays.includes(part)) expect(theirs.has(part), `${part} ${say}`).toBe(true);
        else expect(left.has(part), `${part} ${say}`).toBe(false);
      }
    }
  });

  it("go together or are refused, and neither undoes the other", () => {
    const random = numbers(11);
    let together = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const mine = anySteps(HARBOR, random, 3);
      const theirs = anySteps(HARBOR, random, 3);
      // Who changes one thing often says again where another one stands.
      const known = idsIn(HARBOR, "centre").find((id) => placeOf(mine.shape, id)?.region === "centre");
      const steps = known ? [...mine.steps, put(known, {}, { in: "centre" })] : mine.steps;
      const { shape, meet } = mergeSteps(HARBOR, theirs.shape, steps);
      const say = JSON.stringify([steps, theirs.steps]);
      for (const part of meet) expect(partsOf(HARBOR, theirs.shape).has(part), `${part} ${say}`).toBe(true);
      if (meet.length) continue;
      together++;
      for (const [one, other] of [
        [theirs.shape, mine.shape],
        [mine.shape, theirs.shape],
      ] as const)
        for (const part of partsOf(HARBOR, one))
          if (part.startsWith("block:") && !partsOf(HARBOR, other).has(part))
            expect(partsOf(one, shape).has(part), `${part} ${say}`).toBe(false);
    }
    expect(together).toBeGreaterThan(ROUNDS / 3);
  });
});

describe("moving a block by hand", () => {
  const moved = (id: string, move: Move) => idsIn(takeSteps(HARBOR, stepsOf(HARBOR, id, move)), "centre");

  it("takes it one place up or down, and no further than there are places", () => {
    expect(moved("next", { by: -1 })).toEqual(["next", "work", "done"]);
    expect(moved("next", { by: 1 })).toEqual(["work", "done", "next"]);
    expect(stepsOf(HARBOR, "work", { by: -1 })).toEqual([]);
    expect(stepsOf(HARBOR, "done", { by: 1 })).toEqual([]);
    expect(stepsOf(HARBOR, "gone", { by: 1 }), "somebody took it out meanwhile").toEqual([]);
  });

  it("takes it where it was dropped", () => {
    expect(moved("done", { to: "centre", after: null })).toEqual(["done", "work", "next"]);
    expect(moved("goals", { to: "centre", after: "work" })).toEqual(["work", "goals", "next", "done"]);
    expect(moved("goals", { to: "centre" })).toEqual(["work", "next", "done", "goals"]);
    expect(moved("next", { off: true })).toEqual(["work", "done"]);
  });

  it("is offered only where such a block can stand", () => {
    const room = (shape: Shape, id: string) => roomFor(shape, placeOf(shape, id)!);
    expect(room(HARBOR, "work")).toEqual(["left", "centre", "right"]);
    const facts = (id: string, n: number) =>
      ({ id, show: "facts", items: Array.from({ length: n }, () => ({ label: "Berths", text: "42" })) }) as FrontBlock;
    const full: Shape = {
      v: 1,
      frame: { header: [facts("a", 2)], centre: [facts("b", 2)], left: ["c", "d", "e", "f"].map((id) => list(id)) },
    };
    expect(room(full, "b"), "it is the last one of the centre").toEqual(["centre"]);
    const two = takeSteps(full, [put("g", { ...facts("g", 1) }, { in: "centre" })]);
    expect(room(two, "b"), "the header holds three facts, and the left pane four blocks").toEqual([
      "centre",
      "right",
      "footer",
    ]);
    expect(room(two, "g")).toEqual(["header", "centre", "right", "footer"]);
  });

  it("marks as few blocks as moved", () => {
    expect(movedIn(["a", "b", "c", "d"], ["d", "a", "b", "c"])).toEqual(["d"]);
    expect(movedIn(["a", "b", "c"], ["a", "x", "c"]), "what is new or gone did not move").toEqual([]);
    expect(movedIn(["a", "b", "c", "d"], ["b", "a", "d", "c"])).toHaveLength(2);
  });
});

describe("the history", () => {
  it("has one line for what was arranged in one go", () => {
    const at = (n: number, minute: number, more: Partial<ChangeRow> = {}) =>
      ({
        n,
        author_user: "mio",
        state: "counts",
        undoes: null,
        what: "Arranged by hand",
        created_at: new Date(Date.UTC(2027, 0, 1, 12, minute)).toISOString(),
        ...more,
      }) as ChangeRow;
    const lines = (...changes: ChangeRow[]) => linesOf(changes.toReversed()).map(({ n }) => n);
    expect(lines(at(1, 0), at(2, 20), at(3, 45))).toEqual([3]);
    expect(lines(at(1, 0), at(2, 40))).toEqual([2, 1]);
    expect(lines(at(1, 0), at(2, 1, { author_user: null }), at(3, 2))).toEqual([3, 2, 1]);
    expect(lines(at(1, 0), at(2, 1, { undoes: 1 }), at(3, 2, { what: "Back to the first screen" }))).toEqual([3, 2, 1]);
  });
});

/** The same row of numbers from 0 to 1 every time. */
function numbers(seed: number): () => number {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}

/** A few steps, some of which put a block of another kind where one with the same id has gone. */
function anySteps(from: Shape, random: () => number, most: number): { steps: FrontStep[]; shape: Shape } {
  let shape = from;
  const steps: FrontStep[] = [];
  for (let i = 0; i < 1 + Math.floor(random() * most); i++) {
    const gone = idsIn(from, "centre").find((id) => !placeOf(shape, id));
    const step =
      gone && random() < 0.5
        ? put(gone, { show: "facts", items: [{ label: "Berths", text: "42" }] }, { in: "footer" })
        : anyStep(shape, random);
    steps.push(step);
    shape = takeSteps(shape, [step]);
  }
  return { steps, shape };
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
