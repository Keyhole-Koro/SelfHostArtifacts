import { inLanguages } from "../ui/lang.ts";

export const HOME_WORDS = inLanguages({
  en: {
    editions: "Past editions",
    waiting: "Waiting for you",
    moreWait: (n: number) => `${n} more`,
    toReview: "For you to receive",
    toTry: "For you to try",
    nToTry: (n: number) => `${n} thing${n === 1 ? "" : "s"}`,
    latest: "Latest pages",
    allPages: "All pages",
    activity: "Activity",
    projects: "Projects, the last one that changed first",
    noProject: "Without a project",
    emptyTitle: "Nothing here yet",
    emptyOwner: "Pages and issues appear here as soon as an agent makes some. It needs the command on its computer:",
    emptyAsk: "Then ask it for a page, for example “turn this CSV into a dashboard”.",
    emptyOthers: "What is shared with you appears here.",
  },
  ja: {
    editions: "これまでの号",
    waiting: "判断待ち",
    moreWait: (n: number) => `ほか${n}件`,
    toReview: "あなたが受け取る",
    toTry: "試すこと",
    nToTry: (n: number) => `${n}件`,
    latest: "最近のページ",
    allPages: "すべてのページ",
    activity: "更新履歴",
    projects: "プロジェクト（更新が新しい順）",
    noProject: "プロジェクトなし",
    emptyTitle: "まだ何もありません",
    emptyOwner:
      "エージェントがページや課題を作ると、ここに表示されます。エージェントのいるパソコンに、コマンドを入れてください。",
    emptyAsk: "そのあと、「このCSVをダッシュボードにして」のように頼みます。",
    emptyOthers: "共有されたものが、ここに表示されます。",
  },
});
