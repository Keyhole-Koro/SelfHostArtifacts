import { frontChangeSchema, MAX_SHAPE_BYTES, REGIONS, type Region, type Shape } from "@artifact/shared";
import { describe, expect, it } from "@artifact/testing";
import { check, checkChange, type Known } from "../src/fronts/check.ts";
import { STANDARD_SHAPES } from "../src/fronts/standard.ts";

const known: Known = {
  milestones: ["Launch", "Moorings"],
  labels: { issues: ["Bug", "Boats"], pages: ["guide"] },
  hasPage: (id) => id === "harbormap0000001",
};
const front = (centre: object[], more: Partial<Record<Region, object[]>> = {}): Shape =>
  ({ v: 1, frame: { ...more, centre } }) as Shape;
const work = { id: "work", show: "list", of: "issues" };
/** What is wrong with one block in the centre, or elsewhere. */
const wrong = (block: object, region: Region = "centre") =>
  check(region === "centre" ? front([block]) : front([work], { [region]: [{ id: "one", ...block }] }), known);

describe("what is wrong with a front", () => {
  it("is nothing for those that the site starts with, nor for one that uses every word", () => {
    for (const [name, shape] of Object.entries(STANDARD_SHAPES)) expect(check(shape, known), name).toEqual([]);
    const full = front(
      [
        { id: "ask", show: "ask", title: "Waiting for you", limit: 3 },
        {
          ...work,
          title: "In flight",
          as: "table",
          fields: ["title", "key"],
          where: { state: ["in_review", "in_progress"], waiting: false, label: "Bug" },
          group: "state",
          sort: "-updated",
          limit: 20,
        },
        { id: "map", show: "page", page: "harbormap0000001" },
      ],
      {
        header: [
          {
            id: "launch",
            show: "facts",
            items: [
              { label: "Launch", of: "issues", take: "done", where: { milestone: "Launch" } },
              { label: "Site", link: "https://harbor.example" },
            ],
          },
          { id: "goal", show: "pick", of: "issues", field: "milestone" },
        ],
        left: [
          { id: "pages", show: "list", of: "pages", as: "tree" },
          { id: "labels", show: "pick", of: "pages", field: "label" },
        ],
        right: [
          {
            id: "always",
            show: "facts",
            items: [
              { label: "Berths", text: "42" },
              { of: "pages", take: "last" },
            ],
          },
        ],
        footer: [{ id: "steps", show: "steps" }],
      },
    );
    expect(check(full, known)).toEqual([]);
  });

  it("is told with the place, what there is instead, and what was probably meant", () => {
    expect(wrong({ ...work, group: "status" })).toEqual([
      'centre.work: group: There is no field "status". Did you mean "state"? There are state, priority, milestone and waiting.',
    ]);
    expect(wrong({ ...work, where: { milestone: "Lunch", priority: "hihg" } })).toEqual([
      'centre.work: where.milestone: There is no value "Lunch". There are Launch and Moorings.',
      'centre.work: where.priority: There is no value "hihg". There are none, urgent, high, medium and low.',
    ]);
    expect(wrong({ ...work, colour: "red" })).toEqual([
      'centre.work: There is no word "colour". There are id, show, title, of, as, fields, where, group, sort and limit.',
    ]);
    expect(wrong({ id: "x", show: "chart", of: "issues" })).toEqual([
      'centre.x: There is no block "chart". There are ask, list, pick, facts, page and steps.',
    ]);
    expect(wrong({ id: "x", show: "list" })).toEqual(["centre.x: of: is missing."]);
  });

  it("is a field that cannot be used that way", () => {
    expect(wrong({ ...work, group: "label" })[0], "a row can have many labels").toContain('There is no field "label"');
    expect(wrong({ ...work, sort: "title" })[0]).toContain("There are priority, opened and updated.");
    expect(wrong({ ...work, sort: "-updated" })).toEqual([]);
    expect(wrong({ show: "pick", of: "issues", field: "title" }, "left")[0]).toContain('There is no field "title"');
    expect(wrong({ ...work, as: "tree" })).toEqual(["centre.work: as: only pages make a tree."]);
    const tree = { ...work, of: "pages", as: "tree" };
    for (const more of [{ sort: "title" }, { limit: 5 }])
      expect(wrong({ ...tree, ...more })[0]).toContain("a tree has an order of its own");
    expect(wrong({ ...tree, where: { label: "guide" } })).toEqual([]);
    expect(wrong({ ...tree, where: { milestone: "Launch" } })[0]).toContain("where");
  });

  it("is a page that the project does not have", () => {
    expect(wrong({ id: "map", show: "page", page: "home" })).toEqual([]);
    expect(wrong({ id: "map", show: "page", page: "elsewhere" })).toEqual([
      'centre.map: page: this project has no page "elsewhere". Give its id, "home" or "stopped".',
    ]);
  });

  it("is a fact that says nothing, or two things at once", () => {
    const fact = (item: object) => wrong({ show: "facts", items: [item] }, "footer");
    expect(fact({ label: "Berths", text: "42" })).toEqual([]);
    expect(fact({ label: "Berths" })[0]).toBe(
      'footer.one: "Berths": says one thing: a text, a link, or what to take of a kind.',
    );
    expect(fact({ label: "Berths", text: "42", take: "count", of: "issues" })[0]).toContain("says one thing");
    expect(fact({ text: "42" })[0]).toBe("footer.one: items.0: needs a label.");
    expect(fact({ take: "count" })[0]).toBe("footer.one: items.0: take needs of: issues and pages.");
    expect(fact({ take: "done", of: "pages" })[0]).toContain("only issues are done");
    expect(fact({ label: "Site", link: "http://harbor.example" })[0]).toContain("a link is an https address");
    expect(fact({ label: "Site", link: "javascript:alert(1)" })[0]).toContain("a link is an https address");
    expect(fact({ label: "Berths", txt: "42" }).join()).toContain('There is no word "txt". There are label, text');
  });

  it("is a block where it cannot stand", () => {
    expect(wrong({ ...work, id: "one" }, "header")).toEqual([
      "header.one: list stands in left, centre and right, not in header.",
    ]);
    expect(wrong({ show: "steps" }, "left")).toEqual(["left.one: steps stands in header and footer, not in left."]);
  });

  it("is too much of something, twice the same, or nothing to look at", () => {
    const lists = (n: number) => Array.from({ length: n }, (_, i) => ({ ...work, id: `l${i}` }));
    for (const region of REGIONS.filter((region) => !["header", "footer"].includes(region)))
      expect(
        check(
          front(region === "centre" ? lists(6) : [work], region === "centre" ? {} : { [region]: lists(6) }),
          known,
        ).at(-1),
        region,
      ).toContain(`${region}: holds at most`);
    expect(check({ v: 1, frame: {} }, known)).toEqual(["centre: needs a block. It is what the reader came for."]);
    expect(check(front([work, work]), known)).toEqual(["work: two blocks have this id."]);
    expect(
      check(
        front([
          { id: "a", show: "ask" },
          { id: "b", show: "ask" },
        ]),
        known,
      ),
    ).toEqual(["ask: a front has one such block."]);
    const pick = { show: "pick", of: "issues", field: "milestone" };
    expect(check(front([work], { left: [{ id: "a", ...pick }], right: [{ id: "b", ...pick }] }), known)).toEqual([
      "issues.milestone: there is one place to pick it.",
    ]);
    const facts = { id: "f", show: "facts", items: Array.from({ length: 4 }, () => ({ label: "Berths", text: "42" })) };
    expect(check(front([work], { header: [facts] }), known)).toEqual(["header: shows at most 3 facts."]);
    const long = "長い言葉".repeat(24);
    const where = { state: Array.from({ length: 20 }, () => long) };
    expect(check(front(lists(5).map((l) => ({ ...l, where }))), known).at(-1)).toContain(
      `${MAX_SHAPE_BYTES} are allowed`,
    );
  });
});

describe("what a change makes wrong", () => {
  const before = front([{ ...work, where: { milestone: "Gone" } }]);

  it("is only what was not wrong before", () => {
    const after = front([
      { ...work, where: { milestone: "Gone" } },
      { id: "next", show: "list", of: "issues" },
    ]);
    expect(check(after, known)).toHaveLength(1);
    expect(checkChange(before, after, known)).toEqual([]);
    const worse = front([{ ...work, where: { milestone: "Gone" }, group: "x" }]);
    expect(checkChange(before, worse, known)).toHaveLength(1);
  });
});

describe("what an agent sends to change a front", () => {
  const sent = (more: object) =>
    frontChangeSchema.safeParse({ project: "Harbor", base: 0, what: "Shows the boats", ...more });
  it("is steps with ids of small letters, or the number of a change to take back", () => {
    expect(
      sent({ steps: [{ put: { id: "work", limit: 3 }, after: null }, { take_out: "next" }, { fold: ["left"] }] })
        .success,
    ).toBe(true);
    expect(sent({ undo: 4 }).success).toBe(true);
    for (const id of ["", "Work", "1st", "a b", "x".repeat(33), "__proto__"])
      expect(sent({ steps: [{ put: { id } }] }).success, id).toBe(false);
  });

  it("is refused with what is wrong with the step, or with the steps that there are", () => {
    const reasons = (step: unknown) =>
      sent({ steps: [step] }).error!.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    expect(reasons({ put: { id: "work" }, in: "middle" })).toEqual([
      'steps.0: in: Invalid option: expected one of "header"|"left"|"centre"|"right"|"footer"',
    ]);
    expect(reasons({ put: { id: "Work" } })[0]).toContain("steps.0.put.id: an id begins with a small letter");
    expect(reasons({ take_out: "next", in: "left" })).toEqual(['steps.0: Unrecognized key: "in"']);
    expect(reasons({ fold: ["header"] })[0]).toContain('fold.0: Invalid option: expected one of "left"|"right"');
    for (const step of [{}, { drop: "next" }, "take_out", null])
      expect(reasons(step)[0], JSON.stringify(step)).toContain('is no step. A step is { "put"');
  });
});
