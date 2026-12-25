// Not a test: draws the screens for looking at them. LOOK_AT=<folder> node scripts/test.mjs --browser look
import { it } from "@artifact/testing";
import { signedJson } from "../test/support/helpers.ts";
import { DESK, open, PHONE, TABLET } from "./browser.ts";
import { agent, issue, person, published } from "./seed.ts";

const out = process.env["LOOK_AT"];
const only = process.env["LOOK_ONLY"];

it("looks", { timeout: 300_000 }, async () => {
  if (!out) return;
  const post = async (path: string, body: object) => signedJson(await agent(), "POST", path, body);
  await issue("予約フォームで日付が 1 日ずれる", {
    project: "Harbor",
    state: "in_review",
    priority: "high",
    labels: ["不具合"],
    body: "タイムゾーンの変換が 2 回かかっています。\n\n- [x] 原因を調べる\n- [ ] 直す\n- [ ] テストを足す",
  });
  await post("/api/v1/issues/milestones", { project: "Harbor", name: "公開", due: "2027-01-31" });
  await post("/api/v1/issues/milestones", { project: "Harbor", name: "監視・バックアップ" });
  const mile = (n: number) => (n % 3 ? "公開" : "監視・バックアップ");
  const titles = [
    "予約の確認メールに地図を付ける",
    "決済の失敗を 24 時間以内に知らせる",
    "問い合わせフォームの入力を保存する",
    "バックアップから戻す手順を試す",
    "管理画面の検索を速くする",
    "ログの保存期間を 90 日にする",
    "スマートフォンで表が横に切れる",
    "利用規約の改定をお知らせする",
  ];
  for (const [i, title] of titles.entries())
    await issue(title, {
      milestone: mile(i),
      state: ["in_review", "in_progress", "in_progress", "todo", "backlog", "todo", "in_review", "backlog"][i],
      labels: i % 2 ? ["運用"] : [],
      links:
        i === 1 ? [{ url: "https://github.com/example/harbor/pull/128", title: "決済の失敗を通知する" }] : undefined,
    });
  await issue("決済の本番切り替えはいつにしますか", {
    milestone: "公開",
    decision:
      "本番の決済に切り替える日を決めてください。切り替えの前後 1 時間は、予約を受け付けられません。\n\nテストは 12/20 にすべて通っています。",
    choices: ["1月10日（土）の早朝", "1月17日（土）の早朝", "まだ決めない"],
  });
  await issue("ログインの上限回数は 5 回でよいですか", {
    decision: "いまは上限がありません。5 回間違えたら 15 分待つ、という案です。",
  });
  await issue("写真の保存先を変えますか", {
    milestone: "監視・バックアップ",
    decision: "費用が月に 3 割ほど下がります。",
    choices: ["変える", "このまま"],
  });
  await published("公開までの手順", "# 公開までの手順\n\n本文です。", { project: "Harbor", labels: ["手順"] });
  await published("決済のしくみ", "# 決済のしくみ\n\n本文です。", { project: "Harbor" });
  await published("監視の一覧", "# 監視の一覧\n\n本文です。", { project: "Harbor" });
  const home = await published("コンピューターを作る", "# コンピューターを作る", {
    project: "Almanac",
    labels: ["home"],
  });
  for (const t of [
    "電気とトランジスタ",
    "論理ゲート",
    "足し算をする回路",
    "記憶する回路",
    "クロックとレジスタ",
    "命令を読む",
    "メモリとアドレス",
  ])
    await published(t, `# ${t}\n\n本文`, { project: "Almanac", parent: home.slice(3) });
  await published("潮見表の読み方", "# 潮見表", { project: "TideTable" });
  if (!only || /list|many/.test(only)) {
    const kinds = ["設計", "提案", "運用", "手順"];
    for (let i = 0; i < 80; i++)
      await issue(`${titles[i % titles.length]}（${i + 1}）`, {
        project: "Pier",
        key: "PIE",
        state: ["backlog", "todo", "backlog", "done", "in_progress"][i % 5],
        priority: ["none", "low", "medium", "high", "urgent"][(i * 3) % 5],
        labels: i % 3 ? [] : [kinds[i % 4]!, "Backend"],
        body: `- [x] 調べる\n${"- [ ] 直す\n".repeat(i % 4)}`,
        blocked_by: i % 11 === 10 ? [`PIE-${i}`] : undefined,
      });
    for (let i = 0; i < 9; i++)
      await published(`${titles[i % titles.length]}の説明`, `# ${i}\n\n本文`, {
        project: "Pier",
        labels: i % 2 ? [kinds[i % 4]!] : [],
        description: "説明",
      });
  }
  const mio = await person("Mio", "root");
  const front = (body: object) => post("/api/v1/fronts", { project: "Harbor", ...body });
  const said = async (answer: Promise<Response>) => {
    const r = await answer;
    const t = await r.text();
    if (!r.ok) throw new Error(t);
    return JSON.parse(t);
  };
  // Asked for: the milestone in the header, a choice at the left, a block at the right.
  await said(
    front({
      base: 0,
      asked: "公開までの進み具合を上に出して",
      what: "公開の進み具合をヘッダーに追加",
      steps: [
        {
          put: {
            id: "launch",
            show: "facts",
            items: [{ label: "公開", of: "issues", take: "done", where: { milestone: "公開" } }],
          },
          in: "header",
        },
      ],
    }),
  );
  await said(
    front({
      base: 1,
      asked: "マイルストーンで絞り込みたい",
      what: "マイルストーンの絞り込みを左に追加",
      steps: [{ put: { id: "goals", show: "pick", of: "issues", field: "milestone" }, in: "left", after: null }],
    }),
  );
  const three = await said(
    front({
      base: 2,
      what: "手順のページを左に追加",
      why: "公開の前に、手順のページを 5 回開いていました。",
      steps: [{ put: { id: "howto", show: "list", title: "手順", of: "pages", where: { label: "手順" } }, in: "left" }],
    }),
  );
  const four = await said(
    front({
      base: 3,
      what: "判断待ちを右ペインに移動",
      why: "レビュー待ちを、画面の上から見られるようになります。",
      steps: [{ put: { id: "ask" }, in: "right" }],
    }),
  );
  console.log(three.became, four.became, four.because);
  const dark = { colorScheme: "dark" as const };
  const ja = { locale: "ja-JP", timezoneId: "Asia/Tokyo" };
  const up = { viewport: { width: 834, height: 1194 } };
  const shots: [string, string, object][] = [
    ["desk", "/p/Harbor", { ...DESK, ...ja }],
    ["desk-open", "/p/Harbor?open=HAR-3", { ...DESK, ...ja }],
    ["desk-panel", "/p/Harbor?panel=ask", { ...DESK, ...ja }],
    ["ipad", "/p/Harbor", { ...TABLET, ...ja }],
    ["ipad-open", "/p/Harbor?open=HAR-10", { ...TABLET, ...ja }],
    ["ipad-dark", "/p/Harbor?open=HAR-1", { ...TABLET, ...ja, ...dark }],
    ["ipad-panel", "/p/Harbor?panel=ask&say=2", { ...TABLET, ...ja }],
    ["ipad-past", "/p/Harbor?panel=past", { ...TABLET, ...ja }],
    ["ipad-past-dark", "/p/Harbor?panel=past", { ...TABLET, ...ja, ...dark }],
    ["ipad-idea", "/p/Harbor?idea=4", { ...TABLET, ...ja }],
    ["ipad-idea-now", "/p/Harbor?idea=4&side=now", { ...TABLET, ...ja }],
    ["ipad-look", "/p/Harbor?look=1", { ...TABLET, ...ja }],
    ["ipad-arrange", "/p/Harbor?arrange=3", { ...TABLET, ...ja }],
    ["ipad-arrange-chosen", "/p/Harbor?arrange=2&block=ask", { ...TABLET, ...ja }],
    ["ipad-arrange-dark", "/p/Harbor?arrange=2&block=goals", { ...TABLET, ...ja, ...dark }],
    ["ipad-did", `/p/Harbor?did=${mio.tag}.changed.3`, { ...TABLET, ...ja }],
    ["ipad-up", "/p/Harbor", { ...TABLET, ...up, ...ja }],
    ["ipad-up-left", "/p/Harbor#left", { ...TABLET, ...up, ...ja }],
    ["ipad-up-panel", "/p/Harbor?panel=ask", { ...TABLET, ...up, ...ja }],
    ["ipad-up-arrange", "/p/Harbor?arrange=2&block=ask", { ...TABLET, ...up, ...ja }],
    ["phone", "/p/Harbor", { ...PHONE, ...ja }],
    ["phone-open", "/p/Harbor?open=HAR-10", { ...PHONE, ...ja }],
    ["phone-left", "/p/Harbor#left", { ...PHONE, ...ja }],
    ["phone-projects", "/p/Harbor#projects", { ...PHONE, ...ja }],
    ["phone-panel", "/p/Harbor?panel=ask", { ...PHONE, ...ja }],
    ["phone-past", "/p/Harbor?panel=past", { ...PHONE, ...ja }],
    ["phone-idea", "/p/Harbor?idea=4", { ...PHONE, ...ja }],
    ["phone-look", "/p/Harbor?look=1", { ...PHONE, ...ja }],
    ["phone-arrange", "/p/Harbor?arrange=2", { ...PHONE, ...ja }],
    ["phone-arrange-chosen", "/p/Harbor?arrange=2&block=ask", { ...PHONE, ...ja }],
    ["phone-did", `/p/Harbor?did=${mio.tag}.changed.3`, { ...PHONE, ...ja }],
    ["en", "/p/Harbor?open=HAR-10", { ...TABLET, locale: "en-US" }],
    ["en-panel", "/p/Harbor?panel=ask", { ...TABLET, locale: "en-US" }],
    ["en-idea", "/p/Harbor?idea=4", { ...TABLET, locale: "en-US" }],
    ["read", "/p/Almanac", { ...TABLET, ...ja }],
    ["list", "/p/Harbor/issues", { ...TABLET, ...ja }],
    ["list-dark", "/p/Harbor/issues", { ...TABLET, ...ja, ...dark }],
    ["list-open", "/p/Harbor/issues?open=HAR-1", { ...TABLET, ...ja }],
    ["list-asks", "/p/Harbor/issues?issues.waiting=true", { ...TABLET, ...ja }],
    ["list-picked", "/p/Harbor/issues?issues.milestone=公開&issues.label=運用", { ...TABLET, ...ja }],
    ["list-nothing", "/p/Harbor/issues?q=zzz", { ...TABLET, ...ja }],
    ["list-up", "/p/Harbor/issues", { ...TABLET, ...up, ...ja }],
    ["list-phone", "/p/Harbor/issues", { ...PHONE, ...ja }],
    ["list-phone-asks", "/p/Harbor/issues?issues.waiting=true", { ...PHONE, ...ja }],
    ["list-phone-picked", "/p/Harbor/issues?issues.milestone=公開&issues.label=運用", { ...PHONE, ...ja }],
    ["many", "/p/Pier/issues", { ...DESK, ...ja }],
    ["many-next", "/p/Pier/issues?page=2", { ...TABLET, ...ja }],
    ["many-state", "/p/Pier/issues?issues.state=backlog", { ...TABLET, ...ja }],
    ["many-phone", "/p/Pier/issues", { ...PHONE, ...ja }],
    ["list-pages", "/p/Pier/pages", { ...TABLET, ...ja }],
    ["list-pages-read", "/p/Almanac/pages", { ...TABLET, ...ja }],
    ["list-pages-phone", "/p/Pier/pages", { ...PHONE, ...ja }],
    ["list-pages-read-phone", "/p/Almanac/pages", { ...PHONE, ...ja }],
    ["list-en", "/p/Harbor/issues", { ...TABLET, locale: "en-US" }],
    ["state", "/p/Harbor/issues?open=HAR-1", { ...TABLET, ...ja }],
    ["state-dark", "/p/Harbor?open=HAR-4", { ...TABLET, ...ja, ...dark }],
    ["state-phone", "/p/Harbor/issues?open=HAR-1", { ...PHONE, ...ja }],
    ["state-did", `/p/Harbor/issues?open=HAR-1&did=${mio.tag}.moved.HAR-1.in_review`, { ...TABLET, ...ja }],
  ];
  for (const [name, path, screen] of shots) {
    if (only && !name.match(only)) continue;
    const page = await open(path, mio, { ...screen, deviceScaleFactor: 2 });
    await page.waitForTimeout(250);
    await page.evaluate(async () => {
      const moving = document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity);
      await Promise.allSettled(moving.map(({ finished }) => finished));
    });
    if (/^many|^list/.test(name) && process.env["LOOK_MENU"]) await page.locator(".menu > summary").click();
    if (/next/.test(name)) await page.locator(".parts").scrollIntoViewIfNeeded();
    if (/^state/.test(name) && !/did/.test(name)) await page.locator(".stands > summary").click();
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.close();
  }
});
