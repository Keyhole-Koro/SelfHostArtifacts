import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";

/** What the owner sets about pages. */
export const PAGE_SETTINGS_WORDS = inLanguages({
  en: {
    unused: "Not used",
    saved: (version: number) => `Version ${version}, saved`,
    design: {
      about:
        "What pages are to look and read like, in your own words. Agents read it before they write a page. In a project its own instructions come first.",
      none: "Nothing written yet: agents go by the skill that comes with codesk.",
      everyPage: "Every page",
      why: {
        format: () => "Agents read only Markdown pages. Write it as one.",
        author: (who: string) => `${who} saved it last. Read it, and save it yourself if agents are to follow it.`,
      },
      edit: "Edit",
      forWhich: "For which pages",
      write: "Write instructions",
      writeFor: (project: string | null) => `Write instructions for ${project ?? "every page"}`,
    },
    kinds: {
      title: "Kinds of diagram",
      about:
        "Texts can have flows, charts, sketches and drawings. Where you miss a kind, ask an agent for it: it writes a page that says how one is written, with a script that draws it, and from then on every text can have some.",
      none: "None yet.",
      draws: (names: string) => `Shows code in ${names} as a picture, in every text`,
      why: {
        format: () => "The page of a kind has to be in Markdown.",
        author: (who: string) => `${who} saved it last. Look at it, and save it yourself if it is to be used.`,
        script: () => "It has no script that draws, such as berths.js, or the name is taken already.",
      },
    },
    external: {
      about: "These pages may talk to the sites that stand under them. All others can reach nothing outside.",
      none: "No page talks to other sites.",
      stop: "Stop it",
      stops: "The page cannot reach these sites any more, until somebody publishes it again with them.",
      did: { stopped: "The page cannot reach other sites any more" },
    },
    search: {
      off: "Search goes by words. To find pages by their meaning as well, bind Workers AI and Vectorize to the Worker.",
      on: "Pages are found by their meaning too, not only by their words.",
      all: (total: number) => (total === 1 ? "The one page can be found so." : `All ${total} pages can be found so.`),
      some: (done: number | string, total: number | string) => `${done} of ${total} pages can be found so.`,
      add: (left: number) => (left === 1 ? "Add the last page" : `Add the other ${left} pages`),
      adding: "Adding…",
      failed: "It did not work. Try again later.",
    },
  },
  ja: {
    unused: "使われていません",
    saved: (version: number) => `第${version}版、保存`,
    design: {
      about:
        "ページをどんな見た目と文章にするか、自分の言葉で書いておけます。エージェントは、ページを書く前にこれを読みます。プロジェクトに指示があれば、そちらが先です。",
      none: "まだありません。エージェントは、codeskに付いてくるスキルに従っています。",
      everyPage: "すべてのページ",
      why: {
        format: () => "エージェントが読むのはMarkdownのページだけです。Markdownで書いてください。",
        author: (who: string) =>
          `最後に保存したのは${who}です。読んで、よければ自分で保存すると使われるようになります。`,
      },
      edit: "編集",
      forWhich: "どのページへの指示か",
      write: "指示を書く",
      writeFor: (project: string | null) => (project ? `${project}への指示を書く` : "すべてのページへの指示を書く"),
    },
    kinds: {
      title: "図の種類",
      about:
        "文章には、流れ図、グラフ、下書き、自由に描いた絵を入れられます。ほかの種類の図がほしくなったら、エージェントに頼んでください。書き方のページと、図を描くスクリプトを作ります。そのあとは、どの文章でも使えます。",
      none: "まだありません。",
      draws: (names: string) => `${names}と書いたコードを、どの文章でも図にします`,
      why: {
        format: () => "書き方のページは、Markdownで書いてください。",
        author: (who: string) => `最後に保存したのは${who}です。見て、よければ自分で保存すると使われるようになります。`,
        script: () => "図を描くスクリプト（berths.jsなど）が付いていないか、その名前がもう使われています。",
      },
    },
    external: {
      about: "ここにあるページは、その下に書いたサイトとだけ通信できます。ほかのページは、外のどこにもつながりません。",
      none: "外部と通信するページはありません。",
      stop: "やめさせる",
      stops: "これらのサイトにつながらなくなります。戻すには、許可を付けて公開し直します。",
      did: { stopped: "外部と通信できないようにしました" },
    },
    search: {
      off: "いまは言葉だけで探しています。意味でも探すには、WorkerにWorkers AIとVectorizeをつないでください。",
      on: "同じ言葉がなくても、意味の近いページが見つかります。",
      all: (total: number) => `${total}ページすべてを、意味で探せます。`,
      some: (done: number | string, total: number | string) => `${total}ページのうち${done}ページを、意味で探せます。`,
      add: (left: number) => `残りの${left}ページも加える`,
      adding: "加えています…",
      failed: "うまくいきませんでした。あとでもう一度お試しください。",
    },
  },
});

export const PAGE_SETTINGS_REFUSED = inLanguages<Refused>({
  en: {},
  ja: {
    refused:
      "Workers AIかVectorizeに断られました。無料プランでは、1日に使える量を超えたのかもしれません。明日もう一度お試しください。",
  },
});
