import {
  type Fact,
  FRONT_BLOCKS,
  type FrontBlock,
  type FrontStep,
  REGIONS,
  type Region,
  type Shape,
} from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import { listed, notOne } from "./check.ts";
import { blocksOf, differences, idsIn, movedIn, placeOf, written } from "./shape.ts";

type Words = Record<string, unknown>;

/** The shape after some steps. A step that cannot be taken refuses all of them. */
export function takeSteps(shape: Shape, steps: readonly FrontStep[]): Shape {
  return steps.reduce(takeStep, shape);
}

function takeStep(shape: Shape, step: FrontStep): Shape {
  if ("fold" in step) return tidy({ ...shape, folded: step.fold });
  if ("look" in step) return tidy({ ...shape, look: step.look });
  const all = blocksOf(shape).map(({ block }) => block.id);
  if ("take_out" in step) {
    if (!all.includes(step.take_out)) throw refused(`take_out: ${notOne("block", step.take_out, all)}`);
    return without(shape, step.take_out);
  }

  const { put } = step;
  const old = placeOf(shape, put.id);
  if (!old && put["show"] === undefined)
    throw refused(
      `${put.id}: ${notOne("block", put.id, all)} A new one says what it shows: ${listed(Object.keys(FRONT_BLOCKS))}.`,
    );
  const region = step.in ?? old?.region;
  if (!region) throw refused(`${put.id}: is a new block, so say in which region it stands: ${REGIONS.join(", ")}.`);
  if (old && put["show"] !== undefined && put["show"] !== old.block.show)
    throw refused(
      `${put.id}: is a ${old.block.show} and stays one. Take it out, and put another block with an id of its own.`,
    );

  const others = idsIn(without(shape, put.id), region);
  const stays = old?.region === region ? idsIn(shape, region).indexOf(put.id) : others.length;
  if (step.after && !others.includes(step.after))
    throw refused(`${put.id}: ${notOne("block", step.after, others, ` in ${region}`)}`);
  const at = step.after === undefined ? stays : step.after === null ? 0 : others.indexOf(step.after) + 1;
  return withBlock(without(shape, put.id), region, at, patched(old?.block ?? {}, put) as unknown as FrontBlock);
}

/** What a block says after a change: a word that is given replaces what stood there, null takes it away, the rest stays. */
const patched = (old: object, change: Words): Words =>
  Object.fromEntries(Object.entries({ ...old, ...change }).filter(([, value]) => value !== null));

/** The change that makes `now` say what `then` said. */
export function patchTo(now: object, then: object): Words {
  const [from, to] = [now as Words, then as Words];
  const words = [...new Set([...Object.keys(to), ...Object.keys(from)])];
  return Object.fromEntries(
    words.filter((word) => written(from[word]) !== written(to[word])).map((word) => [word, to[word] ?? null]),
  );
}

/**
 * Steps that somebody planned on the shape `read`, for the shape that has become `now` since: only what they change, and
 * not what they say again. Changes of different parts go together. Where they `meet`, they cannot.
 */
export function mergeSteps(
  read: Shape,
  now: Shape,
  planned: readonly FrontStep[],
): { steps: FrontStep[]; shape: Shape; meet: string[] } {
  // What they planned is there when the way from it to what was read is taken back.
  const { steps, stays } = stepsBack(takeSteps(read, planned), read, now);
  return { steps, shape: takeSteps(now, steps), meet: stays };
}

/**
 * The steps that take one change back, the one from `before` to `after`, in the shape as it is `now`. What somebody has
 * changed again since then `stays` as they left it.
 */
export function stepsBack(before: Shape, after: Shape, now: Shape): { steps: FrontStep[]; stays: string[] } {
  const [left, since] = [differences(before, now), differences(after, now)];
  const changed = differences(before, after).filter((part) => left.includes(part));
  const back = changed.filter((part) => !since.includes(part));
  const ids = back.filter((part) => part.startsWith("block:")).map((part) => part.slice("block:".length));

  const steps: FrontStep[] = [];
  let shape = now;
  const take = (step: FrontStep) => {
    steps.push(step);
    shape = takeSteps(shape, [step]);
  };
  // What was not there goes, and so does a block of another kind, since no step makes it into the one that was there.
  for (const id of ids) {
    const [was, is] = [placeOf(before, id), placeOf(now, id)];
    if (is && is.block.show !== was?.block.show) take({ take_out: id });
  }
  // From the first to the last, so that a block finds the one that it stood after.
  for (const region of REGIONS) {
    const order = idsIn(before, region);
    const moved = back.includes(`order:${region}`) ? movedIn(idsIn(now, region), order) : [];
    for (const id of order.filter((id) => ids.includes(id) || moved.includes(id))) {
      const is = placeOf(shape, id);
      const put = { ...(ids.includes(id) ? patchTo(is?.block ?? {}, placeOf(before, id)!.block) : {}), id };
      const there = idsIn(shape, region);
      const after = order.slice(0, order.indexOf(id)).findLast((other) => there.includes(other)) ?? null;
      take(is?.region === region && !moved.includes(id) ? { put } : { put, in: region, after });
    }
  }
  if (back.includes("folded")) take({ fold: before.folded ?? [] });
  if (back.includes("look")) take({ look: before.look ?? {} });
  return { steps, stays: changed.filter((part) => since.includes(part)) };
}

/** The facts that steps put into blocks. A block that has some gets all of them anew, also those that it has. */
export const factsPut = (steps: readonly FrontStep[]): Fact[] =>
  steps.flatMap((step) => ("put" in step && Array.isArray(step.put["items"]) ? (step.put["items"] as Fact[]) : []));

/** A part of a shape (see `differences`) in words. */
export function partName(part: string): string {
  const [what, name] = part.split(":");
  if (what === "block") return `the block "${name}"`;
  if (what === "look") return "the sign and the colour";
  return what === "order" ? `the order in ${name}` : "which panes are folded";
}

const without = (shape: Shape, id: string): Shape =>
  onRegions(shape, (blocks) => blocks.filter((block) => block.id !== id));

const withBlock = (shape: Shape, region: Region, at: number, block: FrontBlock): Shape =>
  onRegions(shape, (blocks, it) => (it === region ? blocks.toSpliced(at, 0, block) : blocks));

const onRegions = (shape: Shape, change: (blocks: FrontBlock[], region: Region) => FrontBlock[]): Shape =>
  tidy({
    ...shape,
    frame: Object.fromEntries(REGIONS.map((region) => [region, change(shape.frame[region] ?? [], region)])),
  });

/** Leaves out what says nothing: regions without blocks, `folded` when no pane is, and an empty `look`. */
function tidy({ v, look, frame, folded }: Shape): Shape {
  const filled = Object.fromEntries(Object.entries(frame).filter(([, blocks]) => blocks.length));
  return {
    v,
    ...(look && Object.keys(look).length ? { look } : {}),
    frame: filled,
    ...(folded?.length ? { folded } : {}),
  };
}

const refused = (say: string) => new Refusal(400, "bad_step", say);
