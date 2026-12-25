import { inLanguages } from "../../ui/lang.ts";

/** What the screen for a PDF says, in the language of whoever reads it. */
export const PDF_WORDS = inLanguages({
  en: {
    loading: "Loading…",
    find: "Find",
    findHere: "Find in this PDF",
    previous: "Previous match",
    next: "Next match",
    zoomOut: "Zoom out",
    fit: "Fit to the width",
    zoomIn: "Zoom in",
    save: "Download",
    password: "This PDF needs a password.",
    wrongPassword: "That password is not right. Try again.",
    open: "Open",
    opening: "Opening…",

    // Why there is none
    notOfPage: "This is not a PDF of this page.",
    noViewer: "PDF.js did not load. Check your connection, then open the PDF again.",
    noFile: (name: string) => `This page has no file ${name}.`,
    damaged: "This file is not a PDF, or it is damaged.",
    notOpened: "This PDF could not be opened.",
  },
  ja: {
    loading: "読み込んでいます…",
    find: "検索",
    findHere: "この PDF の中を検索",
    previous: "前の一致",
    next: "次の一致",
    zoomOut: "小さくする",
    fit: "幅に合わせる",
    zoomIn: "大きくする",
    save: "保存",
    password: "この PDF はパスワードで保護されています。",
    wrongPassword: "パスワードが違います。もう一度入れてください。",
    open: "開く",
    opening: "開いています…",

    notOfPage: "このページの PDF ではありません。",
    noViewer: "PDF.js を読み込めませんでした。接続を確かめて、もう一度開いてください。",
    noFile: (name) => `このページに ${name} というファイルはありません。`,
    damaged: "PDF ではないか、壊れています。",
    notOpened: "この PDF を開けませんでした。",
  },
});
