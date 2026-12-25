/** Where papers go: the two layouts, all canvases together, and what is dropped among them. */
import { describe, expect, it } from "@artifact/testing";
import { arrange, dropAt, nothing, type Placed } from "../src/ui/papers/arrange.ts";
import type { Box, Placement, Rect } from "../src/ui/papers/engine.ts";
import { clampBox, floatNear, shares, simpleLayout } from "../src/ui/papers/layout.ts";
import { createEngine } from "../src/ui/papers/paper-in-paper.ts";
import { type Paper, Papers, type Sheet } from "../src/ui/papers/state.ts";

/** A page, and how to open papers in it. */
function page() {
  const papers = new Papers("Harbor", { id: "abcdefghijklmnop", version: 1, base: "/c/token/" });
  const open = (parent: Sheet = papers.page, before = false): Paper =>
    papers.open({ page: "abcdefghijklmnop", hash: `#${papers.all.length}` }, { parent, before });
  const boxOf = ({ boxes }: Placement, sheet: Sheet = papers.page): Box => boxes.get(sheet.id)!;
  return { papers, root: papers.page, open, boxOf };
}
const right = ({ x, w }: Rect) => x + w;
const bottom = ({ y, h }: Rect) => y + h;

/** Every paper is inside the canvas. (The page's own box may begin above it, where its bar would be.) */
function expectInside(boxes: Map<string, Box>, width: number, height: number) {
  for (const [id, box] of boxes) {
    if (id === "root") continue;
    expect(box.x, id).toBeGreaterThanOrEqual(0);
    expect(box.y, id).toBeGreaterThanOrEqual(0);
    expect(right(box), id).toBeLessThanOrEqual(width);
    expect(bottom(box), id).toBeLessThanOrEqual(height);
  }
}
/** Whether two boxes share more than an edge. */
const overlap = (a: Rect, b: Rect) =>
  Math.min(right(a), right(b)) - Math.max(a.x, b.x) > 1 && Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 1;

describe("the simple layout", () => {
  it("puts the page and its papers side by side in a wide room, and stacks them in a tall one", () => {
    const { papers, root, open, boxOf } = page();
    const [boat, garden] = [open(), open()];
    const wide = simpleLayout(papers, root, 1200, 800, false);
    const { bar, content } = boxOf(wide);
    expect(bar).toBe(false);
    expect(content!.x).toBe(0);
    expect(boxOf(wide, boat).x).toBeGreaterThan(right(content!));
    expect(boxOf(wide, garden).x).toBeGreaterThan(right(boxOf(wide, boat)));
    for (const paper of [boat, garden]) expect(boxOf(wide, paper).h).toBe(800);
    // The page's own content gets 1.2 shares, each paper one.
    expect(content!.w / boxOf(wide, boat).w).toBeCloseTo(1.2, 1);

    const tall = simpleLayout(papers, root, 500, 900, false);
    expect(boxOf(tall, boat).y).toBeGreaterThan(bottom(boxOf(tall).content!));
    expect(boxOf(tall, garden).y).toBeGreaterThan(bottom(boxOf(tall, boat)));
    for (const paper of [boat, garden]) expect(boxOf(tall, paper).w).toBe(500);
  });

  it("opens a paper's papers inside it, below its bar, and nothing overlaps", () => {
    const { papers, root, open, boxOf } = page();
    const [boat, garden] = [open(), open()];
    const [engine, sails] = [open(boat), open(boat)];
    const oil = open(engine);
    const all = simpleLayout(papers, root, 1440, 900, false);
    expectInside(all.boxes, 1440, 900);
    for (const paper of [engine, sails, oil]) {
      const [outer, inner] = [boxOf(all, paper.parent), boxOf(all, paper)];
      expect(outer.bar).toBe(true);
      expect(outer.content!.y).toBe(34);
      expect(inner.x).toBeGreaterThanOrEqual(outer.x);
      expect(inner.y).toBeGreaterThanOrEqual(outer.y + 34);
      expect(right(inner)).toBeLessThanOrEqual(right(outer));
      expect(bottom(inner)).toBeLessThanOrEqual(bottom(outer));
    }
    const shown = [root, boat, garden, engine, sails, oil].map((sheet) => {
      const { x, y, content } = boxOf(all, sheet);
      return { ...content!, x: x + content!.x, y: y + content!.y };
    });
    shown.forEach((one, i) => {
      for (const other of shown.slice(i + 1)) expect(overlap(one, other)).toBe(false);
    });
  });

  it("puts a paper marked before left of the content in a wide room, and above it in a tall one", () => {
    const { papers, root, open, boxOf } = page();
    const [boat, garden, kites] = [open(root, true), open(), open()];
    const wide = simpleLayout(papers, root, 1500, 800, false);
    const content = boxOf(wide).content!;
    expect(boxOf(wide, boat).x).toBe(0);
    expect(content.x).toBeGreaterThan(right(boxOf(wide, boat)));
    expect(boxOf(wide, garden).x).toBeGreaterThan(right(content));
    expect(boxOf(wide, kites).x).toBeGreaterThan(right(boxOf(wide, garden)));
    expectInside(wide.boxes, 1500, 800);
    // A line between each two neighbours, in the order they are shown: boat | content | garden | kites.
    expect(wide.dividers.map(({ index }) => index)).toEqual([0, 1, 2]);
    expect(wide.dividers[0]!.x).toBe(right(boxOf(wide, boat)));
    expect(wide.dividers[1]!.x).toBe(right(content));

    const tall = simpleLayout(papers, root, 500, 1400, false);
    expect(boxOf(tall, boat).y).toBe(0);
    expect(boxOf(tall).content!.y).toBeGreaterThan(bottom(boxOf(tall, boat)));
    expectInside(tall.boxes, 500, 1400);
  });

  it("keeps the order of the papers before the content, and puts them before it inside a paper too", () => {
    const { papers, root, open, boxOf } = page();
    const [boat, garden, kites] = [open(root, true), open(root, true), open()];
    const string = open(kites, true);
    const all = simpleLayout(papers, root, 2000, 900, false);
    expect(right(boxOf(all, boat))).toBeLessThan(boxOf(all, garden).x);
    expect(right(boxOf(all, garden))).toBeLessThan(boxOf(all).content!.x);
    const [outer, inner] = [boxOf(all, kites), boxOf(all, string)];
    expect(inner).toMatchObject({ x: outer.x, w: outer.w });
    // The room there is taller than wide, so it goes above the content, below the bar.
    expect(inner.y).toBe(outer.y + 34);
    expect(outer.y + outer.content!.y).toBeGreaterThan(bottom(inner));
    expectInside(all.boxes, 2000, 900);
  });

  it("puts a line that moves between each two parts of a room", () => {
    const { papers, root, open, boxOf } = page();
    const [boat, garden] = [open(), open()];
    const { dividers, ...all } = simpleLayout(papers, root, 1200, 800, false);
    expect(dividers.map(({ parent, index, axis }) => [parent, index, axis])).toEqual([
      ["root", 0, "x"],
      ["root", 1, "x"],
    ]);
    expect(dividers[0]).toMatchObject({ x: boxOf({ dividers, ...all }).content!.w, y: 0, w: 6, h: 800 });
    expect(dividers[1]!.x).toBe(right(boxOf({ dividers, ...all }, boat)));
    boat.weight = 3;
    const heavier = simpleLayout(papers, root, 1200, 800, false);
    expect(boxOf(heavier, boat).w).toBeGreaterThan(boxOf(heavier, garden).w * 2);
  });

  it("keeps each part at its smallest while there is room for that, and shares by weight", () => {
    expect(shares(500, [1, 1, 1], 160).map(Math.round)).toEqual([167, 167, 167]);
    expect(shares(1000, [3, 1, 0.2], 160).map(Math.round)).toEqual([630, 210, 160]);
    // No room for the smallest: by weight only.
    expect(shares(300, [1, 1, 1], 160).map(Math.round)).toEqual([100, 100, 100]);
    expect(shares(300, [0, -1, Number.NaN], 0).map(Math.round)).toEqual([100, 100, 100]);
    expect(shares(997, [1.2, 1, 1, 1], 160).reduce((a, b) => a + b, 0)).toBeCloseTo(997, 6);
  });

  it("gives a floating paper's canvas a bar above its content", () => {
    const { papers, open, boxOf } = page();
    const boat = open();
    const engine = open(boat);
    const all = simpleLayout(papers, boat, 480, 360, true);
    expect(boxOf(all, boat)).toMatchObject({ x: 0, y: 0, w: 480, h: 360, bar: true });
    expect(boxOf(all, boat).content!.y).toBe(34);
    expect(boxOf(all, engine).y).toBe(34);
  });

  it("keeps a floating paper inside the area, and floats it near where it was", () => {
    expect(clampBox({ x: 900, y: 700, w: 400, h: 300 }, 1000, 800)).toEqual({ x: 600, y: 500, w: 400, h: 300 });
    expect(clampBox({ x: -50, y: -20, w: 400, h: 300 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(clampBox({ x: 10, y: 10, w: 5000, h: 5000 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
    expect(clampBox({ x: 10, y: 10, w: 20, h: 20 }, 1000, 800)).toEqual({ x: 10, y: 10, w: 240, h: 180 });
    for (const [width, height] of [
      [1280, 860],
      [700, 500],
      [360, 300],
      [200, 150],
    ] as const) {
      const box = floatNear({ x: 300, y: 200, w: 600, h: 500 }, width, height);
      expect(box.x, `${width}x${height}`).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(right(box)).toBeLessThanOrEqual(width);
      expect(bottom(box)).toBeLessThanOrEqual(height);
    }
  });
});

describe("paper-in-paper's layout", () => {
  /** A page with so many papers open in it. */
  function opened(count: number) {
    const engine = createEngine();
    engine.add("root", null, null, "Page");
    const ids = Array.from({ length: count }, (_, i) => `p${i}`);
    for (const id of ids) engine.add(id, "root", null, `Paper ${id}`);
    return { engine, ids };
  }

  it("lays out every open paper inside the canvas, and the page's frame without a bar", () => {
    const { engine, ids } = opened(3);
    engine.add("c", "p0", null, "Inside");
    const { boxes, labels, gone } = engine.layout(1440, 900, false);
    expect([...boxes.keys()].sort()).toEqual(["c", "p0", "p1", "p2", "root"]);
    expect(labels).toEqual([]);
    expect(gone).toEqual([]);
    expectInside(boxes, 1440, 900);
    // The page's own frame starts at the top of the canvas: its bar is laid out above it, cut off.
    const root = boxes.get("root")!;
    expect(root.bar).toBe(false);
    expect(root.y + root.content!.y).toBe(0);
    for (const id of ids) expect(boxes.get(id)!.bar, id).toBe(true);
    expect(boxes.get("c")!.x).toBeGreaterThanOrEqual(boxes.get("p0")!.x);
    expect(boxes.get("c")!.y).toBeGreaterThanOrEqual(boxes.get("p0")!.y + 34);
  });

  it("gives the paper the reader uses more room, and folds the others into tabs when the room runs out", () => {
    const { engine, ids } = opened(5);
    const area = ({ boxes }: Placement, id: string) => boxes.get(id)!.w * boxes.get(id)!.h;
    const before = engine.layout(1400, 900, false);
    expect(before.labels).toEqual([]);
    for (let i = 0; i < 12; i++) engine.focus("p4");
    const after = engine.layout(1400, 900, false);
    expect(area(after, "p4")).toBeGreaterThan(area(before, "p4"));
    expect(after.labels).toEqual([]);
    // A smaller canvas: no paper gets smaller than 240 × 180, so the least used fold into tabs.
    const small = engine.layout(640, 480, false);
    expect(small.labels.length).toBeGreaterThan(0);
    expect(small.labels.map(({ id }) => id)).not.toContain("p4");
    for (const [id, { content }] of small.boxes)
      if (id !== "root" && content) expect(Math.min(content.w, content.h + 34), id).toBeGreaterThanOrEqual(150);
    for (const { id, y, h } of small.labels) {
      expect(ids).toContain(id);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y + h).toBeLessThanOrEqual(480);
      // A folded paper with nothing open inside has only its tab.
      expect(small.boxes.get(id)?.content ?? null).toBeNull();
    }
    // Asking for a folded paper (its tab, or its link again) brings it back.
    const folded = small.labels.find(({ id }) => !small.boxes.has(id))!.id;
    engine.reveal(folded);
    const back = engine.layout(640, 480, false);
    expect(back.boxes.get(folded)!.content).not.toBeNull();
    expect(back.labels.map(({ id }) => id)).not.toContain(folded);
  });

  it("moves and closes papers, keeps the order it is given, and names the papers it closed itself", () => {
    const { engine } = opened(3);
    engine.add("x", "root", "p1", "Before p1");
    const order = ({ boxes }: Placement) =>
      [...boxes]
        .filter(([id]) => id !== "root")
        .sort(([, a], [, b]) => a.x - b.x || a.y - b.y)
        .map(([id]) => id);
    expect(order(engine.layout(1600, 600, false))).toEqual(["p0", "x", "p1", "p2"]);
    engine.move("p2", "p0", null);
    const { boxes } = engine.layout(1600, 600, false);
    expect(boxes.get("p2")!.x).toBeGreaterThanOrEqual(boxes.get("p0")!.x);
    expect(right(boxes.get("p2")!)).toBeLessThanOrEqual(right(boxes.get("p0")!));
    engine.remove("p0");
    const closed = engine.layout(1600, 600, false);
    expect([...closed.boxes.keys()].sort()).toEqual(["p1", "root", "x"]);
    expect(closed.gone).toEqual([]);
    // In a canvas far too small, it folds and then closes papers on its own: the viewer closes them too.
    const small = opened(9).engine;
    expect(small.layout(420, 300, false).labels.length).toBeGreaterThan(0);
    const gone = new Set<string>();
    for (let round = 0; round < 100; round++) {
      small.focus(`p${round % 2}`);
      const crowded = small.layout(420, 300, false);
      for (const id of crowded.gone) {
        gone.add(id);
        expect(crowded.boxes.has(id)).toBe(false);
      }
    }
    expect(gone.size).toBeGreaterThan(0);
    for (const used of ["p0", "p1"]) expect(gone.has(used)).toBe(false);
  });

  it("lays out a floating paper's canvas with its bar", () => {
    const engine = createEngine();
    engine.add("f", null, null, "Floating");
    engine.add("g", "f", null, "Inside");
    const { boxes } = engine.layout(480, 360, true);
    expect(boxes.get("f")).toMatchObject({ x: 0, y: 0, w: 480, h: 360, bar: true });
    expect(boxes.get("g")!.y).toBeGreaterThanOrEqual(34);
    engine.remove("f");
    expect(engine.layout(480, 360, true).boxes.size).toBe(0);
  });
});

describe("the frame's area", () => {
  it("has the floating papers above the others, inside it, each with a corner to size it by", () => {
    const { papers, root, open } = page();
    const [boat, garden, kites] = [open(), open(), open()];
    const engine = open(boat);
    papers.float(garden, { x: 700, y: 500, w: 300, h: 200 });
    papers.float(kites, { x: 10, y: 10, w: 300, h: 200 });
    const all = arrange(papers, 800, 600);
    const of = (sheet: Sheet) => all.sheets.get(sheet)!;
    expect(of(garden).box).toEqual({ x: 500, y: 400, w: 300, h: 200 });
    const layers = [root, boat, engine, garden, kites].map((sheet) => of(sheet).layer);
    expect(layers).toEqual([...layers].sort((a, b) => a - b));
    expect(new Set(layers).size).toBe(5);
    expect(all.corners).toMatchObject([
      { paper: garden, box: { x: 784, y: 584, w: 16, h: 16 } },
      { paper: kites, box: { x: 294, y: 194 } },
    ]);
    for (const { sheet, layer } of all.lines) expect(layer).toBeGreaterThan(of(sheet).layer);
  });

  it("says how much of the page's right side is covered, where the page has its button", () => {
    const { papers, open } = page();
    expect(arrange(papers, 1000, 600).cover).toBe(0);
    const boat = open();
    const { cover } = arrange(papers, 1000, 600);
    expect(cover).toBe(1000 - 542); // all that is right of the page's own content
    papers.float(boat, { x: 900, y: 300, w: 300, h: 200 });
    expect(arrange(papers, 1000, 600).cover).toBe(0);
    papers.canvasOf(boat).box = { x: 600, y: 20, w: 300, h: 200 };
    expect(arrange(papers, 1000, 600).cover).toBe(400);
  });

  it("shows the papers that paper-in-paper folds away as tabs, and closes those that it closes", () => {
    const { papers, root, open } = page();
    papers.layOutWith(createEngine);
    const [boat, garden] = [open(), open()];
    const engine = open(boat);
    papers.float(engine, { x: 0, y: 0, w: 300, h: 200 });
    arrange(papers, 700, 300);
    for (let round = 0; round < 5; round++) papers.makeRoom(garden);
    const { tabs, sheets } = arrange(papers, 440, 300);
    expect(tabs).toMatchObject([{ paper: boat, box: { x: 0, w: 22 } }]);
    expect([...sheets.keys()]).toEqual([root, garden, engine]);
    for (let round = 0; round < 60; round++) papers.makeRoom(garden);
    expect(arrange(papers, 440, 300).tabs).toEqual([]);
    expect(papers.all).toEqual([garden, engine]);
    expect(engine.parent).toBe(root); // it floats, and stays
  });
});

describe("what is dropped in the frame's area", () => {
  /** Where something goes: its parent, the paper that is behind it then, and whether it goes before the content. */
  const goes = (papers: Papers, x: number, y: number, dragged?: Paper) => {
    const drop = dropAt(papers, arrange(papers, 1200, 600), x, y, dragged);
    return drop && [drop.place.parent, drop.place.next, drop.place.before];
  };

  it("goes beside what is nearest in the topmost room there", () => {
    const { papers, root, open } = page();
    expect(goes(papers, 10, 300)).toEqual([root, undefined, true]);
    expect(goes(papers, 1190, 300)).toEqual([root, undefined, false]);
    const [boat, garden] = [open(), open()]; // content | boat | garden
    expect(goes(papers, 10, 300)).toEqual([root, boat, true]);
    expect(goes(papers, 440, 300)).toEqual([root, boat, false]);
    expect(goes(papers, 460, 10)).toEqual([root, boat, false]); // on the boat's bar, which is part of the page's room
    expect(goes(papers, 1190, 10)).toEqual([root, undefined, false]);
    expect(goes(papers, 1190, 300)).toEqual([garden, undefined, true]);
    expect(goes(papers, 1190, 590)).toEqual([garden, undefined, false]); // that room is taller than wide
    papers.float(boat, { x: 0, y: 0, w: 300, h: 300 });
    expect(goes(papers, 10, 100)).toEqual([boat, undefined, true]);
    expect(goes(papers, 1300, 100)).toBeUndefined();
  });

  it("never goes into itself, and counts for nothing where it was", () => {
    const { papers, root, open } = page();
    const boat = open();
    const engine = open(boat);
    expect(goes(papers, 1190, 590, boat)).toEqual([root, undefined, false]);
    expect(goes(papers, 1190, 590, engine)).toEqual([boat, undefined, false]);
  });

  it("goes only behind the content when paper-in-paper lays it out", () => {
    const { papers, root, open } = page();
    papers.layOutWith(createEngine);
    expect(goes(papers, 10, 300)).toEqual([root, undefined, false]);
    const boat = open();
    expect(goes(papers, 10, 300)).toEqual([root, boat, false]);
  });

  it("goes above or below what lies there one above the other, however wide the room is", () => {
    const { papers, root, open } = page();
    const boat = open();
    const at = (box: Rect, content: Rect): Placed => {
      const room = { ...box, y: box.y + content.y, h: box.h - content.y };
      return { canvas: papers.canvasOf(root), layer: 10, box, bar: false, content, room };
    };
    const all = nothing();
    all.sheets.set(root, at({ x: 0, y: 0, w: 900, h: 600 }, { x: 0, y: 0, w: 900, h: 300 }));
    expect(dropAt(papers, all, 10, 100)!.line).toEqual({ x: 2, y: 8, w: 4, h: 284 }); // nothing lies there yet
    all.sheets.set(boat, at({ x: 0, y: 306, w: 900, h: 294 }, { x: 0, y: 34, w: 900, h: 260 }));
    expect(dropAt(papers, all, 10, 100)!.line).toEqual({ x: 8, y: 2, w: 884, h: 4 });
    expect(dropAt(papers, all, 890, 310)).toMatchObject({
      place: { next: boat },
      line: { x: 8, y: 303, w: 884, h: 4 },
    });
  });

  it("is shown by a line in the room, in front of what comes next or at the end", () => {
    const { papers, open } = page();
    open();
    const all = arrange(papers, 1206, 700); // the content is 655 wide, the paper 545
    expect(dropAt(papers, all, 10, 300)).toMatchObject({
      room: { x: 0, y: 0, w: 1206, h: 700 },
      line: { x: 2, y: 8, w: 4, h: 684 },
    });
    expect(dropAt(papers, all, 600, 300)!.line).toEqual({ x: 658, y: 8, w: 4, h: 684 });
    expect(dropAt(papers, all, 1200, 10)!.line).toEqual({ x: 1200, y: 8, w: 4, h: 684 });
    expect(dropAt(papers, all, 1200, 100)).toMatchObject({
      room: { x: 661, y: 34, w: 545, h: 666 },
      line: { x: 669, y: 36, w: 529, h: 4 },
    });
    expect(dropAt(papers, all, 1200, 600)!.line).toEqual({ x: 669, y: 694, w: 529, h: 4 });
  });
});
