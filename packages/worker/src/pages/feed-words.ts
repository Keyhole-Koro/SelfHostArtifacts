import { inLanguages } from "../ui/lang.ts";
import type { ActivityKind, Reason } from "./activity.ts";

interface FeedWords {
  activity: string;
  /** What somebody or their agent did, for the line under the title of a page. */
  did: Record<ActivityKind, (who: string) => string>;
  times: (n: number) => string;
  changes: string;
  everywhere: string;
  projects: string;
  nothing: string;
  older: string;
  latest: string;
  watch: string;
  watching: string;
  watched: (project: string) => string;
  unwatched: (project: string) => string;
  /** Why they are told. That they follow the page or its project needs no word. */
  because: Record<Reason, string>;
  unread: string;
  readAll: string;
  markedRead: (n: number) => string;
  unreadAgain: string;
  noNews: string;
  whenNews: string;
}

/** What the activity and the notifications say. */
export const FEED_WORDS = inLanguages<FeedWords>({
  en: {
    activity: "Activity",
    did: {
      created: (who) => `${who} created it`,
      updated: (who) => `${who} changed it`,
      commented: (who) => `${who} commented`,
      replied: (who) => `${who} replied`,
      resolved: (who) => `${who} resolved a comment`,
    },
    times: (n) => `${n} times`,
    changes: "Changes",
    everywhere: "All",
    projects: "Projects",
    nothing: "Nothing happened here lately.",
    older: "Further back",
    latest: "Back to the latest",
    watch: "Notify me",
    watching: "Notifying you",
    watched: (project) => `You will hear of every change in ${project}`,
    unwatched: (project) => `You will not hear of changes in ${project} any more`,
    because: { mentioned: "Names you", thread: "In your thread", watching: "" },
    unread: "new",
    readAll: "Mark all as read",
    markedRead: (n) => `${n} marked as read`,
    unreadAgain: "Unread again",
    noNews: "Nothing yet.",
    whenNews:
      "You hear of it here when somebody names you in a comment on a page, answers in a thread there that you wrote in, or changes a page that you follow, or one in a project that you follow. What is said about an issue is not told here.",
  },
  ja: {
    activity: "更新履歴",
    did: {
      created: (who) => `${who}が作成`,
      updated: (who) => `${who}が更新`,
      commented: (who) => `${who}がコメント`,
      replied: (who) => `${who}が返信`,
      resolved: (who) => `${who}がコメントを解決`,
    },
    times: (n) => `${n}回`,
    changes: "変更点",
    everywhere: "すべて",
    projects: "プロジェクト",
    nothing: "最近の更新はありません。",
    older: "さらに前",
    latest: "最新に戻る",
    watch: "お知らせを受け取る",
    watching: "お知らせを受け取り中",
    watched: (project) => `${project}の更新を、お知らせで受け取ります`,
    unwatched: (project) => `${project}のお知らせを止めました`,
    because: { mentioned: "あなた宛て", thread: "参加中のやりとり", watching: "" },
    unread: "未読",
    readAll: "すべて既読にする",
    markedRead: (n) => `${n}件を既読にしました`,
    unreadAgain: "未読に戻しました",
    noNews: "お知らせは、まだありません。",
    whenNews:
      "ページのコメントであなたの名前が書かれたとき、あなたも書いたページのやりとりに返信があったとき、お知らせを受け取るようにしたページや、そうしたプロジェクトのページが変わったときに、ここに届きます。課題のコメントは、ここには届きません。",
  },
});
