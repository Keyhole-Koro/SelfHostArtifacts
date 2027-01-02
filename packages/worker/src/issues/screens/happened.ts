import { type IssueState, PRIORITY_NAMES } from "@codesk/shared";
import { html, type Piece } from "../../ui/html.ts";
import { inLanguages, type Lang } from "../../ui/lang.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import type { Happening } from "../history.ts";

/** What a line of the history keeps about what happened (see Happening). */
export type Detail = Readonly<Record<string, unknown>>;

/** Draws what a line of the history names: an issue by its key, or an address, with the title that it had then. */
export type Naming = (target: string, title?: string) => Piece;

/** What was done, to be read after the name of who did it. An issue's first line has none: its head says who made it. */
type Did = Record<Exclude<Happening, "created">, (detail: Detail, naming: Naming) => Piece>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text) : []);
const joined = (said: readonly Piece[], between: string): Piece =>
  said.filter(Boolean).map((one, i) => (i ? [between, one] : one));

const quoted = (those: readonly string[]): string => those.map((one) => `“${one}”`).join(", ");
const quotedJa = (those: readonly string[]): string => those.map((one) => `「${one}」`).join("");

const stateIn = (lang: Lang, value: unknown): string =>
  KIND_WORDS[lang].states[text(value) as IssueState] ?? text(value);
const priorityIn = (lang: Lang, value: unknown): string =>
  KIND_WORDS[lang].priorities[PRIORITY_NAMES[Number(value)] ?? "none"];
/** "Linear", where it was kept before. */
const place = (value: unknown): string => text(value).replace(/^./, (first) => first.toUpperCase());
const howFar = (of: unknown): readonly [done: number, all: number] | undefined =>
  Array.isArray(of) ? [Number(of[0]), Number(of[1])] : undefined;

const DID = inLanguages<Did>({
  en: {
    imported: ({ from }) => `brought it from ${place(from)}`,
    title: ({ from }) => `renamed it from ${quoted([text(from)])}`,
    body: () => "rewrote the description",
    boxes({ done, cleared, of }) {
      const [ticked, unticked, far] = [texts(done), texts(cleared), howFar(of)];
      const said = [ticked.length && `ticked ${quoted(ticked)}`, unticked.length && `cleared ${quoted(unticked)}`];
      return [joined(said, " and "), far && ` (${far[0]} of ${far[1]})`];
    },
    state: ({ to, by }, naming) => [`moved it to ${stateIn("en", to)}`, !!by && [" (", naming(text(by)), ")"]],
    priority: ({ to }) => (to ? `set its priority to ${priorityIn("en", to).toLowerCase()}` : "took its priority off"),
    labels({ added, removed }) {
      const [on, off] = [texts(added), texts(removed)];
      return joined([on.length && `labeled it ${quoted(on)}`, off.length && `took ${quoted(off)} off`], " and ");
    },
    parent: ({ from, to }, naming) =>
      to ? ["made it a part of ", naming(text(to))] : ["took it out of ", naming(text(from))],
    milestone: ({ from, to }) => (to ? `put it in ${quoted([text(to)])}` : `took it out of ${quoted([text(from)])}`),
    branch: ({ to }) => html`works on it on <code>${text(to)}</code>`,
    link({ issue, kind }, naming) {
      const other = naming(text(issue));
      if (kind === "blocks") return ["noted that it blocks ", other];
      if (kind === "blocked_by") return ["noted that ", other, " blocks it"];
      if (kind === "duplicate_of") return ["marked it as a duplicate of ", other];
      if (kind === "duplicate") return ["marked ", other, " as a duplicate of it"];
      return ["linked it with ", other];
    },
    unlink: ({ issue }, naming) => ["unlinked it from ", naming(text(issue))],
    ref: ({ url, title }, naming) => ["linked ", naming(text(url), text(title))],
    unref: ({ url, title }, naming) => ["took off the link to ", naming(text(url), text(title))],
    pull({ url, state }, naming) {
      const did = { draft: "drafted", open: "opened", merged: "merged", closed: "closed" }[text(state)] ?? "changed";
      return [`${did} `, naming(text(url))];
    },
    commit: ({ url, title }, naming) => ["pushed ", naming(text(url), text(title))],
    comment_deleted: ({ author }) => `deleted a comment${author ? ` of ${text(author)}` : ""}`,
    unanswered: ({ author }) => `took back an answer${author ? ` of ${text(author)}` : ""}`,
    waiting: () => "put it on the owner’s list",
    settled: () => "found that there is nothing to decide",
    left_to_owner: () => "left the question to the owner",
    reviewed: () => "reviewed it",
    unreviewed: ({ why }) => (why ? "so it has to be reviewed again" : "took back that it is reviewed"),
    taken: () => "took it up, as it was reviewed",
    receiver: ({ to }) => (to ? `had ${text(to)} receive it` : "had the owner receive it"),
    accepted: () => "received it",
    unaccepted: ({ url }, naming) =>
      url ? ["pushed to ", naming(text(url)), ", so it has to be looked at again"] : "took back that they received it",
    returned: () => "gave it back",
    tries({ added, removed }) {
      const [on, off] = [texts(added), texts(removed)];
      return joined(
        [on.length && `named what there is to try: ${quoted(on)}`, off.length && `left out ${quoted(off)} to try`],
        " and ",
      );
    },
    tried: ({ title, result }) => `tried ${quoted([text(title)])}: it is ${result === "good" ? "right" : "not right"}`,
    untried: ({ title }) => `took back how ${quoted([text(title)])} was`,
    sprint({ from, to, now }) {
      if (!to) return `took it out of sprint ${from}`;
      if (now) return `had it done now, in sprint ${to}`;
      return from ? `took it along into sprint ${to}` : `put it in sprint ${to}`;
    },
    put_by: () => "put it by for the next sprint",
    doer: ({ to }) => (to ? `had ${text(to)} do it` : "had an agent do it"),
  },
  ja: {
    imported: ({ from }) => `${place(from)}から取り込み`,
    title: ({ from }) => `タイトルを変更（前は${quotedJa([text(from)])}）`,
    body: () => "説明を書き直し",
    boxes({ done, cleared, of }) {
      const [ticked, unticked, far] = [texts(done), texts(cleared), howFar(of)];
      const said = [
        ticked.length && `${quotedJa(ticked)}をチェック`,
        unticked.length && `${quotedJa(unticked)}のチェックを解除`,
      ];
      return [joined(said, "、"), far && `（${far[0]}/${far[1]}）`];
    },
    state: ({ to, by }, naming) => [`${quotedJa([stateIn("ja", to)])}に変更`, !!by && ["（", naming(text(by)), "）"]],
    priority: ({ to }) => (to ? `優先度を${quotedJa([priorityIn("ja", to)])}に変更` : "優先度を解除"),
    labels({ added, removed }) {
      const [on, off] = [texts(added), texts(removed)];
      return joined([on.length && `ラベル${quotedJa(on)}を追加`, off.length && `ラベル${quotedJa(off)}を解除`], "、");
    },
    parent: ({ from, to }, naming) =>
      to ? [naming(text(to)), "の内訳に追加"] : [naming(text(from)), "の内訳から除外"],
    milestone: ({ to }) => (to ? `マイルストーンを${quotedJa([text(to)])}に変更` : "マイルストーンを解除"),
    branch: ({ to }) => html`ブランチ<code>${text(to)}</code>を設定`,
    link({ issue, kind }, naming) {
      const other = naming(text(issue));
      if (kind === "blocks") return [other, "を「この課題を待つ課題」に追加"];
      if (kind === "blocked_by") return [other, "を「先にする課題」に追加"];
      if (kind === "duplicate_of") return [other, "の重複に指定"];
      if (kind === "duplicate") return [other, "をこの課題の重複に指定"];
      return [other, "を「関連する課題」に追加"];
    },
    unlink: ({ issue }, naming) => [naming(text(issue)), "とのつながりを解除"],
    ref: ({ url, title }, naming) => [naming(text(url), text(title)), "へのリンクを追加"],
    unref: ({ url, title }, naming) => [naming(text(url), text(title)), "へのリンクを削除"],
    pull({ url, state }, naming) {
      const did = { draft: "を下書きで作成", open: "を作成", merged: "をマージ", closed: "を取り下げ" }[text(state)];
      return [naming(text(url)), did ?? "を変更"];
    },
    commit: ({ url, title }, naming) => [naming(text(url), text(title)), "をpush"],
    comment_deleted: ({ author }) => `${author ? `${text(author)}の` : ""}コメントを削除`,
    unanswered: ({ author }) => `${author ? `${text(author)}の` : ""}答えを取り消し`,
    waiting: () => "判断待ちに変更",
    settled: () => "判断不要に変更",
    left_to_owner: () => "質問をオーナーに回送",
    reviewed: () => "レビュー済みに変更",
    unreviewed: ({ why }) => (why ? "レビュー済みを解除" : "レビュー済みを取り消し"),
    taken: () => "レビュー済みの課題として着手",
    receiver: ({ to }) => `受け取る人を${to ? text(to) : "オーナー"}に変更`,
    accepted: () => "受け取り",
    unaccepted: ({ url }, naming) =>
      url ? [naming(text(url)), "にpushしたため、確かめ直しに変更"] : "受け取りを取り消し",
    returned: () => "戻し",
    tries({ added, removed }) {
      const [on, off] = [texts(added), texts(removed)];
      return joined(
        [on.length && `試すことに${quotedJa(on)}を追加`, off.length && `試すことから${quotedJa(off)}を除外`],
        "、",
      );
    },
    tried: ({ title, result }) =>
      `${quotedJa([text(title)])}を試し、${quotedJa([result === "good" ? "よい" : "おかしい"])}と回答`,
    untried: ({ title }) => `${quotedJa([text(title)])}の答えを取り消し`,
    sprint({ from, to, now }) {
      if (!to) return `スプリント${from}から除外`;
      if (now) return `スプリント${to}の先頭に追加`;
      return from ? `スプリント${to}へ繰り越し` : `スプリント${to}に追加`;
    },
    put_by: () => "次のスプリントの候補に追加",
    doer: ({ to }) => `やる人を${to ? text(to) : "エージェント"}に変更`,
  },
});

/** What happened, in words that follow the name of who did it. A newer version of the site may know of more than this. */
export function happened(kind: string, detail: Detail, naming: Naming, lang: Lang): Piece {
  const did = DID[lang];
  return Object.hasOwn(did, kind) ? did[kind as keyof Did](detail, naming) : { en: "changed it", ja: "変更" }[lang];
}

/** All that one did at the same moment, as one sentence. */
export const together = (who: string, did: readonly Piece[], lang: Lang): Piece =>
  lang === "ja" ? [`${who}が`, joined(did, "、")] : [`${who} `, joined(did, ", ")];
