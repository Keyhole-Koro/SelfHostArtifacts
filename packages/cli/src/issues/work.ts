import {
  deckOrigin,
  type IssueWork,
  type IssueWorkAllResponse,
  type IssueWorkList,
  type IssueWorkResponse,
  notADeck,
  WORK_ENDED,
  WORK_STATES,
} from "@codesk/shared";
import { session, signedJson, within } from "../client.ts";
import { badArgs } from "../error.ts";
import { plural } from "../format.ts";
import { command } from "../operation.ts";
import { fileOf, flag, numberOf, orEmpty, value } from "../options.ts";
import { keyOf } from "./issue.ts";
import { given, orNone, usage } from "./line.ts";

/**
 * What a program that shows the conversations with agents on this computer (Agent Deck) tells the site of them: which
 * work on which issue, and how each stands. The program runs these commands as a person would, on every change of a
 * conversation, so they ask the site once and do not wait long for it. They are no tools of the MCP server: an agent in a
 * conversation takes an issue up with `codesk issue start`, and that it works on it is told by the program around it.
 */

/** A program that waits for a command waits no longer than so many seconds for the site. */
export const PROGRAM_WAITS = 15;

const STATES = [...WORK_STATES, WORK_ENDED].join("|");
const ONE = `work <key> --session <id> --state ${STATES}`;
const ALL = "work --all --file <path>|-";

/** The origin of the Deck that --deck or `issue deck` names; null for "none". */
function deckOf(text: string, option = ""): string | null {
  if (text === "none") return null;
  const origin = deckOrigin(text);
  if (origin) return origin;
  throw badArgs(`${option && `${option}: `}${notADeck(text)}.`);
}

const about = (w: IssueWork): string => {
  const more = [w.agent, w.branch, w.stale && `no word since ${w.updated_at}`].filter(Boolean).join(", ");
  return `${w.state.padEnd(8)} ${w.computer} · ${w.name || w.session}${more && ` (${more})`}${w.url ? `  ${w.url}` : ""}`;
};

type Answer = IssueWorkResponse | IssueWorkAllResponse | IssueWorkList;

function say(r: Answer): string {
  if ("key" in r) {
    const lines = r.work.length
      ? [`${r.key} is worked on in ${plural(r.work.length, "conversation")}:`, ...r.work.map((w) => `  ${about(w)}`)]
      : [`No conversation works on ${r.key}.`];
    return [...lines, ...r.notes].join("\n");
  }
  if ("skipped" in r) {
    const n = r.work.length;
    const why = (s: (typeof r.skipped)[number]) => (s.message ? `${s.code}: ${s.message}` : s.code);
    const left = r.skipped.map((s) => `${s.key} ${s.session} (${why(s)})`).join(", ");
    return `${plural(n, "conversation")} ${n === 1 ? "works" : "work"} on issues.${left && `\nLeft out: ${left}.`}`;
  }
  return r.work.map((w) => `${w.key}  ${about(w)}`).join("\n") || "No conversation works on an issue.";
}

/** What tells of one conversation. */
const OF_ONE = {
  session: value,
  state: value,
  // A conversation can be called "none": its name is taken away by an empty one.
  name: orEmpty(value),
  agent: value,
  branch: value,
  deck: value,
  project: value,
  at: value,
};

export const work = command({
  name: "issue work",
  help: `  codesk issue work <key> --session <id> --state ${STATES}
                      [--name <text>] [--agent <a>|none] [--branch <b>|none] [--deck <url>|none] [--project <name>]
                      [--at <ms>]   For a program that shows conversations with agents, such as Agent Deck: a conversation
                                    of this computer works on the issue, and how it stands. It changes nothing of the
                                    issue. To take an issue up: codesk issue start <key>
  codesk issue work --all --file <path>|-
                                    All such conversations of this computer at once, as JSON: { "deck": "https://…",
                                    "sessions": [{ "key", "session", "state", … }] }. Those that it leaves out have ended
  codesk issue work                 The conversations that work on issues, of all computers`,
  words: [0, Infinity],
  options: { ...OF_ONE, all: flag, file: value },
  optionsTold: true,
  run: async ({ words, options: o }): Promise<Answer> => {
    const limit = within(PROGRAM_WAITS);
    const [named, ...more] = words;
    const { all, file } = o;
    const forOne = Object.keys(OF_ONE).some((name) => o[name as keyof typeof OF_ONE] !== undefined);
    if (all || file !== undefined) {
      if (!all || file === undefined || named !== undefined || forOne) throw usage(ALL);
      const text = fileOf(file, "file")!;
      let sessions: unknown;
      try {
        sessions = JSON.parse(text);
      } catch (e) {
        throw badArgs(`--file takes JSON, as \`codesk issue work --help\` shows it: ${(e as Error).message}`);
      }
      return signedJson<IssueWorkAllResponse>(session(), "POST", "/api/v1/issues/work", sessions, limit);
    }
    if (named === undefined && !forOne)
      return signedJson<IssueWorkList>(session(), "GET", "/api/v1/issues/work", undefined, limit);
    if (named === undefined || more.length || o.session === undefined || o.state === undefined)
      throw usage(
        `${ONE} — it tells the site of a conversation, as a program such as Agent Deck does. To take an issue up: codesk issue start ${named ?? "<key>"}`,
      );
    const report = given({
      session: o.session,
      state: o.state,
      name: o.name === undefined ? undefined : o.name.trim() || null,
      agent: orNone(o.agent),
      branch: orNone(o.branch),
      deck: o.deck === undefined ? undefined : deckOf(o.deck, "--deck"),
      project: o.project,
      at: numberOf(o.at, "at", 0),
    });
    const path = `/api/v1/issues/${await keyOf(named)}/work`;
    return signedJson<IssueWorkResponse>(session(), "POST", path, report, limit);
  },
  text: say,
});

export const deck = command({
  name: "issue deck",
  help: `  codesk issue deck <url>|none      For Agent Deck: where other devices open the Deck of this computer, so that work on an
                                    issue can be started there from the issue`,
  words: [0, Infinity],
  run: async ({ words }) => {
    const [url, ...more] = words;
    if (url === undefined || more.length) throw usage("deck <url>|none");
    const body = { url: deckOf(url) };
    return signedJson<{ computer: string; deck: string | null }>(
      session(),
      "POST",
      "/api/v1/issues/deck",
      body,
      within(PROGRAM_WAITS),
    );
  },
  text: (r) =>
    r.deck
      ? `Work on an issue can be started on ${r.computer}: ${r.deck}`
      : `Work on an issue is no longer started in a Deck on ${r.computer}.`,
});
