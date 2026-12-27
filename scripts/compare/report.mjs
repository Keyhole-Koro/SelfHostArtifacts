// Says what differs between the answers of two versions: grouped by route, each change once, and no longer than needed.

import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { styleText } from "node:util";

/** How much is shown without --only: answers for each route, and lines for each change. */
const [ANSWERS, LINES] = [5, 8];

/**
 * Prints what differs, and what the sessions have reached. `old` and `now` have what each session has written down with
 * the other version, whose name is given, and with this one. Gives how many answers differ.
 */
export function report(sessions, { old, new: now }, { name, only, all: whole, temp }) {
  for (const session of sessions)
    if (old[session].stopped)
      throw new Error(`The session ${session} does not fit ${name}. It stopped there:\n${old[session].stopped}`);
  // Where a session ends early, nothing is known of what comes after, so that is always said.
  const wanted = (it) => it.ends || `${it.group} ${it.about}`.toLowerCase().includes(only.toLowerCase());
  const answers = sessions.flatMap((it) => now[it].answers).filter(wanted);
  if (!answers.length) throw new Error(`No answer has "${only}" in its route, command, tool or title.`);
  const differing = sessions.flatMap((it) => differences(it, old[it], now[it])).filter(wanted);
  const changes = changesIn(differing, temp);

  const shown = new Set();
  for (const [group, those] of Map.groupBy(differing, (it) => it.group)) {
    const all = answers.filter((it) => it.group === group).length;
    console.log(styleText("bold", all ? `\n${group}: ${those.length} of ${all} differ` : `\n${group}`));
    let [here, left, alike] = [0, 0, 0];
    for (const it of those) {
      const fresh = [...new Map(changes.get(it).map((change) => [kindOf(change), change]))].filter(
        ([kind]) => !shown.has(kind),
      );
      if (!fresh.length) alike++;
      else if (!only && here === ANSWERS) left++;
      else {
        here++;
        console.log(`  ${it.session} ${it.number ?? ""} ${styleText("dim", it.about)}`);
        for (const [kind, change] of fresh) {
          shown.add(kind);
          show(change, only ? Number.POSITIVE_INFINITY : LINES);
        }
      }
    }
    if (left) console.log(`  … and ${left} more in other ways: --only "${group}" shows them`);
    if (alike) console.log(styleText("dim", `  … and ${alike} more in ways that are shown already`));
  }

  const those = `${answers.length} answers${only && ` with "${only}"`}`;
  const differ = differing.length === 1 ? "differs" : "differ";
  console.log(`\n${differing.length || "None"} of ${those} ${differ} from ${name}.`);
  if (whole) reached(sessions.map((it) => now[it]));
  return differing.length;
}

/** The answers of one session that differ. */
function differences(session, old, now) {
  const found = [];
  const add = (it, was, is) =>
    found.push({ session, number: it.number, group: it.group, about: it.about, ends: it.ends, old: was, new: is });
  const [asked, state] = [(it) => it.number, (it) => !it.number];
  // A version that has more routes is asked for more, and what appears in the answers after that is counted from later on.
  const isNew = ({ group }) => now.there.includes(group) && !old.there.includes(group);
  const [was, is] = [old.answers.filter(asked), now.answers.filter((it) => asked(it) && !isNew(it))];
  const numbers = new Map(is.map(({ number }, n) => [`${number}`, was[n]?.number]));
  // What a new route is the first to show was shown, before there was that route, by the answer before it.
  let before;
  for (const it of now.answers.filter(asked)) {
    if (isNew(it)) numbers.set(`${it.number}`, before);
    else before = numbers.get(`${it.number}`);
  }
  const asBefore = (text) =>
    text.replace(
      /(?<=\{(?:(?:hash of )?(?:id|token|code|signed)|the style sheet of answer) )\d+/g,
      (number) => `${numbers.get(number) ?? number}`,
    );
  for (let n = 0; n < Math.max(was.length, is.length); n++) {
    if (was[n] && is[n] && withoutNames(was[n].about) === withoutNames(is[n].about)) {
      const text = asBefore(is[n].text);
      if (was[n].text !== text) add(is[n], was[n].text, text);
      continue;
    }
    // From here on the answers belong to other questions, so comparing them says nothing.
    const next = (it, stopped) => it?.about ?? stopped ?? "Nothing more";
    const about = "goes on in another way, and is not compared any further";
    const end = { number: n + 1, group: `the session ${session}`, about, ends: true };
    add(end, next(was[n]), next(is[n], now.stopped));
    return found;
  }
  const states = new Map(now.answers.filter(state).map((it) => [`${it.group} ${it.about}`, it]));
  for (const it of old.answers.filter(state)) {
    const other = states.get(`${it.group} ${it.about}`);
    states.delete(`${it.group} ${it.about}`);
    const text = other && asBefore(other.text);
    if (text !== it.text) add(it, it.text, text ?? "");
  }
  for (const it of states.values()) add(it, "", it.text);
  return found;
}

/** Each change in each of these answers: lines with - or + before them. git finds them. */
function changesIn(differing, temp) {
  for (const version of ["old", "new"]) {
    mkdirSync(join(temp, "differing", version), { recursive: true });
    for (const [n, it] of differing.entries())
      writeFileSync(join(temp, "differing", version, `${n}`), `${it[version]}\n`);
  }
  const args = ["diff", "--no-index", "--no-ext-diff", "--no-color", "--text", "--no-renames", "-U0", "old", "new"];
  const { stdout, stderr, status } = spawnSync("git", args, {
    cwd: join(temp, "differing"),
    encoding: "utf8",
    maxBuffer: 2 ** 30,
  });
  if (status > 1) throw new Error(stderr);
  const changes = new Map(differing.map((it) => [it, []]));
  for (const file of stdout.split(/^diff --git /m).slice(1)) {
    const [head, ...hunks] = file.split(/^@@ .*$/m);
    const n = Number(/^a\/old\/(\d+)/.exec(head)[1]);
    changes.set(
      differing[n],
      hunks.map((hunk) =>
        hunk
          .split("\n")
          .filter((line) => /^[-+]/.test(line))
          .join("\n"),
      ),
    );
  }
  return changes;
}

const withoutNames = (text) => text.replace(/\{(?:id|token|code|signed|hash)\b[^{}]*\}|\d{4}-\d\d-\d\dT[\d:.]+Z/g, "…");

/** The same for all answers that differ in the same way, though each has ids, times and numbers of its own. */
function kindOf(change) {
  const kind = withoutNames(change);
  const [was, is] = sides(kind.replace(/\d+/g, "0"));
  return `${was}` === `${is}` ? kind : `${was}\n${is}`;
}

/** The lines that a change takes out, and those that it puts in. */
function sides(change) {
  const lines = change.split("\n");
  return ["-", "+"].map((sign) => lines.filter((line) => line.startsWith(sign)).map((line) => line.slice(1)));
}

/** Prints a change. Of a long line only the part that differs. */
function show(change, most) {
  const [was, is] = sides(change);
  const print = (color, sign, those, others) => {
    for (const [n, line] of those.slice(0, most).entries())
      console.log(styleText(color, `    ${sign} ${around(line, others[n])}`));
    if (those.length > most) console.log(styleText(color, `    ${sign} … and ${those.length - most} more`));
  };
  print("red", "-", was, is);
  print("green", "+", is, was);
}

/** The part of a line that differs from the other, with a little before and after it. */
function around(line, other = "", width = 160) {
  if (line.length <= width) return line;
  let start = 0;
  while (start < other.length && line[start] === other[start]) start++;
  const from = Math.max(0, Math.min(start - 40, line.length - width));
  return `${from ? "…" : ""}${line.slice(from, from + width)}${from + width < line.length ? "…" : ""}`;
}

/** Prints how many of the routes, commands and tools have given an answer that is no error, and which have not. */
function reached(those) {
  const [there, did] = [new Set(those.flatMap((it) => it.there)), new Set(those.flatMap((it) => it.reached))];
  const kinds = Map.groupBy(there, (it) =>
    /^[A-Z]+ \//.test(it) ? "routes" : it.startsWith("rolltop ") ? "commands" : "tools",
  );
  const counts = [...kinds].map(([kind, all]) => `${all.filter((it) => did.has(it)).length} of ${all.length} ${kind}`);
  console.log(`The sessions have reached ${counts.join(", ")}.`);
  const not = [...there].filter((it) => !did.has(it));
  if (not.length) console.log(`Not reached: ${not.join(", ")}`);
}

/** Writes each answer into a file of its own. */
export function save(results, folder) {
  for (const [version, sessions] of Object.entries(results)) {
    for (const [session, { answers }] of Object.entries(sessions)) {
      const home = join(folder, version, session);
      rmSync(home, { recursive: true, force: true });
      mkdirSync(home, { recursive: true });
      for (const { number, group, about, text } of answers) {
        const name = `${number ? `${number}`.padStart(4, "0") : "state"} ${number ? group : `${group} ${about}`}`;
        writeFileSync(join(home, `${name.replace(/[^\w .-]+/g, "_").slice(0, 120)}.txt`), `${about}\n\n${text}\n`);
      }
    }
  }
}
