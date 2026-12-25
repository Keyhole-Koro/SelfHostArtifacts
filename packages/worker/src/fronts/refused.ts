import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";

/** For the owner, on a screen that somebody else has changed meanwhile, or that has no room. */
export const FRONT_REFUSED = inLanguages<Refused>({
  en: {
    decided: "This was decided already.",
    another_waits: "Another idea waits. Answer that one first.",
    does_not_fit: "The screen has changed since, and this does not fit any more.",
    changed_meanwhile: "The screen was changed in the meantime. Look at it again.",
    bad_change: "There is no such screen any more.",
    bad_front: "This does not fit into the screen as it is now.",
    empty_centre: "The centre needs a block. Put another one there first.",
    nothing_there: "There is nothing in this project yet.",
    no_wish: "An agent has taken this up already.",
    empty: "Say what should change.",
  },
  ja: {
    decided: "この提案には、もう返事をしています。",
    another_waits: "ほかの提案が返事を待っています。先にそちらへ返事をしてください。",
    does_not_fit: "提案のあとで画面が変わったため、もう適用できません。",
    changed_meanwhile: "その間に画面が変わりました。もう一度見てください。",
    bad_change: "その画面は、もうありません。",
    bad_front: "いまの画面には入りません。",
    empty_centre: "中央にはブロックが必要です。先に別のブロックを置いてください。",
    nothing_there: "このプロジェクトには、まだ何もありません。",
    no_wish: "エージェントがもう引き受けています。",
    empty: "変えたいことを書いてください。",
  },
});
