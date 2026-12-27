// Which lines of the sources no test has run. Node has a report of its own for this, but with bundles it goes wrong: it
// names lines that did run. So this reads what V8 wrote down in each test process (NODE_V8_COVERAGE), and finds the
// lines of the sources by the source maps of the bundles.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** One line for each source with lines that were not run, the least tested first. `written` is the folder of V8. */
export function coverageReport(written, bundles, root) {
  const ours = pathToFileURL(join(bundles, "packages")).href;
  const bundled = new Map();
  /** For each source its lines with code, and whether any process has run them. */
  const sources = new Map();
  for (const name of readdirSync(written)) {
    for (const { url, functions } of JSON.parse(readFileSync(join(written, name), "utf8")).result) {
      if (!url.startsWith(ours)) continue;
      if (!bundled.has(url)) bundled.set(url, readBundle(fileURLToPath(url), root));
      const { length, places } = bundled.get(url);
      const ran = new Uint8Array(length);
      // A range comes before those inside it, which know better.
      for (const { ranges } of functions)
        for (const { startOffset, endOffset, count } of ranges) ran.fill(count ? 1 : 0, startOffset, endOffset);
      for (const { offset, source, line } of places) {
        if (!sources.has(source)) sources.set(source, new Map());
        const lines = sources.get(source);
        lines.set(line, lines.get(line) || ran[offset] === 1);
      }
    }
  }

  const rows = [];
  let [all, run] = [0, 0];
  for (const [source, lines] of sources) {
    const missed = [...lines.keys()].filter((line) => !lines.get(line)).sort((a, b) => a - b);
    all += lines.size;
    run += lines.size - missed.length;
    if (missed.length) rows.push({ part: 1 - missed.length / lines.size, text: `${source}: ${ranges(missed)}` });
  }
  if (all === 0) return "No line of the sources was run. Those of packages/testing do not count.";
  rows.sort((a, b) => a.part - b.part);
  const percent = (part) => `${(100 * part).toFixed(0).padStart(3)} %`;
  return [
    ...rows.map(({ part, text }) => `${percent(part)}  ${text}`),
    `${percent(run / all)}  of ${all} lines with code were run. Above are the lines that were not.`,
  ].join("\n");
}

/** Which place in a bundle comes from which line of our sources, as its source map says. */
function readBundle(path, root) {
  const bundle = readFileSync(path, "utf8");
  const lineStarts = [0, ...Array.from(bundle.matchAll(/\n/g), ({ index }) => index + 1)];
  const map = JSON.parse(readFileSync(`${path}.map`, "utf8"));
  // Each source is an address, so in the name of a folder # and ö are written as %23 and %C3%B6.
  const names = map.sources.map((source) => relative(root, resolve(dirname(path), decodeURIComponent(source))));
  const wanted = names.map((name) => /^packages\/(?!testing\/)[^/]+\/src\//.test(name));
  const places = [];
  let [source, line] = [0, 0];
  for (const [i, segments] of map.mappings.split(";").entries()) {
    let column = 0;
    for (const segment of segments.split(",")) {
      // Each number is the difference to the one before.
      const [right = 0, nextSource = 0, down = 0] = decode(segment);
      column += right;
      source += nextSource;
      line += down;
      if (segment && wanted[source])
        places.push({ offset: lineStarts[i] + column, source: names[source], line: line + 1 });
    }
  }
  return { length: bundle.length, places };
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers in a segment of a source map: five bits in each letter, and a sixth that says that more follow. */
function decode(segment) {
  const numbers = [];
  let [value, shift] = [0, 0];
  for (const letter of segment) {
    const digit = DIGITS.indexOf(letter);
    value |= (digit & 31) << shift;
    shift += 5;
    if (digit & 32) continue;
    numbers.push(value & 1 ? -(value >> 1) : value >> 1);
    [value, shift] = [0, 0];
  }
  return numbers;
}

/** Numbers in order, as in "12-18, 40". */
function ranges(numbers) {
  const found = [];
  for (const n of numbers) {
    if (found.at(-1)?.[1] === n - 1) found.at(-1)[1] = n;
    else found.push([n, n]);
  }
  return found.map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(", ");
}
