import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";

/** What the owner sets about pages. */
export const PAGE_SETTINGS_WORDS = inLanguages({
  en: {
    design: {
      about:
        "What pages are to look and read like, in your own words. Agents read it before they write a page. In a project its own instructions come first.",
      none: "Nothing written yet: agents go by the skill that comes with artifact.",
      everyPage: "Every page",
      saved: (version: number) => `Version ${version}, saved`,
      unused: "Not used",
      notMarkdown: "Agents read only Markdown pages. Write it as one.",
      notYours: (who: string) => `${who} saved it last. Read it, and save it yourself if agents are to follow it.`,
      edit: "Edit",
      forWhich: "For which pages",
      write: "Write instructions",
      writeFor: (project: string | null) => `Write instructions for ${project ?? "every page"}`,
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
    design: {
      about:
        "ページをどんな見た目と文章にするか、自分の言葉で書いておけます。エージェントは、ページを書く前にこれを読みます。プロジェクトに指示があれば、そちらが先です。",
      none: "まだありません。エージェントは、artifactに付いてくるスキルに従っています。",
      everyPage: "すべてのページ",
      saved: (version: number) => `第${version}版、保存`,
      unused: "使われていません",
      notMarkdown: "エージェントが読むのはMarkdownのページだけです。Markdownで書いてください。",
      notYours: (who: string) =>
        `最後に保存したのは${who}です。読んで、よければ自分で保存すると使われるようになります。`,
      edit: "編集",
      forWhich: "どのページへの指示か",
      write: "指示を書く",
      writeFor: (project: string | null) => (project ? `${project}への指示を書く` : "すべてのページへの指示を書く"),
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
