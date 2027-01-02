/** What a pull request changes (diffs.ts), as it is drawn: in the place of an issue, and where that is received. */
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { inLanguages, type Lang } from "../ui/lang.ts";
import { title } from "../ui/parts.ts";
import { addressWith, type Screen } from "../ui/screen.ts";
import {
  type ChangedFile,
  type Diff,
  isReadable,
  PAGE_FILES,
  type Passage,
  type PullRef,
  passagesOf,
  type WhyNot,
} from "./diffs.ts";
import { pullState, shortAddress } from "./pieces.ts";

export const DIFF_WORDS = inLanguages({
  en: {
    diff: "Changes",
    files: (n: number) => `${n} file${n === 1 ? "" : "s"}`,
    lines: (n: number) => `Show ${n} line${n === 1 ? "" : "s"}`,
    is: { added: "New", removed: "Deleted", renamed: "Moved", modified: "" },
    from: (path: string) => `was ${path}`,
    pulls: "Pull requests",
    onGitHub: "On GitHub",
    all: "All files",
    range: (from: number, to: number, all: number) => `${from}–${to} of ${all}`,
    before: "The files before these",
    after: "The next files",
    bare: "No line break at the end of the file",
    nothing: "It changes no files.",
    without: {
      secret: "It may hold a secret, so it is not shown.",
      moved: "Only its place is another one.",
      no_text: "There is no text in it to show.",
      too_long: "It is so long that GitHub leaves it out.",
    },
    why: {
      no_token: "This site has no token yet with which it could read on GitHub.",
      bad_token: "GitHub does not take the token of this site any more. It needs a new one.",
      not_open: "The token of this site does not open this pull request.",
      too_often: "GitHub was asked too often. Try again in a while.",
      too_much: "These files are too much to show here.",
      no_answer: "GitHub does not answer. Try again in a moment.",
    },
  },
  ja: {
    diff: "差分",
    files: (n) => `${n}ファイル`,
    lines: (n) => `${n}行を見る`,
    is: { added: "新規", removed: "削除", renamed: "移動", modified: "" },
    from: (path) => `前は ${path}`,
    pulls: "PR",
    onGitHub: "GitHubで見る",
    all: "全部のファイル",
    range: (from, to, all) => `${from}–${to} / ${all}`,
    before: "前のファイル",
    after: "次のファイル",
    bare: "ファイルの最後に改行なし",
    nothing: "変わるファイルはありません。",
    without: {
      secret: "秘密が入っているかもしれないので、出しません。",
      moved: "場所が変わっただけです。",
      no_text: "文字ではないので、ここには出せません。",
      too_long: "長すぎて、GitHubも差分を返しません。",
    },
    why: {
      no_token: "GitHubを読むためのトークンが、このサイトにまだありません。",
      bad_token: "GitHubを読むためのトークンが切れています。新しいものに入れ替えてください。",
      not_open: "このサイトのトークンでは、このPRを読めません。",
      too_often: "GitHubに聞いた回数が多すぎました。しばらくしてから、開き直してください。",
      too_much: "ここに出すには、量が多すぎます。",
      no_answer: "GitHubから返事がありません。少し待って、開き直してください。",
    },
  },
});

// --- The way there ---

/** Only the owner, signed in with a passkey, sees the code of their repositories here, and that there is a way to it. */
export const seesDiffs = ({ viewer }: Pick<Screen, "viewer">): boolean =>
  viewer.role === "root" && viewer.sessionKind === "full";

/** The name of a pull request in an address: "app-251". */
const nameOf = ({ url }: Pick<PullRef, "url">): string => shortAddress(url).replace("#", "-").toLowerCase();

/** What an address says of the pull request whose changes are shown there, and of what one sees of them. */
export const NO_DIFF = { diff: null, page: null, file: null } as const;
/** The same address without them. */
export const withoutDiff = ({ url }: Pick<Screen, "url">): string => addressWith(url, NO_DIFF);

/** The pull request whose changes the address asks for, if it belongs to the issue and the reader may see them. */
export function pullAsked<Ref extends PullRef>(screen: Pick<Screen, "viewer" | "url">, pulls: readonly Ref[]) {
  const name = screen.url.searchParams.get("diff");
  return name && seesDiffs(screen) ? pulls.find((pull) => isReadable(pull) && nameOf(pull) === name) : undefined;
}
export const pageAsked = ({ url }: Pick<Screen, "url">): number =>
  Math.min(Math.max(Math.trunc(Number(url.searchParams.get("page"))) || 1, 1), 100);

/** How much it is, as it stands in a line. The signs are those of a diff. */
const howMuch = ({ additions, deletions }: { additions: number | null; deletions: number | null }): Piece => {
  const all = [
    !!additions && html`<span class="plus">+${additions}</span>`,
    !!deletions && html`<span>−${deletions}</span>`,
  ];
  return all.some(Boolean) && html`<span class="much">${all.map((one, n) => [n > 0 && " ", one])}</span>`;
};

/** The way from a pull request to what it changes, for whoever sees that. `at`: the address of the issue that it leaves. */
export function toDiff(pull: PullRef, screen: Screen, at: string): Piece {
  if (!seesDiffs(screen) || !isReadable(pull)) return null;
  const t = DIFF_WORDS[screen.lang];
  const says = pull.files === null ? t.diff : html`${t.files(pull.files)} ${howMuch(pull)}`;
  const name = `${t.diff}: ${shortAddress(pull.url)}`;
  const href = `${at}${at.includes("?") ? "&" : "?"}diff=${encodeURIComponent(nameOf(pull))}`;
  return html`<a class="btn to-diff" href="${href}" title="${name}">${says}</a>`;
}

// --- What it changes ---

/** What nobody wrote by hand, and nobody reads line by line. */
const DULL =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum|[^/]*\.lock)$|\.(?:snap|map|min\.(?:js|css))$/;
/** A file with more lines than this is opened by itself, and so are those for which the screen has no room any more. */
const LONG = 400;
const ROOM = 1000;
/** And what of a single line is shown. */
const LONG_LINE = 1000;

/** Which of them stand there with their lines. */
function openOnes(files: readonly ChangedFile[]): Set<ChangedFile> {
  const open = new Set<ChangedFile>();
  let room = ROOM;
  for (const file of files) {
    const lines = file.additions + file.deletions;
    if (!file.patch || file.is === "removed" || lines > LONG || DULL.test(file.path)) continue;
    // What stands around the lines takes room as well.
    room -= lines + 10;
    if (room < 0) break;
    open.add(file);
  }
  return open;
}

export interface DiffWays {
  /** All pull requests of the issue: one goes from each to the others. */
  pulls: readonly PullRef[];
  /** Above it all: the way back, where nothing else on the screen has one. */
  above?: Piece;
}

/** What the pull request changes, or why that cannot be shown. */
export function diffPart(screen: Screen, pull: PullRef, read: Diff | WhyNot, { pulls, above }: DiffWays): Html {
  const t = DIFF_WORDS[screen.lang];
  const isRead = typeof read !== "string";
  const known = isRead ? read : pull;
  const about = [
    shortAddress(pull.url),
    pullState(pull, screen.lang),
    known.files !== null && t.files(known.files),
    known.files !== null && howMuch(known),
    isRead && html`<code>${read.head.slice(0, 7)}</code>`,
  ];
  return html`<section class="block diff-of" data-block="diff">${above}${others(screen, pull, pulls)}<h2>${title(pull.title ?? shortAddress(pull.url))}</h2><p class="made">${about.map(
    (one) => one && html`<span>${one}</span>`,
  )}<a href="${pull.url}/files" target="_blank" rel="noopener noreferrer">${t.onGitHub}${icon("out", 16)}</a></p>${
    isRead ? changed(screen, read) : html`<p class="again">${title(t.why[read])}</p>`
  }</section>`;
}

/** A switch between them: each says its number, and its repository where there are several. */
function others(screen: Screen, pull: PullRef, pulls: readonly PullRef[]): Piece {
  const all = pulls.filter(isReadable);
  if (all.length < 2) return null;
  const names = all.map(({ url }) => shortAddress(url));
  const isOne = new Set(names.map((name) => name.split("#")[0])).size === 1;
  return html`<nav class="seg" aria-label="${DIFF_WORDS[screen.lang].pulls}">${all.map(
    (one, n) =>
      html`<a href="${addressWith(screen.url, { ...NO_DIFF, diff: nameOf(one) })}"${one.url === pull.url && html` aria-current="true"`}>${isOne ? names[n]!.replace(/^.*#/, "#") : names[n]}</a>`,
  )}</nav>`;
}

function changed(screen: Screen, { changed: files, files: count, page, pages }: Diff): Piece {
  const t = DIFF_WORDS[screen.lang];
  const { url } = screen;
  const asked = files.find(({ path }) => path === url.searchParams.get("file"));
  if (asked)
    return html`<p class="turn"><a class="more" href="${addressWith(url, { file: null })}" data-swap>${icon("back", 16)}${t.all}</a></p>${fileOf(screen, asked, 0, true)}`;
  if (!files.length) return html`<p class="empty">${t.nothing}</p>`;
  const open = openOnes(files);
  // One alone is what they have come for, however long it is.
  if (files.length === 1 && files[0]!.patch) open.add(files[0]!);
  const range = pages > 1 && t.range((page - 1) * PAGE_FILES + 1, (page - 1) * PAGE_FILES + files.length, count);
  return html`${files.length > 1 && list(screen, files, range)}${files.map((file, n) => fileOf(screen, file, n, open.has(file)))}${
    pages > 1 &&
    html`<nav class="turn">${page > 1 && html`<a class="btn" href="${addressWith(url, { page: page > 2 ? page - 1 : null })}">${icon("back", 18)}${t.before}</a>`}<span>${range}</span>${page < pages && html`<a class="btn" href="${addressWith(url, { page: page + 1 })}">${t.after}${icon("next", 18)}</a>`}</nav>`
  }`;
}

/** More names than this are folded: one has come for what is below them. */
const MANY = 8;

const list = ({ lang }: Screen, files: readonly ChangedFile[], range: string | false): Html =>
  html`<details class="fold list" data-key="files"${files.length <= MANY && html` open`}><summary>${range || DIFF_WORDS[lang].files(files.length)}${icon("down", 16)}</summary><div class="rows">${files.map(
    (file, n) => html`<a class="row" href="#f${n}">${nameOfFile(file, lang)}</a>`,
  )}</div></details>`;

/** Its name, with the folder that it is in, what became of it, and how much. */
function nameOfFile({ path, from, is, ...much }: ChangedFile, lang: Lang): Html {
  const end = path.lastIndexOf("/") + 1;
  const t = DIFF_WORDS[lang];
  return html`<span class="t path"><span>${path.slice(0, end)}</span><b>${path.slice(end)}</b>${from && html`<small>${t.from(from)}</small>`}</span>${t.is[is] && html`<span class="tag">${t.is[is]}</span>`}${howMuch(much)}`;
}

function fileOf({ lang, url }: Screen, file: ChangedFile, n: number, isOpen: boolean): Html {
  const t = DIFF_WORDS[lang];
  const name = nameOfFile(file, lang);
  if (isOpen && file.patch)
    return html`<details class="file" id="f${n}" data-key="${file.path}" open><summary>${name}${icon("down", 16)}</summary>${patchOf(file.patch, lang)}</details>`;
  const says = file.without
    ? html`<p class="soft">${title(t.without[file.without])}</p>`
    : html`<a class="more" href="${addressWith(url, { file: file.path })}">${t.lines(file.additions + file.deletions)}${icon("next", 16)}</a>`;
  return html`<div class="file" id="f${n}"><div class="named">${name}</div>${says}</div>`;
}

/** Its passages, one after the other. The style writes the number and the sign before each line, so they are not copied with it. */
function patchOf(patch: string, lang: Lang): Html {
  const passages = passagesOf(patch);
  const last = Math.max(...passages.map(({ lines }) => lines.at(-1)?.n ?? 0), 1);
  return html`<div class="patch" style="--digits:${String(last).length}">${passages.map((one, n) => passageOf(one, n, lang))}</div>`;
}

const passageOf = ({ in: where, lines, endsBare }: Passage, n: number, lang: Lang): Piece => [
  // At its beginning a file needs no mark that something was left out.
  (n > 0 || lines[0]?.n !== 1) && html`<div class="at">${where || "⋯"}</div>`,
  lines.map(({ is, n: number, text }) => {
    const shown = text.length > LONG_LINE ? `${text.slice(0, LONG_LINE)}…` : text;
    if (is === "comes") return html`<ins data-n="${number}">${shown}</ins>`;
    if (is === "goes") return html`<del data-n="${number}">${shown}</del>`;
    return html`<p data-n="${number}">${shown}</p>`;
  }),
  endsBare && html`<div class="at">${DIFF_WORDS[lang].bare}</div>`,
];
