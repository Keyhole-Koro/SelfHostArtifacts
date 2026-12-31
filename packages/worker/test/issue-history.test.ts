/** The words for what happened to an issue: each kind in both languages, as it stands after the name of who did it. */
import { describe, expect, it } from "@codesk/testing";
import { type Detail, happened, together } from "../src/issues/screens/happened.ts";
import type { Lang } from "../src/ui/lang.ts";

const PULL = "https://github.com/o/app/pull/7";
const say = (kind: string, detail: Detail, lang: Lang = "en"): string =>
  String([happened(kind, detail, (target, title) => `<${title ?? target}>`, lang)].flat(9).filter(Boolean).join(""));

const LINES: [kind: string, detail: Detail, en: string, ja: string][] = [
  ["imported", { from: "linear" }, "brought it from Linear", "Linearから取り込み"],
  ["title", { from: "Old", to: "New" }, "renamed it from “Old”", "タイトルを変更（前は「Old」）"],
  ["body", { was: "x" }, "rewrote the description", "説明を書き直し"],
  ["boxes", { done: ["a", "b"], of: [2, 5] }, "ticked “a”, “b” (2 of 5)", "「a」「b」をチェック（2/5）"],
  ["boxes", { done: ["a"], cleared: ["b"] }, "ticked “a” and cleared “b”", "「a」をチェック、「b」のチェックを解除"],
  ["state", { from: "todo", to: "done" }, "moved it to Done", "「完了」に変更"],
  ["state", { to: "in_review", by: PULL }, `moved it to In review (<${PULL}>)`, `「レビュー待ち」に変更（<${PULL}>）`],
  ["priority", { from: 0, to: 1 }, "set its priority to urgent", "優先度を「緊急」に変更"],
  ["priority", { from: 1, to: 0 }, "took its priority off", "優先度を解除"],
  [
    "labels",
    { added: ["A"], removed: ["B"] },
    "labeled it “A” and took “B” off",
    "ラベル「A」を追加、ラベル「B」を解除",
  ],
  ["parent", { from: null, to: "HAR-1" }, "made it a part of <HAR-1>", "<HAR-1>の内訳に追加"],
  ["parent", { from: "HAR-1", to: null }, "took it out of <HAR-1>", "<HAR-1>の内訳から除外"],
  ["milestone", { to: "Summer" }, "put it in “Summer”", "マイルストーンを「Summer」に変更"],
  ["milestone", { from: "Summer" }, "took it out of “Summer”", "マイルストーンを解除"],
  ["link", { issue: "HAR-2", kind: "blocks" }, "noted that it blocks <HAR-2>", "<HAR-2>を「この課題を待つ課題」に追加"],
  ["link", { issue: "HAR-2", kind: "blocked_by" }, "noted that <HAR-2> blocks it", "<HAR-2>を「先にする課題」に追加"],
  [
    "link",
    { issue: "HAR-2", kind: "duplicate" },
    "marked <HAR-2> as a duplicate of it",
    "<HAR-2>をこの課題の重複に指定",
  ],
  ["link", { issue: "HAR-2", kind: "duplicate_of" }, "marked it as a duplicate of <HAR-2>", "<HAR-2>の重複に指定"],
  ["link", { issue: "HAR-2", kind: "related" }, "linked it with <HAR-2>", "<HAR-2>を「関連する課題」に追加"],
  ["unlink", { issue: "HAR-2" }, "unlinked it from <HAR-2>", "<HAR-2>とのつながりを解除"],
  ["ref", { url: "https://a.example", title: "A" }, "linked <A>", "<A>へのリンクを追加"],
  ["unref", { url: "https://a.example", title: "A" }, "took off the link to <A>", "<A>へのリンクを削除"],
  ["pull", { url: PULL, state: "merged" }, `merged <${PULL}>`, `<${PULL}>をマージ`],
  ["pull", { url: PULL, state: "odd" }, `changed <${PULL}>`, `<${PULL}>を変更`],
  ["commit", { url: PULL, title: "Fix" }, "pushed <Fix>", "<Fix>をpush"],
  ["comment_deleted", { author: "Sam" }, "deleted a comment of Sam", "Samのコメントを削除"],
  ["comment_deleted", {}, "deleted a comment", "コメントを削除"],
  ["unanswered", { author: "Sam" }, "took back an answer of Sam", "Samの答えを取り消し"],
  ["unanswered", {}, "took back an answer", "答えを取り消し"],
  ["waiting", {}, "put it on the owner’s list", "判断待ちに変更"],
  ["settled", {}, "found that there is nothing to decide", "判断不要に変更"],
  ["left_to_owner", {}, "left the question to the owner", "質問をオーナーに回送"],
  ["reviewed", {}, "reviewed it", "レビュー済みに変更"],
  ["unreviewed", {}, "took back that it is reviewed", "レビュー済みを取り消し"],
  ["unreviewed", { why: "rewritten" }, "so it has to be reviewed again", "レビュー済みを解除"],
  ["taken", {}, "took it up, as it was reviewed", "レビュー済みの課題として着手"],
  ["receiver", { to: "Robin" }, "had Robin receive it", "受け取る人をRobinに変更"],
  ["receiver", { to: null }, "had the owner receive it", "受け取る人をオーナーに変更"],
  ["accepted", {}, "received it", "受け取り"],
  ["unaccepted", {}, "took back that they received it", "受け取りを取り消し"],
  [
    "unaccepted",
    { url: PULL },
    `pushed to <${PULL}>, so it has to be looked at again`,
    `<${PULL}>にpushしたため、確かめ直しに変更`,
  ],
  ["returned", {}, "gave it back", "戻し"],
  ["toString", {}, "changed it", "変更"],
];

describe("what happened to an issue", () => {
  it("is told in both languages, whatever it was", () => {
    for (const [kind, detail, en, ja] of LINES) {
      expect(say(kind, detail), kind).toBe(en);
      expect(say(kind, detail, "ja"), kind).toBe(ja);
    }
  });

  it("is told without words that are missing, where a line does not say all", () => {
    for (const kind of new Set(LINES.map(([kind]) => kind)))
      for (const lang of ["en", "ja"] as const) expect(say(kind, {}, lang), kind).not.toMatch(/undefined|null|NaN/);
  });

  it("is one sentence, where one did several things at once", () => {
    const did = (lang: Lang) => ["body", "priority"].map((kind) => happened(kind, { to: 2 }, (target) => target, lang));
    expect([together("Sam", did("en"), "en")].flat(9).join("")).toBe(
      "Sam rewrote the description, set its priority to high",
    );
    expect([together("Sam", did("ja"), "ja")].flat(9).join("")).toBe("Samが説明を書き直し、優先度を「高」に変更");
  });
});
