/**
 * Where somebody receives what was made for the issues of a project, one after the other (../receiving.ts): the list of
 * them at the left, and of the one that is open what the agent hands over, the way to look at it, and two buttons. What
 * was asked for stands below that. Once one is received or given back, the next one is there.
 */
import { issueRef } from "@codesk/shared";
import { Hono } from "hono";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { all } from "../../core/sql.ts";
import { type Around, around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { reviewAddress } from "../../fronts/scene.ts";
import { FRONT_WORDS } from "../../fronts/words.ts";
import { comment, onlyLooks } from "../../ui/comment.ts";
import type { DockPlace } from "../../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { inLanguages } from "../../ui/lang.ts";
import { count, form, more, row, stateSign, time, title, toast } from "../../ui/parts.ts";
import { part, toPage } from "../../ui/pieces.ts";
import { addressAfter, justDone, type Screen } from "../../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../../ui/words.ts";
import { answers, folded } from "../asked.ts";
import { type CommentBy, wholeIssue } from "../detail.ts";
import { diffPart, NO_DIFF, pageAsked, pullAsked, seesDiffs, toDiff, withoutDiff } from "../diff-part.ts";
import { readAhead, readDiff } from "../diffs.ts";
import { findIssue } from "../issues.ts";
import { checkedLine, headOf, pullRow, urgency } from "../pieces.ts";
import { isOnItsWay } from "../pulls.ts";
import { isAskedHere, isReceived, receives } from "../receive-part.ts";
import { type ToReceive, toReceiveQuery } from "../receiving.ts";
import type { IssueRow } from "../rows.ts";
import { notRight, saysTried, tryPart } from "../try-part.ts";
import { facts } from "./facts.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import { type Shown, type ShownRows, shownFrom, shownQueries } from "./shown.ts";
import { ISSUE_SCRIPT, writer } from "./writer.ts";

const WORDS = inLanguages({
  en: {
    yours: "For you to receive",
    others: "For others to receive",
    merging: "Received, to be merged",
    nothing: "Nothing waits for you to receive it.",
    gone: (key: string) => `${key} is not in review any more.`,
    goOn: "Go on with the next one",
    of: (n: number, all: number) => `${n} of ${all}`,
    previous: "Previous",
    next: "Next",
    since: (when: Html) => html`in review since ${when}`,
    pushed: "Something was pushed after you had received it. Look at it once more.",
    noReport: "The agent has not said what there is to look at.",
    lastWords: "The last comment of an agent",
    after: "Said since then",
    look: "To look at",
    toReport: "Back to the report",
    asked: "What was asked for",
    whole: "Everything about it",
    done: "Once you receive it, the issue is done.",
    merge: "Once you receive it, its pull requests can be merged. The issue is done with that.",
    accept: "Receive",
    giveBack: "Give back",
    wrong: (n: number) =>
      `Given back, work goes on with ${n === 1 ? "the one thing that is" : `the ${n} things that are`} not right.`,
    leftToTry: (n: number) => `${n} to try`,
    why: "What is to be different?",
    doMyself: "I receive it",
    received: (key: string) => `${key} is received`,
    returned: (key: string) => `${key} is given back`,
  },
  ja: {
    yours: "あなたが受け取る",
    others: "ほかの人が受け取る",
    merging: "マージ待ち",
    nothing: "受け取るものは、いまはありません。",
    gone: (key) => `${key}は、もうレビュー待ちではありません。`,
    goOn: "次を見る",
    of: (n, all) => `${n}/${all}件`,
    previous: "前",
    next: "次",
    since: (when) => html`${when}からレビュー待ち`,
    pushed: "受け取ったあとに、PRへpushがありました。もう一度確かめてください。",
    noReport: "エージェントからの報告は、まだありません。",
    lastWords: "エージェントの最後のコメント",
    after: "そのあとのコメント",
    look: "見るもの",
    toReport: "報告に戻る",
    asked: "頼んだこと",
    whole: "この課題のすべて",
    done: "受け取ると、この課題は完了になります。",
    merge: "受け取ると、PRをマージできるようになります。マージされると、課題は完了です。",
    accept: "受け取る",
    giveBack: "戻す",
    wrong: (n) => `戻すと、おかしい${n}件を直してもらえます。`,
    leftToTry: (n) => `試すこと ${n}`,
    why: "どこをどう直してほしいですか？",
    doMyself: "自分が受け取る",
    received: (key) => `${key}を受け取りました`,
    returned: (key) => `${key}を戻しました`,
  },
});

export const receiveScreen = new Hono<AppEnv>();

receiveScreen.get("/p/:project/review", signedIn, async (c) => {
  const { work } = c.var;
  const [name, asked = ""] = [c.req.param("project"), c.req.query("issue")?.toUpperCase()];
  const ref = issueRef(asked);
  const [it, inReview, issue] = await Promise.all([
    around(c, name),
    all(work.db, toReceiveQuery(work, name)),
    ref && findIssue(work, ref),
  ]);
  if (it instanceof Response) return it;
  const { screen } = it;
  const mine = inReview.filter(({ theirs, accepted_at }) => theirs && !accepted_at);
  const key = inReview.find((one) => one.key === asked)?.key;
  // The address says which one it is: another one that comes meanwhile does not take its place while they read. The one that
  // comes after what was just done may be gone by now: then the first one is as good.
  const [first] = mine;
  if (!key && first && (!asked || justDone(screen))) return c.redirect(withIssue(screen.url, first.key), 302);
  const queue: Queue = { it, inReview, mine, at: key };
  if (!key || !issue) {
    const gone = issue?.project === it.project.name ? issue : undefined;
    const draw = () => ({
      left: list(queue),
      centre: nothing(queue, asked, gone),
      toast: saysTried(screen) ?? done(screen),
    });
    return c.html(await inside(it, { at: "review", draw }));
  }

  const whole = await wholeIssue(work, issue);
  const pulls = whole.refs.filter(({ kind }) => kind === "pull");
  const pull = pullAsked(screen, pulls);
  const read = pull && (await readDiff(work, pull, pageAsked(screen)));
  if (!pull && seesDiffs(screen)) readAhead(work, pulls);
  const back = html`<p class="turn"><a class="more" href="${withoutDiff(screen)}" data-swap>${icon("back", 16)}${WORDS[screen.lang].toReport}</a></p>`;
  const drawn = await inside<ShownRows>(it, {
    at: "review",
    place: pull ? screen.url.search : key,
    queries: shownQueries(work, issue, whole),
    draw(rows) {
      const shown = shownFrom(rows, { screen, row: issue, whole });
      // They decide there too, with what it changes before them. That has the room of the facts as well.
      if (pull && read)
        return {
          left: list(queue),
          centre: [diffPart(screen, pull, read, { pulls, above: back }), decide(shown, queue)],
          acts: steps(queue),
          toast: saysTried(screen) ?? done(screen),
        };
      return {
        left: list(queue),
        centre: (below: Piece) => [centre(shown, queue, below), decide(shown, queue)],
        // Nothing is to begin here: what is given back goes on by itself.
        right: facts({ ...shown, decks: [] }, { but: ["pull", "page"] }),
        acts: steps(queue),
        toast: saysTried(screen) ?? done(screen),
      };
    },
    scripts: [ISSUE_SCRIPT],
  });
  return c.html(drawn);
});

/** The same address, of this issue. What it says that was just done stays in it. */
function withIssue(url: URL, key: string): string {
  const query = new URLSearchParams(url.search);
  for (const one of Object.keys(NO_DIFF)) query.delete(one);
  query.set("issue", key);
  return `${url.pathname}?${query}`;
}

/** What is in review in the project, as whoever looks has it before them. */
interface Queue {
  it: Around;
  inReview: readonly ToReceive[];
  /** What they have still to receive. */
  mine: readonly ToReceive[];
  /** The key of the one that is open. */
  at: string | undefined;
}

/** The ones before and after the one that is open, among those that they receive. */
function beside({ mine, at }: Queue): { n: number; before?: string | undefined; after?: string | undefined } {
  const n = mine.findIndex(({ key }) => key === at);
  return n < 0 ? { n, after: mine[0]?.key } : { n, before: mine[n - 1]?.key, after: mine[n + 1]?.key };
}

const toIssue = ({ it }: Queue, key: string): string => reviewAddress(it.project.name, key);

/** All that are in review, in the left pane. */
function list(queue: Queue): Piece {
  const { it, inReview, mine, at } = queue;
  const { screen } = it;
  const t = WORDS[screen.lang];
  const drawn = (id: string, says: Html, those: readonly ToReceive[]) =>
    those.length > 0 &&
    html`<section class="block is-list" data-block="${id}"><h2>${says}</h2><div class="rows">${those.map((one) =>
      row({
        href: toIssue(queue, one.key),
        title: one.title,
        under: [
          one.key,
          !one.theirs && one.receiver,
          urgency({ state: "in_review", priority: one.priority }, screen.lang),
          time(one.accepted_at ?? one.since, screen.clock),
          one.checked === 1 && ISSUE_WORDS[screen.lang].checked,
          one.to_try > 0 && t.leftToTry(one.to_try),
        ],
        current: one.key === at,
      }),
    )}</div></section>`;
  const quiet = (says: string, those: readonly ToReceive[]) => html`${says}<span class="n">${those.length}</span>`;
  const others = inReview.filter(({ theirs, accepted_at }) => !theirs && !accepted_at);
  const merging = inReview.filter(({ accepted_at }) => accepted_at);
  return [
    drawn("yours", html`${t.yours}${count(mine.length)}`, mine),
    drawn("others", quiet(t.others, others), others),
    drawn("merging", quiet(t.merging, merging), merging),
  ];
}

/** The way from one to the next, which a phone has at its lower edge. */
function steps(queue: Queue): DockPlace[] {
  const { before, after } = beside(queue);
  if (!before && !after) return [];
  const t = WORDS[queue.it.screen.lang];
  return [
    { href: before && toIssue(queue, before), icon: "back", label: t.previous },
    { href: after && toIssue(queue, after), icon: "next", label: t.next },
  ];
}

/** Nothing is open. `asked`: the key of the one that the address names, which is not in review; `gone`: what it is now. */
function nothing({ it, mine }: Queue, asked: string, gone: IssueRow | undefined): Html {
  const { screen, project } = it;
  const t = WORDS[screen.lang];
  const isGone = asked && !justDone(screen);
  const [first] = mine;
  const { states } = KIND_WORDS[screen.lang];
  return html`<section class="block" data-block="receive"><h2>${FRONT_WORDS[screen.lang].review}</h2><p class="empty">${title(isGone ? t.gone(asked) : t.nothing)}</p>${
    isGone &&
    gone &&
    html`<div class="rows">${row({ href: `/issues/${asked}`, title: gone.title, sign: stateSign(gone.state), under: [asked, states[gone.state]] })}</div>`
  }${isGone && first && more(reviewAddress(project.name, first.key), t.goOn)}</section>`;
}

/** From above: which one it is, what is asked, what was made and how to look at it, and what was asked for. */
function centre(shown: Shown, queue: Queue, below: Piece): Html {
  const { screen, row: issue, key, mayWrite, render, refs, comments, history } = shown;
  const t = WORDS[screen.lang];
  const words = ISSUE_WORDS[screen.lang];
  const asks =
    isAskedHere(screen, issue, shown.issue.questions) &&
    html`<section class="now" id="ask" aria-label="${words.waits}"><h3>${words.waits}</h3>${answers(key, shown.issue.questions, screen, { mayAnswer: mayWrite, render })}</section>`;
  const last = history.findLast(({ kind }) => kind === "accepted" || kind === "unaccepted" || kind === "returned");
  const isPushed = last?.kind === "unaccepted" && !!JSON.parse(last.detail ?? "{}").url;
  const report = comments.findLast(({ reports }) => reports === 1);
  const handed = report ?? comments.findLast(({ author_user, asks }) => author_user === null && asks !== 1);
  const since = report ? comments.filter(({ n, asks }) => n > report.n && asks !== 1) : [];
  const said = (one: CommentBy, whole: boolean) =>
    comment(screen, {
      ...headOf(one, screen),
      ...(whole && { tag: false }),
      page: `/issues/${key}`,
      apart: true,
      text: whole
        ? html`<div class="md">${render(one.body)}</div>${checkedLine(one, screen.lang)}`
        : folded(one.body, render(one.body), screen.lang),
    });
  const of = (kind: "pull" | "page") => refs.filter((ref) => ref.kind === kind);
  const toLook = [
    ...of("pull").map((ref) => pullRow(ref, screen.lang, toDiff(ref, screen, toIssue(queue, key)))),
    ...of("page").flatMap((ref) => (ref.page_id ? [toPage(ref.page_id, ref.title ?? "")] : [])),
  ];
  return html`<section class="block detail issue receive" data-block="receive">${over(shown, queue)}<h2>${title(issue.title)}</h2>${
    isPushed && html`<p class="again">${title(t.pushed)}</p>`
  }${asks}${
    handed
      ? part(report ? words.report : t.lastWords, [], html`<div class="talk">${said(handed, true)}</div>`)
      : html`<p class="soft">${title(t.noReport)}</p>`
  }${tryPart(screen, shown)}${part(t.look, toLook)}${part(
    t.after,
    [],
    since.length > 0 && html`<div class="talk">${since.map((one) => said(one, false))}</div>`,
  )}${
    issue.body.trim() &&
    html`<details class="fold" data-key="asked:${key}"${attributes({ open: !report })}><summary>${t.asked}${icon("down", 16)}</summary><div class="md">${render(issue.body)}</div></details>`
  }${more(`/issues/${key}`, t.whole)}</section>${below}`;
}

/** Which one it is, how long it waits, and the way to the one before and the one after it. */
function over({ screen, row: issue, key }: Shown, queue: Queue): Html {
  const t = WORDS[screen.lang];
  const { n, before, after } = beside(queue);
  const waits = queue.inReview.find((one) => one.key === key)!;
  const urgent = urgency(issue, screen.lang);
  const step = (to: string | undefined, sign: "back" | "next", says: string) =>
    html`<a class="tool"${attributes({ href: to && toIssue(queue, to), role: !to && "link", "aria-disabled": !to && "true", "aria-label": says, title: says })}>${icon(sign, 20)}</a>`;
  const turns =
    (before || after) &&
    n >= 0 &&
    html`<nav class="turns" aria-label="${t.of(n + 1, queue.mine.length)}">${step(before, "back", t.previous)}<span>${t.of(n + 1, queue.mine.length)}</span>${step(after, "next", t.next)}</nav>`;
  return html`<div class="over"><a href="/issues/${key}">${key}</a>${urgent && html`<span class="tag">${urgent}</span>`}<span>${t.since(time(waits.since, screen.clock))}</span>${turns}</div>`;
}

/** What they do with it, always in sight at the lower edge: two buttons, and what comes of them. */
function decide(shown: Shown, queue: Queue): Html {
  const { screen, row: issue, key, isOwner, mayWrite, refs } = shown;
  const t = WORDS[screen.lang];
  const words = ISSUE_WORDS[screen.lang];
  const isTheirs = receives(screen, issue);
  const { before, after } = beside(queue);
  const nextOne = after ?? before;
  const then = (what: string) => addressAfter(screen, what, key, { ...NO_DIFF, issue: nextOne });
  const same = addressAfter(screen, "undone", "", { issue: key });
  // That of the next issue is another one: nothing of this one stays open in it, and it is to be read before it is pressed.
  const drawn = (inner: Piece) => html`<section class="decide" data-key="decide:${key}">${inner}</section>`;

  if (issue.accepted_at) {
    const undo =
      isTheirs &&
      mayWrite &&
      form(
        screen,
        `/issues/${key}/accept`,
        { take_back: 1, back: same },
        html`<button class="btn flat">${words.unreview}</button>`,
      );
    return drawn(isReceived(issue.accepted_at, screen, undo));
  }
  if (!isTheirs) {
    return drawn(
      html`<p>${title(words.receives(shown.issue.receiver))}</p>${isOwner && mayWrite && form(screen, `/issues/${key}/receiver`, { receiver: "", back: same }, html`<button class="btn">${t.doMyself}</button>`)}`,
    );
  }
  if (!mayWrite) return drawn(onlyLooks(screen));
  const accept = (isFirst: boolean) =>
    form(
      screen,
      `/issues/${key}/accept`,
      { version: issue.version, back: then("accepted") },
      html`<button class="btn${isFirst ? " go" : ""}">${icon("check", 18)}${t.accept}</button>`,
    );
  // They have written already what is to be different, where they tried it.
  const wrong = notRight(shown);
  if (wrong)
    return drawn(
      html`<p>${title(t.wrong(wrong))}</p>${form(screen, `/issues/${key}/return`, { back: then("returned") }, html`<button class="btn go">${t.giveBack}</button>`)}${accept(false)}`,
    );
  const field = writer(screen, {
    label: t.why,
    says: t.why,
    project: issue.project,
    draft: `return:${key}`,
    more: { required: true, rows: 2 },
    ends: html`<button type="reset" class="btn flat">${words.cancel}</button><button class="btn go">${t.giveBack}</button>`,
  });
  return drawn(
    html`<p>${title(refs.some(isOnItsWay) ? t.merge : t.done)}</p><details class="edit back"><summary class="btn">${t.giveBack}</summary>${form(screen, `/issues/${key}/return`, { back: then("returned") }, field)}</details>${accept(true)}`,
  );
}

/** The line that says what was just done. That something was received can be undone there. */
function done(screen: Screen): Piece {
  const { what, about: key = "" } = justDone(screen) ?? {};
  const t = WORDS[screen.lang];
  if (!issueRef(key)) return undefined;
  if (what === "returned") return toast(t.returned(key));
  if (what !== "accepted") return undefined;
  const back = addressAfter(screen, "undone", "", { issue: key });
  const undo = form(
    screen,
    `/issues/${key}/accept`,
    { take_back: 1, back },
    html`<button>${FRAME_WORDS[screen.lang].undo}</button>`,
  );
  return toast(t.received(key), undo);
}
