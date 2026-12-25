import { inLanguages } from "../../ui/lang.ts";
import type { WhyNotEmbedded } from "../macros.ts";

/** What a page in Markdown says besides its own text, in the language of whoever reads it. */
export const DOC_WORDS = inLanguages({
  en: {
    loading: "Loading…",
    notLoaded: "This page could not be loaded.",
    contents: "Contents",
    noSections: "No sections yet.",
    noPages: "No pages yet.",
    listNotLoaded: "This list could not be loaded.",
    notPublic: "Not shown on a public link.",
    notEmbedded: {
      elsewhere: "Only a page of the same project can be embedded.",
      itself: "A page cannot embed itself.",
      html: "Only a page written in Markdown can be embedded.",
      large: "That page is too large to embed.",
    } satisfies Record<WhyNotEmbedded, string>,
    fillIn: "Fill in",
  },
  ja: {
    loading: "読み込んでいます…",
    notLoaded: "このページを読み込めませんでした。",
    contents: "目次",
    noSections: "見出しはまだありません。",
    noPages: "ページはまだありません。",
    listNotLoaded: "この一覧を読み込めませんでした。",
    notPublic: "公開リンクでは表示しません。",
    notEmbedded: {
      elsewhere: "埋め込めるのは、同じプロジェクトのページだけです。",
      itself: "ページに自分自身は埋め込めません。",
      html: "埋め込めるのは、Markdown で書かれたページだけです。",
      large: "このページは大きすぎて、埋め込めません。",
    },
    fillIn: "記入",
  },
});
