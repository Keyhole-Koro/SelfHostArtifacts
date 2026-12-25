import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";

/** What the owner sets about a project. */
export const PROJECT_WORDS = inLanguages({
  en: {
    pages: (n: number) => (n === 1 ? "1 page" : `${n} pages`),
    open: "Open the project",
    about: "What it is about",
    save: "Save",
    seen: "Who sees it",
    everyone: "Everybody",
    everyoneMeans: "Whoever may come into this site sees its pages and issues.",
    members: "Members only",
    membersMeans: "You and the members see it. Nobody else can tell that it is there.",
    memberList: "Members",
    openMembers: "Whoever is an editor may change its pages and issues. Once it is for members only, only they see it.",
    onlyMembers: "Besides you, only these people see it. Whoever is an editor may change its pages and issues too.",
    noMembers: "No members yet.",
    roles: { viewer: "Reads", editor: "Reads and edits" },
    person: "Who",
    role: "What they may do",
    add: "Add",
    change: "Change",
    makeEditor: "Let them edit",
    makeViewer: "Let them only read",
    remove: "Remove from the members",
    allAreMembers: "Everybody whom you have invited is a member.",
    nobodyInvited: "You have not invited anybody yet.",
    invite: "People and invites",
    design: "How its pages look",
    designCounts:
      "Agents read this before they write a page of this project. Where it differs from what holds for every page, this counts.",
    did: {
      saved: "Saved",
      open: "Everybody sees it now",
      closed: "Only its members see it now",
      member: (name: string) => `${name} is a member`,
      left: (name: string) => `${name} is no member any more`,
    },
  },
  ja: {
    pages: (n: number) => `${n}ページ`,
    open: "プロジェクトを開く",
    about: "どんなプロジェクトか",
    save: "保存",
    seen: "見られる人",
    everyone: "全員",
    everyoneMeans: "このサイトに入れる人は、ページも課題も見られます。",
    members: "メンバーだけ",
    membersMeans: "あなたとメンバーだけが見られます。ほかの人には、あることも分かりません。",
    memberList: "メンバー",
    openMembers:
      "編集できる人にすると、ページや課題を変えられます。「メンバーだけ」にすると、ここにいる人だけが見られます。",
    onlyMembers: "あなたのほかに見られるのは、ここにいる人だけです。編集できる人は、ページや課題も変えられます。",
    noMembers: "まだいません。",
    roles: { viewer: "見るだけ", editor: "編集もできる" },
    person: "だれを",
    role: "できること",
    add: "追加",
    change: "変える",
    makeEditor: "編集もできるようにする",
    makeViewer: "見るだけにする",
    remove: "メンバーから外す",
    allAreMembers: "招待した人は、全員メンバーになっています。",
    nobodyInvited: "まだだれも招待していません。",
    invite: "人と招待",
    design: "ページの書き方",
    designCounts:
      "エージェントは、このプロジェクトのページを書く前にこれを読みます。すべてのページへの指示と違うところは、こちらが優先です。",
    did: {
      saved: "保存しました",
      open: "全員が見られるようにしました",
      closed: "メンバーだけが見られるようにしました",
      member: (name: string) => `${name}をメンバーにしました`,
      left: (name: string) => `${name}をメンバーから外しました`,
    },
  },
});

export const PROJECT_REFUSED = inLanguages<Refused>({
  en: {},
  ja: { not_invited: "招待した人の中から選んでください。" },
});
