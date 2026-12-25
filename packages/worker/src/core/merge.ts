/**
 * A three-way merge of texts, line by line, for two people saving the same page: the version
 * both started from (base), the one being saved (mine) and the one saved meanwhile (theirs).
 * Lines that neither changed hold the result together; between them, a part only one side
 * changed takes that side, and a part both changed differently becomes a conflict, marked as
 * git marks one.
 */

type Pair = [inA: number, inB: number];

/** So many lines may be in only one of the two. Time and memory grow with the square of it: 16 MB for this many. */
const MOST_EDITS = 2000;

/**
 * Which lines of two texts are the same one: as many pairs as there can be. Of texts that differ in more than `most`
 * lines, only those with which both begin, and those with which both end.
 */
export function commonLines(a: string[], b: string[], most = MOST_EDITS): Pair[] {
  const shorter = Math.min(a.length, b.length);
  let start = 0;
  while (start < shorter && a[start] === b[start]) start++;
  let end = 0;
  while (end < shorter - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  // A line that the other text does not have is in no pair. Without those, a text that was written anew costs nothing.
  const shared = (lines: string[], other: string[]): number[] => {
    const known = new Set(other.slice(start, other.length - end));
    return lines.flatMap((line, i) => (i >= start && i < lines.length - end && known.has(line) ? [i] : []));
  };
  const [inA, inB] = [shared(a, b), shared(b, a)];
  const between = longestCommon(
    inA.map((i) => a[i]!),
    inB.map((j) => b[j]!),
    most,
  );
  return [
    ...Array.from({ length: start }, (_, i): Pair => [i, i]),
    ...between.map(([i, j]): Pair => [inA[i]!, inB[j]!]),
    ...Array.from({ length: end }, (_, i): Pair => [a.length - end + i, b.length - end + i]),
  ];
}

/**
 * The longest list that is in both, as pairs of places (Eugene Myers, "An O(ND) Difference Algorithm", 1986). It is empty
 * when more than `limit` lines are in only one of them.
 */
function longestCommon(a: string[], b: string[], limit: number): Pair[] {
  // Places with the same i - j are a diagonal, k. `furthest` has the largest i that so many edits reach on each.
  const most = Math.min(a.length + b.length, limit);
  const furthest = new Int32Array(2 * most + 3);
  const middle = most + 1;
  /** Of each step, what it started from, for the way back: the diagonals from -edits - 1 to edits + 1. */
  const steps: Int32Array[] = [];
  const isFromAbove = (k: number, edits: number, reached: Int32Array, zero: number) =>
    k === -edits || (k !== edits && reached[zero + k - 1]! < reached[zero + k + 1]!);

  const wayBack = (): Pair[] => {
    const pairs: Pair[] = [];
    let [i, j] = [a.length, b.length];
    for (let edits = steps.length - 1; edits >= 0; edits--) {
      const [reached, zero, k] = [steps[edits]!, edits + 1, i - j];
      const from = isFromAbove(k, edits, reached, zero) ? k + 1 : k - 1;
      const before = reached[zero + from]!;
      while (i > before && j > before - from) pairs.push([--i, --j]);
      [i, j] = [before, before - from];
    }
    return pairs.reverse();
  };

  for (let edits = 0; edits <= most; edits++) {
    steps.push(furthest.slice(middle - edits - 1, middle + edits + 2));
    for (let k = -edits; k <= edits; k += 2) {
      let i = isFromAbove(k, edits, furthest, middle) ? furthest[middle + k + 1]! : furthest[middle + k - 1]! + 1;
      while (i < a.length && i - k < b.length && a[i] === b[i - k]) i++;
      furthest[middle + k] = i;
      if (i >= a.length && i - k >= b.length) return wayBack();
    }
  }
  return [];
}

const same = (x: string[], y: string[]) => x.length === y.length && x.every((l, i) => l === y[i]);

/** Lines that are settled, or those that both sides have changed differently. */
export type Part = string[] | { mine: string[]; theirs: string[] };

export interface Merged {
  text: string;
  /** Parts both sides changed differently, marked in the text. */
  conflicts: number;
  /** The same text without marks, for whoever is asked what should stay. */
  parts: Part[];
}

/** Merges `mine` and `theirs`, both changed from `base`. */
export function merge3(base: string, mine: string, theirs: string, labels: { mine: string; theirs: string }): Merged {
  const O = base.split("\n");
  const A = mine.split("\n");
  const B = theirs.split("\n");
  const inA = new Map(commonLines(O, A));
  const inB = new Map(commonLines(O, B));
  const parts: Part[] = [];
  let settled: string[] = [];
  let o = 0;
  let a = 0;
  let b = 0;
  for (;;) {
    // The next base line both kept: everything before it is one changed part.
    let k = o;
    while (k < O.length && !(inA.has(k) && inB.has(k))) k++;
    const aEnd = k < O.length ? inA.get(k)! : A.length;
    const bEnd = k < O.length ? inB.get(k)! : B.length;
    const was = O.slice(o, k);
    const ours = A.slice(a, aEnd);
    const their = B.slice(b, bEnd);
    if (same(ours, was)) settled.push(...their);
    else if (same(their, was) || same(ours, their)) settled.push(...ours);
    else {
      if (settled.length) parts.push(settled);
      parts.push({ mine: ours, theirs: their });
      settled = [];
    }
    if (k >= O.length) break;
    settled.push(O[k]!);
    o = k + 1;
    a = aEnd + 1;
    b = bEnd + 1;
  }
  if (settled.length) parts.push(settled);
  const marked = (part: Part) =>
    Array.isArray(part)
      ? part
      : [`<<<<<<< ${labels.mine}`, ...part.mine, "=======", ...part.theirs, `>>>>>>> ${labels.theirs}`];
  return {
    text: parts.flatMap(marked).join("\n"),
    conflicts: parts.filter((part) => !Array.isArray(part)).length,
    parts,
  };
}
