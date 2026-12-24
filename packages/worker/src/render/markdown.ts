/**
 * Markdown to HTML for issues and their comments, which the app's own pages show (a page an agent
 * publishes has a sandbox of its own instead; see doc.ts). Whatever a text holds, only the tags written
 * in this file come out: everything else is escaped, links lead to http(s), mailto or this site, and
 * pictures are the ones this site keeps for its issues.
 *
 * Emphasis is read leniently, so that **「太字」**の works, which CommonMark refuses next to Japanese
 * brackets. A line break in the text is a line break on the page. "+++ Title" … "+++" and <details> fold.
 */
import { taskBoxes } from "@artifact/shared";

export interface MarkdownOptions {
  origin: string;
  /** An issue the text names ("HAR-12"), when there is one that the reader may see. */
  issue?: (key: string) => { title: string; closed: boolean } | undefined;
  /** The title of a page of this site that the text links to. */
  page?: (id: string) => string | undefined;
  /** Task boxes can be ticked: each carries its line in the text and what it says there (data-box, data-text). */
  boxes?: boolean;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const WORD = /[A-Za-z0-9_]/;
const BARE_URL = /https?:\/\/[\w\-.~:/?#[\]@!$&*+,;=%()']+/iy;
const ANGLE_URL = /<(https?:\/\/[^\s<>]+|mailto:[^\s<>]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/iy;
const BREAK = /<br\s*\/?>/iy;
const ENTITY = /&(lt|gt|amp|quot|nbsp|#39);/y;
const KEY = /([A-Z][A-Z0-9]{1,9})-(\d{1,7})(?![A-Za-z0-9_])(?!-[A-Za-z0-9])/y;
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', nbsp: "\u00a0", "#39": "'" };
/** How deep emphasis and links may nest, and brackets within an address. */
const MAX_DEPTH = 8;
const MAX_PARENS = 32;
/** How long a link's address and title may be. */
const MAX_ADDRESS = 2100;
/** How deep lists, quotes and folds may nest. */
const MAX_NESTING = 16;
/** How much a text may grow by the titles of what it names. */
const MAX_TITLES = 20_000;

// Anybody who may comment writes what everybody's page then has to turn into HTML, so no pattern here takes longer
// than its line is long: none has two parts in a row that may match the same characters.
const FENCE = /^(\s{0,3})(`{3,}|~{3,})([^`]*)$/;
const FENCE_END = /^\s{0,3}(`+|~+)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(\S[^]*)$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+([^]*)$/;
const DIVIDER = /^:?-+:?$/;
const FOLD = /^\s{0,3}\+\+\+\s+(\S[^]*)$/;
const FOLD_END = /^\s{0,3}\+\+\+\s*$/;
const DETAILS = /^\s{0,3}<details(?:\s+open)?>/i;
const DETAILS_END = /^\s{0,3}<\/details>\s*$/i;

/** The text of a line that is a <summary>. */
function summaryOf(line: string): string | undefined {
  const t = line.trim();
  return /^<summary>/i.test(t) && /<\/summary>$/i.test(t)
    ? t.slice("<summary>".length, -"</summary>".length)
    : undefined;
}

/** What a line that opens <details> says after it: its summary, or "" when that comes later. Undefined for any other line. */
function detailsOf(line: string): string | undefined {
  const m = DETAILS.exec(line);
  const rest = m && line.slice(m[0].length).trim();
  return rest ? summaryOf(rest) : (rest ?? undefined);
}

/** A heading's text without the marks that may close it: "Goal ##". */
function headingText(line: string): string {
  const text = line.trimEnd();
  let end = text.length;
  while (text[end - 1] === "#") end--;
  return end < text.length && /\s/.test(text[end - 1] ?? " ") ? text.slice(0, end).trimEnd() : text;
}

export function renderMarkdown(md: string, o: MarkdownOptions): string {
  const host = new URL(o.origin).host;
  const boxTexts = new Map<number, string>();
  let titles = MAX_TITLES;

  // --- Links ---

  const issueLink = (key: string): string | undefined => {
    const found = o.issue?.(key);
    if (!found) return undefined;
    titles -= found.title.length;
    return `<a class="issue-key${found.closed ? " closed" : ""}" href="/issues/${key}"${titles > 0 ? ` title="${escapeHtml(found.title)}"` : ""}>${key}</a>`;
  };

  /** Where a link leads: an address of the web, a mail address or a place on this site; undefined for anything else. */
  function target(dest: string): { href: string; url?: URL; own: boolean } | undefined {
    const t = dest.trim();
    if (/^(?:https?:\/\/|mailto:)/i.test(t)) {
      let url: URL;
      try {
        url = new URL(t);
      } catch {
        return undefined;
      }
      return { href: t, url, own: url.host === host };
    }
    return /^(?:\/(?![/\\])|#)[^\s\\]*$/.test(t) ? { href: t, own: true } : undefined;
  }

  /** What to show for a bare address: the issue, the page's title, "Harbor#251", or the address, shortened. */
  function shown(href: string, url: URL | undefined, own: boolean): string {
    const path = own ? (url ? url.pathname : href.split(/[?#]/)[0]!) : "";
    const page = /^\/a\/([0-9a-z]{16})\/?$/.exec(path);
    const title = page && o.page?.(page[1]!);
    if (title && (titles -= title.length) > 0) return escapeHtml(title);
    const git =
      url?.host === "github.com"
        ? /^\/[^/]+\/([^/]+)\/(?:(pull|issues)\/(\d+)|commit\/([0-9a-f]{7,40}))\/?$/.exec(url.pathname)
        : null;
    if (git) return escapeHtml(git[3] ? `${git[1]}#${git[3]}` : `${git[1]}@${git[4]!.slice(0, 7)}`);
    const text = href.replace(/^https?:\/\//i, "").replace(/\/$/, "");
    return escapeHtml(text.length > 72 ? `${text.slice(0, 48)}…${text.slice(-20)}` : text);
  }

  function anchor(dest: string, label: string | undefined): string | undefined {
    const t = target(dest);
    if (!t) return undefined;
    const key = t.own
      ? /^\/issues\/([A-Z][A-Z0-9]{1,9}-\d{1,7})$/.exec(t.url ? t.url.pathname + t.url.hash : t.href)?.[1]
      : undefined;
    if (key && label === undefined) {
      const link = issueLink(key);
      if (link) return link;
    }
    const outside = t.own ? "" : ' target="_blank" rel="noopener noreferrer"';
    return `<a href="${escapeHtml(t.href)}"${outside}${label === undefined ? ` title="${escapeHtml(t.href)}"` : ""}>${label ?? shown(t.href, t.url, t.own)}</a>`;
  }

  /**
   * The code spans of a text: for the backticks that begin at a place, the last of them, and the last place of the span,
   * or undefined when they end nowhere. The text is looked through once, however often this is asked.
   */
  function codeOf(s: string): (i: number) => { ticks: number; end: number | undefined } {
    let runs: Map<number, number[]> | undefined;
    return (i) => {
      if (!runs) {
        runs = new Map();
        for (const m of s.matchAll(/`+/g))
          runs.has(m[0].length) ? runs.get(m[0].length)!.push(m.index) : runs.set(m[0].length, [m.index]);
      }
      let ticks = i;
      while (s[ticks + 1] === "`") ticks++;
      const same = runs.get(ticks - i + 1) ?? [];
      let [from, to] = [0, same.length];
      while (from < to) {
        const mid = (from + to) >> 1;
        if (same[mid]! <= ticks) from = mid + 1;
        else to = mid;
      }
      return { ticks, end: from < same.length ? same[from]! + ticks - i : undefined };
    };
  }

  /** For each `[` the `]` that ends it (skipping escapes, code and brackets within), found in one pass. */
  function bracketsOf(s: string, code: ReturnType<typeof codeOf>): Map<number, number> {
    const ends = new Map<number, number>();
    const open: number[] = [];
    for (let j = 0; j < s.length; j++) {
      const c = s[j];
      if (c === "\\") j++;
      else if (c === "`") {
        const { ticks, end } = code(j);
        j = end ?? ticks;
      } else if (c === "[") open.push(j);
      else if (c === "]" && open.length) ends.set(open.pop()!, j);
    }
    return ends;
  }

  /** The (address "title") after a link's text: the address, and where it ends. */
  function destination(text: string, i: number): { dest: string; end: number } | undefined {
    if (text[i] !== "(") return undefined;
    const stop = Math.min(text.length, i + MAX_ADDRESS);
    let j = i + 1;
    while (j < stop && text.charCodeAt(j) <= 32) j++;
    const from = j;
    let dest: string;
    if (text[j] === "<") {
      const end = text.slice(0, stop).indexOf(">", j);
      if (end < 0) return undefined;
      dest = text.slice(j + 1, end);
      j = end + 1;
    } else {
      for (let depth = 0; j < stop; j++) {
        const c = text.charCodeAt(j);
        if (c <= 32) break;
        if (c === 92)
          j++; // a backslash and what it escapes
        else if (c === 40) {
          if (++depth > MAX_PARENS) return undefined;
        } else if (c === 41 && --depth < 0) break;
      }
      dest = text.slice(from, j).replace(/\\([!-/:-@[-`{-~])/g, "$1");
    }
    const space = () => {
      while (j < stop && /\s/.test(text[j]!)) j++;
    };
    space();
    if (text[j] === '"' || text[j] === "'") {
      j = text.slice(0, stop).indexOf(text[j]!, j + 1) + 1;
      if (!j) return undefined;
      space();
    }
    return j < stop && text[j] === ")" ? { dest, end: j + 1 } : undefined;
  }

  /** An address as it stands in a sentence, without the marks after it that are the sentence's own. */
  function bareUrl(url: string): string {
    let open = 0;
    for (const c of url) open += c === "(" ? 1 : c === ")" ? -1 : 0;
    let end = url.length;
    for (; end > 0; end--) {
      const c = url[end - 1]!;
      if (c === ")" && open < 0) open++;
      else if (!".,:;!?'*".includes(c)) break;
    }
    return url.slice(0, end);
  }

  // --- Text within a line ---

  function inline(s: string, depth = 0): string {
    if (depth > MAX_DEPTH) return escapeHtml(s);
    let out = "";
    let text = "";
    const flush = () => {
      out += escapeHtml(text);
      text = "";
    };
    /** Marks that end nowhere up to a place: not looked for again before it. */
    const openUntil = new Map<string, number>();
    const code = codeOf(s);
    let brackets: Map<number, number> | undefined;
    const emphasis = (i: number, mark: string): number => {
      const single = mark.length === 1;
      const byWord = mark[0] === "_" || single; // snake_case and 2*3*4 are not emphasis
      if (i < (openUntil.get(mark) ?? -1)) return -1;
      if (/\s/.test(s[i + mark.length] ?? " ") || (byWord && WORD.test(s[i - 1] ?? ""))) return -1;
      for (let j = i + mark.length; j < s.length; j++) {
        const c = s[j]!;
        if (c === "\\") j++;
        else if (c === "`") {
          const { ticks, end } = code(j);
          j = end ?? ticks;
        } else if (single && c === "\n") {
          openUntil.set(mark, j);
          return -1;
        } else if (c === mark[0] && s.startsWith(mark, j)) {
          let run = mark.length;
          while (s[j + run] === mark[0]) run++;
          if (single && run > 1) {
            j += run - 1; // ** within *…*
            continue;
          }
          const at = j + run - mark.length; // ***x***: the last two end the bold
          if (j > i + mark.length && !/\s/.test(s[j - 1]!) && !(byWord && WORD.test(s[at + mark.length] ?? "")))
            return at;
          j += run - 1;
        }
      }
      openUntil.set(mark, s.length);
      return -1;
    };
    for (let i = 0; i < s.length; ) {
      const c = s[i]!;
      if (c === "\\" && PUNCTUATION.test(s[i + 1] ?? "")) {
        text += s[i + 1];
        i += 2;
        continue;
      }
      if (c === "\n") {
        flush();
        out += "<br>";
        i++;
        continue;
      }
      if (c === "`") {
        const { ticks, end } = code(i);
        if (end === undefined) text += s.slice(i, ticks + 1);
        else {
          // One space on each side is there to part the code from its marks.
          const inside = s.slice(ticks + 1, end - (ticks - i)).replace(/\n/g, " ");
          flush();
          out += `<code>${escapeHtml(inside.length > 2 && inside[0] === " " && inside.at(-1) === " " && inside.trim() ? inside.slice(1, -1) : inside)}</code>`;
        }
        i = (end ?? ticks) + 1;
        continue;
      }
      if (c === "[" || (c === "!" && s[i + 1] === "[")) {
        const image = c === "!";
        const open = image ? i + 1 : i;
        const close = (brackets ??= bracketsOf(s, code)).get(open);
        const to = close === undefined ? undefined : destination(s, close + 1);
        if (close !== undefined && to) {
          const label = s.slice(open + 1, close);
          const file =
            image && /^(?:https?:\/\/[^/]+)?(\/issues\/files\/[0-9a-f]{64}\.(?:png|jpe?g|webp|gif))$/.exec(to.dest);
          const own = file && target(to.dest)?.own ? file[1]! : undefined;
          flush();
          if (own)
            out += `<a class="picture" href="${own}" target="_blank" rel="noopener"><img src="${own}" alt="${escapeHtml(label)}" loading="lazy"></a>`;
          else if (!target(to.dest)) out += inline(label || to.dest, depth + 1);
          else
            out += anchor(
              to.dest,
              !label || label === to.dest ? undefined : image ? `${escapeHtml(label)} ↗` : inline(label, depth + 1),
            );
          i = to.end;
          continue;
        }
      }
      if (c === "<") {
        BREAK.lastIndex = ANGLE_URL.lastIndex = i;
        const br = BREAK.exec(s);
        if (br) {
          flush();
          out += "<br>";
          i += br[0].length;
          continue;
        }
        const url = ANGLE_URL.exec(s);
        const link =
          url && anchor(url[1]!.includes("://") || /^mailto:/i.test(url[1]!) ? url[1]! : `mailto:${url[1]}`, undefined);
        if (link) {
          flush();
          out += link;
          i += url[0].length;
          continue;
        }
      }
      if (c === "&") {
        ENTITY.lastIndex = i;
        const e = ENTITY.exec(s);
        if (e) {
          text += ENTITIES[e[1]!];
          i += e[0].length;
          continue;
        }
      }
      if ((c === "h" || c === "H") && !WORD.test(s[i - 1] ?? "")) {
        BARE_URL.lastIndex = i;
        let url = BARE_URL.exec(s)?.[0];
        if (url) {
          url = bareUrl(url);
          const link = anchor(url, undefined);
          if (link) {
            flush();
            out += link;
          } else text += url;
          i += url.length;
          continue;
        }
      }
      if (c === "*" || c === "_" || c === "~") {
        const mark = s[i + 1] === c ? c + c : c;
        const end = mark === "~" ? -1 : emphasis(i, mark);
        if (end > 0) {
          const tag = c === "~" ? "del" : mark.length === 2 ? "strong" : "em";
          flush();
          out += `<${tag}>${inline(s.slice(i + mark.length, end), depth + 1)}</${tag}>`;
          i = end + mark.length;
          continue;
        }
        text += mark;
        i += mark.length;
        continue;
      }
      if (c >= "A" && c <= "Z" && o.issue && !/[A-Za-z0-9_/-]/.test(s[i - 1] ?? "")) {
        KEY.lastIndex = i;
        const key = KEY.exec(s)?.[0];
        const link = key && issueLink(key);
        if (link) {
          flush();
          out += link;
          i += key.length;
          continue;
        }
      }
      text += c;
      i++;
    }
    flush();
    return out;
  }

  // --- Blocks ---

  const cells = (l: string) =>
    l
      .trim()
      .replace(/^\|/, "")
      .replace(/(?<!\\)\|$/, "")
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replace(/\\\|/g, "|"));
  const isTable = (lines: string[], i: number) =>
    lines[i]!.includes("|") &&
    /^[\s|:-]+$/.test(lines[i + 1] ?? "") &&
    cells(lines[i + 1]!).every((c) => DIVIDER.test(c)) &&
    cells(lines[i + 1]!).length === cells(lines[i]!).length;
  /** Whether something other than a paragraph begins at a line. */
  const starts = (lines: string[], i: number) => {
    const l = lines[i]!;
    return (
      (/^\s*[`~#\-*_>+\d<]/.test(l) &&
        (FENCE.test(l) ||
          HEADING.test(l) ||
          RULE.test(l) ||
          QUOTE.test(l) ||
          LIST.test(l) ||
          FOLD.test(l) ||
          FOLD_END.test(l) ||
          detailsOf(l) !== undefined ||
          DETAILS_END.test(l))) ||
      isTable(lines, i)
    );
  };

  function list(lines: string[], from: number, depth: number): [string, number] {
    let i = from;
    const first = LIST.exec(lines[i]!)!;
    const indent = first[1]!.length;
    const ordered = /\d/.test(first[2]!);
    const start = ordered ? parseInt(first[2]!, 10) : 1;
    const items: string[][] = [];
    let col = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      const m = LIST.exec(line);
      if (m && m[1]!.length === indent && /\d/.test(m[2]!) === ordered && !RULE.test(line)) {
        items.push([m[3]!]);
        col = indent + m[2]!.length + 1;
        i++;
        continue;
      }
      if (!line.trim()) {
        let j = i + 1;
        while (j < lines.length && !lines[j]!.trim()) j++;
        const next = j < lines.length ? LIST.exec(lines[j]!) : null;
        if (
          j < lines.length &&
          (lines[j]!.search(/\S/) > indent || (next && next[1]!.length === indent && /\d/.test(next[2]!) === ordered))
        ) {
          for (; i < j; i++) items[items.length - 1]!.push("");
          continue;
        }
        break;
      }
      const lead = line.search(/\S/);
      if (lead <= indent) break;
      items[items.length - 1]!.push(line.slice(Math.min(lead, col)));
      i++;
    }
    const lis = items.map(([head = "", ...rest]) => {
      const task = /^\[([ xX])\]\s+(?:\u0001(\d+)\u0001)?/.exec(head);
      const done = !!task && task[1] !== " ";
      const box = task
        ? `<input type="checkbox"${done ? " checked" : ""}${o.boxes && task[2] !== undefined ? ` data-box="${task[2]}" data-text="${escapeHtml(boxTexts.get(Number(task[2])) ?? "")}"` : " disabled"}> `
        : "";
      const own = task ? head.slice(task[0].length) : head;
      while (rest.length && !rest[rest.length - 1]!.trim()) rest.pop();
      const content = rest.length ? blocks([own, ...rest], depth + 1) : inline(own);
      return `<li${task ? ` class="task${done ? " done" : ""}"` : ""}>${box}${content}</li>`;
    });
    const tag = ordered ? "ol" : "ul";
    return [`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ""}>${lis.join("")}</${tag}>`, i];
  }

  /** The lines of a part that folds, up to the one that ends it, and the line after that. */
  function folded(lines: string[], from: number, opens: (l: string) => boolean, end: RegExp): [string[], number] {
    let depth = 1;
    for (let i = from; i < lines.length; i++) {
      if (end.test(lines[i]!) && --depth === 0) return [lines.slice(from, i), i + 1];
      if (opens(lines[i]!)) depth++;
    }
    return [lines.slice(from), lines.length];
  }

  function blocks(lines: string[], depth = 0): string {
    if (depth > MAX_NESTING) return escapeHtml(lines.join("\n"));
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      if (!line.trim()) {
        i++;
        continue;
      }
      let m = FENCE.exec(line);
      if (m) {
        const lead = m[1]!.length;
        const marks = m[2]!;
        const lang = /\S+/.exec(m[3]!)?.[0];
        const ends = (l: string) => {
          const end = FENCE_END.exec(l)?.[1];
          return !!end && end[0] === marks[0] && end.length >= marks.length;
        };
        const code: string[] = [];
        for (i++; i < lines.length && !ends(lines[i]!); i++)
          code.push(lines[i]!.slice(Math.min(lead, /^ */.exec(lines[i]!)![0].length)));
        i++;
        out.push(
          `<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}><code>${escapeHtml(code.join("\n"))}</code></pre>`,
        );
        continue;
      }
      if ((m = HEADING.exec(line))) {
        const level = Math.min(6, m[1]!.length + 1); // the page's own title is the h1
        out.push(`<h${level}>${inline(headingText(m[2]!))}</h${level}>`);
        i++;
        continue;
      }
      if (RULE.test(line)) {
        out.push("<hr>");
        i++;
        continue;
      }
      if (QUOTE.test(line)) {
        const inner: string[] = [];
        while (i < lines.length && QUOTE.test(lines[i]!)) inner.push(lines[i++]!.replace(/^\s{0,3}> ?/, ""));
        out.push(`<blockquote>${blocks(inner, depth + 1)}</blockquote>`);
        continue;
      }
      if ((m = FOLD.exec(line))) {
        const [inner, next] = folded(lines, i + 1, (l) => FOLD.test(l), FOLD_END);
        out.push(`<details><summary>${inline(m[1]!.trimEnd())}</summary>${blocks(inner, depth + 1)}</details>`);
        i = next;
        continue;
      }
      let summary = detailsOf(line);
      if (summary !== undefined) {
        const [inner, next] = folded(lines, i + 1, (l) => detailsOf(l) !== undefined, DETAILS_END);
        const at = summary ? -1 : inner.findIndex((l) => l.trim());
        const later = summaryOf(inner[at] ?? "");
        if (later !== undefined) {
          summary = later;
          inner.splice(at, 1);
        }
        out.push(`<details><summary>${inline(summary || "…")}</summary>${blocks(inner, depth + 1)}</details>`);
        i = next;
        continue;
      }
      if (FOLD_END.test(line) || DETAILS_END.test(line)) {
        i++; // an end without a beginning
        continue;
      }
      if (isTable(lines, i)) {
        const head = cells(line);
        const align = cells(lines[i + 1]!).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : ""));
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i]!.trim() && lines[i]!.includes("|")) rows.push(cells(lines[i++]!));
        const cell = (tag: string, c: string, k: number) =>
          `<${tag}${align[k] ? ` class="${align[k]}"` : ""}>${inline(c)}</${tag}>`;
        // One cell stands for all that a row leaves out: many short rows under a wide head stay short.
        const rest = (n: number) => (n > 0 ? `<td${n > 1 ? ` colspan="${n}"` : ""}></td>` : "");
        out.push(
          `<div class="table"><table><thead><tr>${head.map((c, k) => cell("th", c, k)).join("")}</tr></thead><tbody>${rows
            .map(
              (r) =>
                `<tr>${r
                  .slice(0, head.length)
                  .map((c, k) => cell("td", c, k))
                  .join("")}${rest(head.length - r.length)}</tr>`,
            )
            .join("")}</tbody></table></div>`,
        );
        continue;
      }
      if (LIST.test(line)) {
        const [html, next] = list(lines, i, depth);
        out.push(html);
        i = next;
        continue;
      }
      const para: string[] = [];
      while (i < lines.length && lines[i]!.trim() && (!para.length || !starts(lines, i)))
        para.push(lines[i++]!.trim().replace(/\\$/, ""));
      out.push(`<p>${inline(para.join("\n"))}</p>`);
    }
    return out.join("");
  }

  const lines = md
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000\u0001]/g, "")
    .split("\n");
  // Each box carries its line in the text through the nesting, so that ticking it changes that line.
  if (o.boxes) {
    for (const b of taskBoxes(lines.join("\n"))) {
      lines[b.line] = lines[b.line]!.replace(/(\[[ xX]\]\s+)/, `$1\u0001${b.line}\u0001`);
      boxTexts.set(b.line, b.text);
    }
  }
  return blocks(lines).replace(/\u0001\d*\u0001?/g, "");
}

/** The first line of a text that says something, without its marks, after the heading it stands under: for a list. */
export function firstLine(md: string, max = 160): string {
  const cut = (t: string) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
  let heading = "";
  for (const l of md.split("\n")) {
    if (!l.trim()) continue;
    const t = l
      .trim()
      .slice(0, max * 4)
      .replace(/^\s*(?:#{1,6}|>|[-*+]|\d{1,9}[.)]|\+\+\+)\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\\([!-/:-@[-`{-~])/g, "$1")
      .replace(/(\*\*|__|~~|`)/g, "")
      .trim();
    if (!t || /^[-|:\s`~+]+$/.test(t)) continue;
    if (/^\s{0,3}#{1,6}\s/.test(l)) heading = t;
    else return cut(heading ? `${heading}${/[:：.。!！?？]$/.test(heading) ? "" : ":"} ${t}` : t);
  }
  return cut(heading);
}
