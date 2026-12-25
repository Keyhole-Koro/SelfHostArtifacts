import { inLanguages } from "../ui/lang.ts";

/** What stands around each part of the settings. The words of a part are in the folder of what it is about. */
export const SETTINGS_WORDS = inLanguages({
  en: {
    settings: "Settings",
    projects: "Projects",
    parts: {
      account: "Account",
      people: "People",
      devices: "Computers",
      design: "How pages look",
      secrets: "Secrets",
      external: "Outside contacts",
      search: "Search",
      trash: "Trash",
      log: "Log",
    },
  },
  ja: {
    settings: "設定",
    projects: "プロジェクト",
    parts: {
      account: "アカウント",
      people: "人",
      devices: "パソコン",
      design: "ページの書き方",
      secrets: "秘密の受け渡し",
      external: "外部との通信",
      search: "検索",
      trash: "ゴミ箱",
      log: "記録",
    },
  },
});

export const TRASH_WORDS = inLanguages({
  en: {
    about: (days: number) => `What was deleted stays here for ${days} days, and is gone for good then.`,
    none: "The trash is empty.",
    deleted: "Deleted",
    left: (days: number) => (days > 1 ? `${days} days left` : "Goes within a day"),
    restore: "Bring back",
    open: "Open",
    did: { page: "The page is back", issue: "The issue is back" },
  },
  ja: {
    about: (days: number) => `消したものは${days}日間ここに残り、そのあと完全に消えます。`,
    none: "ゴミ箱は空です。",
    deleted: "削除",
    left: (days: number) => (days > 1 ? `あと${days}日` : "1日以内に消えます"),
    restore: "元に戻す",
    open: "開く",
    did: { page: "ページを元に戻しました", issue: "課題を元に戻しました" },
  },
});
