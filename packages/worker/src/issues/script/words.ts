import { MAX_ISSUE_FILE_BYTES } from "@rolltop/shared/issue-limits";
import { inLanguages } from "../../ui/lang.ts";

const MOST = MAX_ISSUE_FILE_BYTES / 1048576;

/** What the script of an issue's screens says by itself. */
export const WRITING_WORDS = inLanguages({
  en: {
    /** Stands in the text for a picture that is on its way: the `nth` that somebody has put in. */
    uploading: (name: string, nth: number) => `Uploading ${name} (${nth})…`,
    noPicture: (name: string) => `“${name}” is no picture that can be shown here. Use PNG, JPEG, WebP or GIF.`,
    /** As the editor of a page says it (pages/editor/words.ts). */
    largePicture: (name: string) => `“${name}” is too large. A picture has at most ${MOST} MB.`,
  },
  ja: {
    uploading: (name, nth) => `${name}を送信中（${nth}）…`,
    noPicture: (name) => `「${name}」は、ここに出せる画像ではありません。PNG、JPEG、WebP、GIFを使ってください。`,
    largePicture: (name) => `「${name}」は大きすぎます。画像は1枚${MOST}MBまでです。`,
  },
});
