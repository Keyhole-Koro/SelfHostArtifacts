import { inLanguages } from "../ui/lang.ts";

export const SITE_WORDS = inLanguages({
  en: {
    all: "All projects",
    activity: "Activity",
    noProject: "Without a project",
    noIssues:
      "No project has issues yet. An agent files the first one when you ask it to, for example “make an issue of this”.",
  },
  ja: {
    all: "すべてのプロジェクト",
    activity: "更新履歴",
    noProject: "プロジェクトなし",
    noIssues:
      "まだ、どのプロジェクトにも課題がありません。「これを課題にして」のように頼むと、エージェントが最初の課題を作ります。",
  },
});
