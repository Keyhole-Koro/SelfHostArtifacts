/**
 * A matcher that lets everything pass would make all the other tests worthless. So here each one is made to fail too,
 * and Node's assert judges it, not expect itself.
 */
import assert from "node:assert/strict";
import { expect, refuseUnawaited } from "../src/expect.ts";
import { describe, it } from "../src/index.ts";

type Check = (...expected: unknown[]) => unknown;

const lamp = { name: "lamp" };
const noOil = new TypeError("no oil left");
const throwing = (error: unknown) => () => {
  throw error;
};

/** The value and what is expected of it: where that holds, where not, and what makes no sense, with or without `not`. */
const cases: Record<string, { holds: unknown[][]; fails: unknown[][]; refuses?: unknown[][] }> = {
  toBe: {
    holds: [
      [1, 1],
      ["a", "a"],
      [NaN, NaN],
      [lamp, lamp],
      [undefined, undefined],
    ],
    fails: [
      [1, 2],
      [1, "1"],
      [{ name: "lamp" }, lamp],
      [0, -0],
      [null, undefined],
      ["a", "ab"],
    ],
  },
  toEqual: {
    holds: [
      [{ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] }],
      [{ a: 1, b: undefined }, { a: 1 }],
      [{ a: 1 }, { a: 1, b: undefined }],
      [Object.assign(Object.create(null), { a: 1 }), { a: 1 }],
      [new Date(5), new Date(5)],
      [/a/i, /a/i],
      [new Error("x"), new Error("x")],
      [new Set([1, 2]), new Set([2, 1])],
      [new Map([["a", { b: 1 }]]), new Map([["a", { b: 1 }]])],
      [new Uint8Array([1, 2]), new Uint8Array([1, 2])],
      [new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2]).buffer],
      [NaN, NaN],
      [[], []],
    ],
    fails: [
      [{ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] }],
      [{ a: 1, b: 2 }, { a: 1 }],
      [{ a: 1 }, { a: 1, b: null }],
      [[{ a: 1, b: 2 }], [{ a: 1 }]],
      [
        [1, 2],
        [1, 2, 3],
      ],
      [
        [1, 2, 3],
        [1, 2],
      ],
      [[1], [1, undefined]],
      [[1, undefined], [1]],
      [
        [1, 2],
        [2, 1],
      ],
      [[], {}],
      [{}, null],
      [null, {}],
      [undefined, null],
      [1, "1"],
      [new Date(5), new Date(6)],
      [/a/i, /a/],
      [new Error("x"), new Error("y")],
      [new Set([1, 2]), new Set([1, 3])],
      [new Map([["a", 1]]), new Map([["a", 2]])],
      [new Uint8Array([1, 2]), new Uint8Array([1, 3])],
      [new Uint8Array([1, 2]), [1, 2]],
      ["1", 1],
    ],
  },
  toMatchObject: {
    holds: [
      [{ a: 1, b: 2 }, { a: 1 }],
      [{ a: { b: 1, c: 2 } }, { a: { b: 1 } }],
      [[{ a: 1, b: 2 }], [{ a: 1 }]],
      [{ a: undefined }, { a: undefined }],
    ],
    fails: [
      [{ a: 1 }, { a: 1, b: 2 }],
      [{ a: 1 }, { b: undefined }],
      [{ a: { b: 1 } }, { a: { b: 2 } }],
      [[{ a: 1 }, { a: 2 }], [{ a: 1 }]],
      [null, { a: 1 }],
      [undefined, {}],
    ],
  },
  toBeNull: { holds: [[null]], fails: [[undefined], [0], [""], [false]] },
  toBeUndefined: { holds: [[undefined]], fails: [[null], [0], [""], [false]] },
  toBeDefined: { holds: [[null], [0], [""]], fails: [[undefined]] },
  toBeTruthy: { holds: [[1], ["0"], [{}], [true]], fails: [[0], [""], [null], [undefined], [NaN], [false]] },
  toBeInstanceOf: {
    holds: [
      [noOil, TypeError],
      [noOil, Error],
      [[], Array],
    ],
    fails: [
      [noOil, RangeError],
      [{}, Array],
      [null, Object],
    ],
  },
  toBeGreaterThan: {
    holds: [[2, 1]],
    fails: [
      [1, 1],
      [0, 1],
    ],
    refuses: [
      [undefined, 1],
      ["2", 1],
      [NaN, 1],
    ],
  },
  toBeGreaterThanOrEqual: {
    holds: [
      [2, 1],
      [1, 1],
    ],
    fails: [[0, 1]],
    refuses: [
      [undefined, 1],
      [null, 0],
    ],
  },
  toBeLessThan: {
    holds: [[1, 2]],
    fails: [
      [2, 2],
      [3, 2],
    ],
    refuses: [
      [undefined, 2],
      [NaN, 2],
      [1, undefined],
    ],
  },
  toBeLessThanOrEqual: {
    holds: [
      [1, 2],
      [2, 2],
    ],
    fails: [[3, 2]],
    refuses: [[undefined, 2]],
  },
  toBeCloseTo: {
    holds: [
      [0.1 + 0.2, 0.3],
      [1.234, 1.2, 1],
    ],
    fails: [
      [0.31, 0.3],
      [1.234, 1.2],
    ],
    refuses: [[undefined, 0.3]],
  },
  toContain: {
    holds: [
      ["a lantern", "lantern"],
      ["a", ""],
      [[1, lamp], lamp],
      [new Set([1]), 1],
    ],
    fails: [
      ["a lantern", "Lantern"],
      [[1, lamp], { name: "lamp" }],
      [[1, 2], "1"],
      [[], undefined],
    ],
    refuses: [
      [undefined, "a"],
      [null, "a"],
      [{ a: 1 }, "a"],
      ["1", 1],
    ],
  },
  toContainEqual: {
    holds: [[[1, lamp], { name: "lamp" }]],
    fails: [
      [[1, lamp], { name: "oil" }],
      [[], 1],
    ],
    refuses: [
      [undefined, 1],
      ["abc", "a"],
    ],
  },
  toHaveLength: {
    holds: [
      ["ab", 2],
      [[], 0],
    ],
    fails: [
      ["ab", 3],
      [[1], 0],
    ],
    refuses: [
      [undefined, 0],
      [{}, 0],
    ],
  },
  toHaveProperty: {
    holds: [
      [lamp, "name"],
      [{ a: undefined }, "a"],
    ],
    fails: [[lamp, "oil"]],
    refuses: [
      [undefined, "name"],
      [null, "name"],
    ],
  },
  toMatch: {
    holds: [["a lantern", /lan.ern$/]],
    fails: [["a lantern", /^lantern/]],
    refuses: [
      [undefined, /undefined/],
      [12, /1/],
    ],
  },
  toThrow: {
    holds: [
      [throwing(noOil)],
      [throwing(noOil), "oil"],
      [throwing(noOil), /^no oil/],
      [throwing(noOil), TypeError],
      [throwing("no oil"), "oil"],
    ],
    fails: [
      [() => {}],
      [() => {}, "oil"],
      [throwing(noOil), "water"],
      [throwing(noOil), /^oil/],
      [throwing(noOil), RangeError],
    ],
    refuses: [[noOil, "oil"], [undefined], [() => Promise.reject(noOil).catch(() => {})]],
  },
};

/** What a check says when it fails. That it fails is a part of this. */
function complaint(check: () => unknown): string {
  try {
    check();
  } catch (e) {
    return (e as Error).message;
  }
  throw new assert.AssertionError({ message: "the check passed" });
}

const matcher = (of: object, name: string) => (of as Record<string, Check>)[name]!;

describe("expect", () => {
  it("has each of its matchers in the table above", () => {
    const { not: _, rejects: __, ...matchers } = expect(1);
    assert.deepEqual(Object.keys(matchers).sort(), Object.keys(cases).sort());
  });

  for (const [name, { holds, fails, refuses = [] }] of Object.entries(cases)) {
    it(`${name} passes, fails and is turned round by not`, () => {
      for (const [actual, ...expected] of holds) {
        matcher(expect(actual), name)(...expected);
        complaint(() => matcher(expect(actual).not, name)(...expected));
      }
      for (const [actual, ...expected] of fails) {
        complaint(() => matcher(expect(actual), name)(...expected));
        matcher(expect(actual).not, name)(...expected);
      }
      for (const [actual, ...expected] of refuses) {
        complaint(() => matcher(expect(actual), name)(...expected));
        complaint(() => matcher(expect(actual).not, name)(...expected));
      }
    });
  }

  it("refuses a promise, which a check without rejects cannot look into", () => {
    assert.match(
      complaint(() => expect(Promise.resolve(1)).toBeDefined()),
      /await it first/,
    );
    assert.match(
      complaint(() => expect(Promise.resolve(1)).not.toBeNull()),
      /await it first/,
    );
  });
});

describe("what may be anything of a kind", () => {
  const kinds: [string, unknown, unknown[], unknown[]][] = [
    ["any(String)", expect.any(String), ["", "a"], [1, undefined, null, {}]],
    ["any(Number)", expect.any(Number), [0, NaN], ["1", undefined]],
    ["any(Object)", expect.any(Object), [{}, []], [null, undefined, "a"]],
    ["any(Date)", expect.any(Date), [new Date()], ["2026-12-25", {}]],
    ["stringContaining", expect.stringContaining("oil"), ["no oil left"], ["water", 1, undefined, ["oil"]]],
    ["stringMatching", expect.stringMatching(/^no/), ["no oil"], ["oil", undefined]],
    ["arrayContaining", expect.arrayContaining([{ a: 1 }, 2]), [[2, 3, { a: 1 }]], [[2], [], undefined, "2"]],
    [
      "objectContaining",
      expect.objectContaining({ a: { b: 1 } }),
      [{ a: { b: 1 }, c: 2 }],
      [{ a: { b: 1, c: 2 } }, {}, null, undefined],
    ],
  ];
  for (const [name, like, fits, others] of kinds) {
    it(`${name} is equal to what fits, at any depth, and to nothing else`, () => {
      for (const value of fits) {
        expect(value).toEqual(like);
        expect({ list: [value], more: 1 }).toMatchObject({ list: [like] });
      }
      for (const value of others) {
        complaint(() => expect(value).toEqual(like));
        complaint(() => expect({ list: [value], more: 1 }).toMatchObject({ list: [like] }));
      }
    });
  }
});

describe("rejects", () => {
  const refused = async (check: PromiseLike<void>): Promise<string> => {
    let message: string | undefined;
    await check.then(undefined, (e) => (message = e.message));
    return message ?? assert.fail("the check passed");
  };

  it("checks what a promise fails with", async () => {
    await expect(Promise.reject(noOil)).rejects.toThrow("no oil");
    await expect(Promise.reject(noOil)).rejects.toBeInstanceOf(TypeError);
    await expect(Promise.reject({ code: 7 })).rejects.toMatchObject({ code: 7 });
  });

  it("fails when the promise fails otherwise, or not at all", async () => {
    assert.match(
      await refused(expect(Promise.reject(noOil)).rejects.toThrow("water")),
      /expected an error with 'water', got TypeError: no oil left/,
    );
    assert.match(
      await refused(expect(Promise.reject(noOil)).rejects.toBeInstanceOf(RangeError)),
      /expected an instance of RangeError/,
    );
    assert.match(
      await refused(expect(Promise.resolve("light")).rejects.toThrow()),
      /expected the promise to fail, but it gave 'light'/,
    );
  });

  it("refuses what is no promise", async () => {
    assert.match(await refused(expect(() => {}).rejects.toThrow()), /rejects needs a promise/);
  });

  it("fails the test that forgets to await it", async () => {
    const forgotten = expect(Promise.resolve("light")).rejects.toThrow();
    assert.throws(refuseUnawaited, /rejects\.toThrow\(…\) was not awaited/);
    refuseUnawaited(); // it was told once
    await refused(forgotten);
    await expect(Promise.reject(noOil)).rejects.toThrow();
    refuseUnawaited();
  });
});

describe("a failure", () => {
  const page = `${"<li>lamp</li>\n".repeat(900)}<a class="issue" href="/issues/HARBOR-1">Oil the lamp</a>${"\n<li>rope</li>".repeat(900)}`;

  it("shows of a long text only the place that comes nearest to what was looked for", () => {
    const message = complaint(() => expect(page).toContain('<a class="issue done" href="/issues/HARBOR-1">'));
    assert.match(
      message,
      /expected the text \(\d+ characters\) to contain\n {2}'<a class="issue done" href="\/issues\/HARBOR-1">'/,
    );
    assert.match(message, /The nearest is at 12\d\d\d:/);
    assert.match(message, /but there is .*href="\/issues\/HARBOR-1">Oil the lamp/);
    assert.ok(message.length < 700, message);
  });

  it("shows where an unwanted text is", () => {
    const message = complaint(() => expect(page).not.toContain("Oil the lamp"));
    assert.match(message, /It is there at \d+:\n.*HARBOR-1">Oil the lamp<\/a>/);
    assert.match(
      complaint(() => expect(page).not.toMatch(/HARBOR-\d/)),
      /It does at \d+:\n.*href="\/issues\/HARBOR-1"/,
    );
  });

  it("shows how far a pattern gets", () => {
    const message = complaint(() => expect(page).toMatch(/href="\/issues\/HARBOR-1">Fill the lamp/));
    assert.match(message, /It does as far as \/href="\\\/issues\\\/HARBOR-1">\//);
    assert.match(message, /there is {6}Oil the lamp/);
  });

  it("shows a short text as a whole", () => {
    assert.match(
      complaint(() => expect("a lantern").toContain("lamp")),
      /The whole text is:\n {2}a lantern/,
    );
    assert.match(
      complaint(() => expect("a lantern").toMatch(/lamp/)),
      /The whole text is:\n {2}a lantern/,
    );
  });

  it("names every difference between two objects by its path", () => {
    const issue = { key: "HARBOR-1", labels: [{ name: "wish" }, { name: "bug" }], text: "x".repeat(200) };
    const message = complaint(() =>
      expect(issue).toEqual({
        key: "HARBOR-1",
        labels: [{ name: "wish" }, { name: "dirt" }],
        text: `${"x".repeat(199)}y`,
        "due-on": "2027",
      }),
    );
    assert.match(message, /\n {2}\.labels\[1\]\.name: expected 'dirt', got 'bug'\n/);
    assert.match(message, /\n {2}\.text: the texts part\n/);
    assert.match(message, /\n {2}\["due-on"\]: expected '2027', got undefined\n/);
    assert.doesNotMatch(message, /\.key:/);
  });

  it("tells two objects that look the same from one", () => {
    assert.match(
      complaint(() => expect({ name: "lamp" }).toBe(lamp)),
      /this very object, got another one like it/,
    );
  });

  it("begins with the note", () => {
    assert.match(
      complaint(() => expect(3, "after the second round").toBe(2)),
      /^after the second round: expected 2/,
    );
  });

  it("leads to the line of the test, also after an await", async () => {
    const place = (e: unknown) => (e as Error).stack!.split("\n").find((line) => line.startsWith("    at "))!;
    try {
      expect(1).toBe(2);
      assert.fail();
    } catch (e) {
      assert.match(place(e), /expect\.test\.ts/);
    }
    await expect(Promise.resolve())
      .rejects.toThrow()
      .then(
        () => assert.fail(),
        (e) => assert.match(place(e), /expect\.test\.ts/),
      );
  });
});
