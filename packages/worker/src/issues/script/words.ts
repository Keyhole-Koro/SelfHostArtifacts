import { inLanguages } from "../../ui/lang.ts";

/** What the script of an issue's screens says by itself. */
export const WRITING_WORDS = inLanguages({
  en: {
    /** Stands in the text for a picture that is on its way: the `nth` that somebody has put in. */
    uploading: (name: string, nth: number) => `Uploading ${name} (${nth})…`,
    noPicture: (name: string) => `“${name}” is no picture that can be shown here. Use PNG, JPEG, WebP or GIF.`,
  },
  ja: {
    uploading: (name, nth) => `${name} を送信中（${nth}）…`,
    noPicture: (name) => `「${name}」は、ここに出せる画像ではありません。PNG、JPEG、WebP、GIF を使ってください。`,
  },
});
