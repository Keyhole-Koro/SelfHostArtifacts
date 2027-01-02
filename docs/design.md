# CoDesk 設計

Codex CLI・Gemini CLI（と将来ほかのエージェント）が、HTML のページを公開して非公開 URL で見られるようにする。Claude の Artifact の自前版。Cloudflare（Workers・D1・R2）だけで動き、ドメインは設定で自由に決められる。

## 目標と範囲

できること:

- エージェントがローカルの HTML か Markdown（と付属ファイル）を公開し、URL を受け取る。同じ URL のまま更新し、版は残す
- ページはプロジェクトごとの木になり、読む、探す、コメントする、記入する、ブラウザで直すことができる
- 課題（やること）を同じ場所に置き、エージェントと GitHub が動かす。持ち主が決めることは、一覧のいちばん上に出る
- API キーなどを、エージェントに見せずに、人や使う場所へ渡す（秘密の受け渡しと金庫）
- 見られるのは、持ち主（root）と、招いた人だけ。非公開が既定で、公開リンクを出せるのは持ち主だけ

まだないもの: ページから使える共有のデータベース、ページから LLM を呼ぶ機能。

## 全体像

```
[Codex / Gemini / Claude]
   │ stdio MCP（または CLI）＋ skill
   ▼
[codesk（ローカルの npm パッケージ）] ── ローカルのファイルを読む・端末の秘密鍵で署名する
   │ HTTPS（署名付きリクエスト）
   ▼
[Worker]  APP_HOST（例: codesk.example.com）── D1（メタデータ）・R2（ファイル）
   ├ /api/v1/*        エージェント用 API（端末の鍵で認証）
   ├ /                ホーム（パスキーでログイン）
   ├ /p/:project      プロジェクトの画面
   ├ /a/:id           ページを読む画面（中身は /c/ の iframe）
   ├ /settings        自分のパスキー、人・端末・ゴミ箱など
   ├ /invite/:token   招待リンク
   ├ /issues/*        課題（やることの一覧・ボード・1 件ずつの画面）
   ├ /hooks/github/*  GitHub からの知らせ（課題を動かす。署名付き）
   └ /c/:token/*      ページ本体。外枠の sandbox iframe から読む
```

Worker は1つ、ホストも1つ。パスで振り分ける。サイトが別のアドレスに移ったときだけ、前のホストも同じ Worker が受ける（「アドレスを変えたとき」）。

### MCP はローカル（stdio）にする

Claude の Artifact ツールが `file_path` を受け取るのは、ツールがローカルで動いているから。リモート MCP にすると、エージェントは HTML の中身を丸ごとツール引数に載せることになり、大きいページでトークンを食うし、画像などのバイナリも送れない。

そこで、ローカルで動く `codesk` パッケージを1つ作り、次の入口を持たせる:

- `codesk mcp` — stdio の MCP サーバー。Codex・Gemini・Claude Code のどれにも同じ形で登録できる
- `codesk publish ./report.html` など — シェルから直接使う CLI。MCP を使わないエージェントや手作業用
- `codesk setup` — 初期設定（ログイン、MCP の登録、skills の配置）。「インストール」の節を参照

## 設定

ドメインは `wrangler.toml` の変数で決める。コードにドメインを書かない。サイトのホストは1つだけで、サブドメインのワイルドカードも別ドメインも要らない。

```toml
[vars]
APP_HOST = "codesk.example.com"
KEEP_VERSIONS = "0"              # 残す版の数。0 なら全部残す
FORMER_HOSTS = "pages.example.com" # 前のホスト（カンマ区切り）。アドレスを変えたことがあるときだけ書く
TRASH_DAYS = "30"                # 削除してから本当に消すまでの日数

# 秘密情報は wrangler secret put で入れる
# SESSION_SECRET / CONTENT_TOKEN_SECRET（deploy スクリプトが自動生成）
# GITHUB_READ_TOKEN（無くてもよい。PR の差分を出すときだけ。「PR の差分」を参照）
```

- `wrangler.toml` では `APP_HOST` を Workers の Custom Domain にする（DNS と証明書は Cloudflare が用意する）
- 個人の設定（実際のドメインやメールアドレス）は `wrangler.toml` に直接書かず、`wrangler.local.toml`（git 管理外）に分ける。リポジトリには例だけを置く

example.com なら `APP_HOST = "codesk.example.com"`。

### アドレスを変えたとき（`FORMER_HOSTS`）

サイトを `pages.example.com` から `codesk.example.com` に移したら、`APP_HOST` を新しいほうにし、前のホストを `FORMER_HOSTS` に書く。両方の Custom Domain が同じ Worker に届き、古いリンク、前のアドレスで作ったパスキー、つないであるパソコン、GitHub の webhook がそのまま働く。書かなければ、答えは 1 つも変わらない。`FORMER_HOSTS` にホスト名でないものや今のホストを書くと、起動時のエラーになる。

`loadConfig` の `origins` が、今のホストを先頭に、サイトのアドレスだったもの全部を持つ。引っ越しの途中だけ、これから移る先（`NEXT_HOST`、下の「デプロイ」）も最後に入る。ログインの画面は `NEXT_HOST` を数えない（`signInOrigins`）ので、その間も何も変わって見えない。リクエストの `config` は、届いたホストのもの（`atHost`）。だから Origin の照合や、答えに書くアドレスは、届いたホストに合う。

前のホストの答え（`site/moved.ts`）:

| 来たもの | 答え |
|---|---|
| `/api/v1/*`, `/hooks/*` | 今のホストと同じに動く。答えのアドレスは、聞かれたホストのもの。0.10.1 のコマンドは、つないだホストと違うアドレスを受け付けないため |
| `/secret/*` | 今のホストと同じに動く。受け取りの鍵が、このアドレスのブラウザにしかないため |
| `/auth/former`, `/auth/passkey/login/*`, `/assets/*`, `/.well-known/webauthn` | 前のアドレスのパスキーで入るためのもの（「認証」） |
| ほかの GET で、画面を開くもの、ダウンロード、ブラウザ以外 | 302 で、今のホストの同じパスとクエリへ。`#` から後ろはブラウザが付け直す。ブラウザが覚え込む 301 と 308 は、戻せなくなるので使わない |
| 開いたままのタブの中の iframe | 410。移ったことと、新しいアドレスを別のタブで開くリンクだけの小さな画面 |
| 開いたままのタブのスクリプトと、書き込み | 410、`x-refused: moved`、`x-moved: <今の origin>`。何もしていない |

- 転送先はいつも「今の origin + 届いたパスとクエリ」で、ほかのサイトへは行かない。前のホストではセッションを読まず、始めず、終わらせない
- `/api/v1` の答えには、どのホストでも `x-codesk-hosts: codesk.example.com, pages.example.com`（今のホストが先頭）が付く。`FORMER_HOSTS` がなければ付かない。`move.mjs` だけは、12-30 より前のサイトが付ける `x-rolltop-hosts` も読む（読まないと、名前を替える最初のデプロイが「知らないアドレスがある」と止まる）
- 署名はパスを対象にし、ホストを含まない。だから同じ鍵がどちらのホストでも通る。nonce は両方で合わせて 1 回だけ
- 保存してある文章は書き換えない。リンクを読む所（`pageLinks`、`markdownLinks`、`pageIdsIn`、課題のリンク）は `origins` の全部を自分のアドレスとして扱い、描くときは今のアドレスにする。HTML のページの中のリンクは、押したときに枠のスクリプトが今のアドレスに直す（`render/frame/link.browser.ts`）
- 課題につないだページは `issue_refs.page_id` で同じものと分かる。同じページを前と今のアドレスで書いても 1 つ

開いたままのタブ（`ui/moved.browser.ts`、`ui/frame/unsent.browser.ts`）:

- 送ったものは保存されない。フォームの下、編集の下の行、紙の中、画面の下に、移ったことと「新しいアドレスを開く」を出す。書いたものはその場に残し、新しいアドレスは別のタブで開く
- 別の画面へ移ろうとしたとき、書きかけがなければ新しいアドレスの同じ画面へ進む。あれば進まずにそう言う。ブラウザが持つ下書きは前のアドレスのもので、新しいほうからは見えないため
- スクリプトなしのフォーム（0.10.1 のコメントなど）は画面ごと移るので、送った言葉をコピーできる画面を返す。`Origin` が前のホスト自身のときだけ。ほかのサイトの言葉を自分の画面に出さない。読むのは 8 MiB まで。それより長ければ「何も変えていません」とだけ言う

コマンド（`packages/cli/src/moved.ts`）:

- 答えの `x-codesk-hosts` の先頭が、つないだホストと違うとき、そのホストに自分の鍵で軽い問い合わせを 1 つ送る（5 秒まで）。転送された先の答えは見ない。鍵が通り、そのホストも自分を先頭に挙げたときだけ、`config.json` の `host` を替え、標準エラーに 1 行出す。鍵も端末もそのままなので、vault も開ける。通らなければ何も言わず、10 分は試さない
- 確かめるのは、設定の間違いや途中の状態についていかないため。知らせはつないだホストから TLS で届くので、それ以上の証明にはならない
- 先頭以外のホストは `other_hosts` に控え、そのアドレスも自分のサイトのものとして受け取る。知らないホストのアドレスを渡されたら、断る前にサイトに 1 度聞く。引っ越しのあと最初に渡されるのが、新しいアドレスのことがあるため
- `vault-known-keys.json` の控えはホストごとなので、`host` を替える前に新しいホストの分へ写す。写さないと、すり替わった鍵が「初めて見る鍵」として通る。`login` でつなぎ直したときも、同じサイトだと分かれば写す
- `setup --host <新しいホスト>` は、まずつないであるホストに聞く。同じサイトなら、つなぎ直さない。つないであるホストがもう答えないか、サイトではない答えを返すときは、「そこへ移ったのか」を端末で人に聞く（既定は「いいえ」。端末がなければ止まる）。「はい」のあとで初めて、名指しされたホストに鍵で聞く。署名はホストを含まないので、別のサイトへ送ると、そのサイトがそれを使えてしまう。503 のような一時の不調は、なくなったとは見ない
- `issue connect` は、サイトのいまのアドレスを答えの `x-codesk-hosts` で確かめる。やめたアドレスへの webhook は、つながっているとは見ずに新しく作り、古いほうを消すように言う。その名前をほかの人が取ると、リポジトリの出来事がその人に届くため
- 時間を限って動くコマンド（`issue work`）は、引っ越しを追わない。呼んだプログラムを待たせないため

前のホストをやめると、そこへのリンク、そこで作ったパスキー、webhook は使えなくなる。

## パス

| パス | 内容 | 認証 |
|---|---|---|
| `/` | ホーム: 新聞の最新の号、判断を待っている課題、受け取るものと試すもの、プロジェクト、最近のページ | root・viewer |
| `/p/:project` | プロジェクトの画面 | そのプロジェクトを見られる人 |
| `/p/:project/issues`, `/p/:project/pages` | そのプロジェクトの課題とページの全部 | 同上 |
| `/p/:project/sprint`, `/p/:project/plan` | 動いているスプリント（`?n=1` で前のもの）と、次の計画 | 同上（変えるのは持ち主） |
| `/p/:project/review` | レビュー待ちの課題を 1 件ずつ見て、受け取るか戻す（`?issue=HAR-12`） | 同上 |
| `/p/:project/try` | 人が試すことの残りを、端末ごとに 1 つずつ（`?on=iPhone`） | 同上 |
| `/issues`, `/pages` | 全部のプロジェクトの課題とページ | root・viewer |
| `/search`, `/activity`, `/notifications` | 検索、最近の動き、通知 | root・viewer |
| `/a/:id` | ページを読む画面（最新版） | root・viewer |
| `/a/:id/v/:version` | 過去の版 | root・viewer |
| `/a/:id/diff`, `/a/:id/edit` | 版の変更点、編集 | root・viewer（編集は、そのページを直せる人） |
| `/account` | 名前、パスキー、ログイン中の端末（`/settings` も同じ画面。スマホでは設定の一覧） | root・viewer |
| `/settings/people`, `…/devices`, `…/external`, `…/trash`, `…/log`, `…/secrets`, `…/design`, `…/search` | 招待、端末、外部通信を許可したページ、ゴミ箱、記録、秘密の受け渡し、エージェントへの指示、意味で探す索引 | root |
| `/projects/:name` | プロジェクトの設定（説明、見せる相手、メンバー、マイルストーン、GitHub） | root |
| `/pair/:code` | `codesk login` の承認画面 | root |
| `/auth/login`, `/auth/passkey/*`, `/auth/link/:token`, `/auth/logout`, `/auth/from-public` | パスキーとログインリンク。最後は、公開ページのリンクがサイトの中へ出るときの通り道 | — |
| `/auth/former` | 前のホストだけ。そこで作ったパスキーを聞き、今のホストのログインリンクへ進む | — |
| `/auth/passkey-here` | 12-30 まであった画面のアドレス。`next` へ進む | — |
| `/a/:id/share`, `/a/:id/share/reset`, `/a/:id/share/off` | 公開リンクを作る・延長する／作り直す／止める（POST） | root（パスキーのセッション） |
| `/s/:id/:key` | 公開リンクの外枠（最新版だけ） | パスの中の鍵 |
| `/c/:token/*` | ページ本体の配信 | パスの中の署名付きトークン |
| `/c/!diagrams/frame.html` | サイトの画面の図を描く、見えない枠（「Markdown の中の図」） | — |
| `/diagrams?kinds=…` | 後から足した種類の図を描くスクリプト（JSON） | root・viewer |
| `/issues/:key`, `/issues/new` | 課題 1 件（`/issues/HAR-12`）、新しい課題。下の「課題（Issues）」 | root・viewer |
| `/hooks/github/:id` | GitHub の webhook の受け口（POST） | GitHub の署名（HMAC） |
| `/hooks/pages` | workflow の実行が書いたページの受け口（POST） | GitHub が実行に出すトークン（OIDC） |
| `/api/v1/*` | エージェント用 API | 端末の署名 |

## ページ本体の隔離

エージェントが書いた任意の JS が動く。管理画面と同じオリジンで配信するので、ページ本体は**オリジンを持たない（opaque origin）状態**で動かして隔離する。

- 外枠は `<iframe src="/c/<token>/index.html" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals">` で読む。`allow-same-origin` は**付けない**
- さらに `/c/*` の応答そのものに、同じフラグで `Content-Security-Policy: sandbox …` を付ける。誰かが `/c/...` を直接（iframe の外で）開いても、やはり opaque origin になる。これが一番大事な防御で、iframe の属性だけに頼らない

これで、ページの JS は:

- 外枠や管理画面の DOM に触れない
- cookie を読み書きできない（`document.cookie` は使えない）
- `/api` を呼んでもセッション cookie が付かない（opaque origin からのリクエストはクロスサイト扱い。セッション cookie は `SameSite=Strict`）。API は端末の署名で認証するので、cookie だけで通る操作もない

代わりに、ページの中では localStorage・IndexedDB・cookie・Service Worker が使えない（例外が出る）。skill に「try/catch で囲み、なくても動くように」と書く。ページの状態を保存したい用途は v4 の共有 DB で受ける。

### トークン

- `/c/:token/` のトークンは HMAC で署名し、ページの id・版・有効期限（10分）を含む。外枠を開くたびに新しく作る
- トークンがパスの中にあるので、`styles.css` や `data.json` のような相対 URL はそのまま同じトークンの下で解決される。cookie が要らない
- 外枠（`/a/:id` と公開リンクの `/s/:id/:key`）の iframe のトークンには、リースの id（`l`）も入れる。外枠は開いている間、期限の2分前に `POST /a/:id/lease`（公開リンクは `POST /s/:id/:key/lease`）でリースを10分延ばす。期限を過ぎたトークンも、リースが切れていなければ配信する。だから iframe の URL は変わらず、中のページは読み直されない（2026-11-21 から。それまでは外枠が8分ごとに iframe を新しいトークンで読み直していて、開いた paper・スクロール・入力などページの状態が消えていた）。リースまで切れていたとき（長く眠っていた後など。枠の中に「期限切れ」の答えが来る）は、延ばし直してから、枠の中だけを開き直す。開き直すのは、読む人が今いるファイル（リンクで移った先、押したばかりのリンクの先）と、その中の場所。前は、枠を最初に開いたファイルへ戻り、その歩の `file` も書き換えていた（2026-12-27）
  - 延ばせるのは、トークンを作った本人（`u`）のセッションで、CSRF と Origin を確かめ、その人がまだページを見られるときだけ。見られなくなったりページが消えたりすると延びないので、URL は今までと同じく10分以内に止まる。公開リンクは配信のたびに nonce を確かめるので、止めればその場で読めなくなる
  - リースの行（`content_leases`）は最初の延長で作り、切れたものは日次処理で消す。リースの無いトークン（新しいタブ、編集画面）は10分で切れる
  - 新しいトークンを iframe に渡して `<base href>` を差し替える方法は採らない。ページ内の `#` へのリンクが別の URL に解決されて読み直しになり、SVG の `<use href="#…">` が外への参照になって消え、module・CSS の相対 URL や `location.href` から作った URL は古いトークンのままになるため
- 「新しいタブで開く」は `/a/:id/open?v=<版>`（公開リンクは `/s/:id/:key/open`）へのリンク。開くときにリースの無いトークンを作って `/c/` へ移す。`/a/:id/open` はセッションが要るので、リンクをコピーしても他の人には開けない
- `Referrer-Policy: no-referrer` で、外部 CDN にトークンが漏れないようにする

### `/c/*` の応答ヘッダー

- `Content-Security-Policy`: `sandbox …`（上記）に加えて、`default-src 'self' 'unsafe-inline' data: blob:`、script と style に許可リストの CDN（cdnjs, jsdelivr, unpkg, Google Fonts）、`connect-src 'self' <このサイト>`（と、そのページで許可したホスト）、`frame-ancestors 'self'`
  - `connect-src` には、このサイトのオリジンも名前で書く（2026-12-25）。Safari のエンジン（WebKit 27.2 で確かめた。26.0 は違う）は、sandbox の中のページにとっての `'self'` を自分のサイトと見なさなくなり、`fetch("data.json")` のような、ページが自分のファイルを読む通信を断る。Markdown のページ・編集画面・PDF も、文を `fetch` で読むので開けなくなっていた。スクリプト・画像・フォントなどは `'self'` のままで読める

### 外部への通信

既定では、ページのスクリプトから外へ通信できない（`connect-src` はこのサイトだけ）。プロンプトインジェクションを受けたエージェントが、ページに外部送信のコードを仕込むのを防ぐため。

止まるのは `fetch`・WebSocket・`sendBeacon`・画像・スクリプト・フォームなど CSP が扱う通信と、閲覧画面の枠の中での `location` の書き換え。CSP では止められない道が残る（2026-12-25 と 26 に Chromium で確かめた）。どれも、ページに書いてあることと、一緒に公開したファイルの中身を外へ出せる。サイトの cookie・API・設定には、どの道からも届かない。

- WebRTC。クリックなしで、TURN サーバーのユーザー名などに文を載せて送れる。`webrtc 'block'` は Chromium では効かなかった
- 人がページをクリックしたときに開く、新しいタブの住所
- 「新しいタブで開く」で開いたページの `location`。外枠がないので、クリックなしで別の住所へ移れる。先読みの決まり（`<script type="speculationrules">`）で、移らずに別の住所をブラウザに読ませることもできる。これを通しているのは `script-src` の `'unsafe-inline'` で、外すとページのスクリプトも止まる。枠の中と公開リンクでは、先読みは起きない
- 許可リストの CDN に置いたことにしたスクリプトや画像の住所。`cdn.jsdelivr.net/gh/…` のように、ページが好きな言葉を入れられ、CDN に届く

だから、信用できない人やサイトの文をそのまま読んで作ったページには、漏れて困ることを書かない。

- 外部 API を叩くページが必要なときは、`publish` の引数 `allow_connect: ["api.example.com"]` で許可する。ホスト名だけを受け付け、ワイルドカードは `*.example.com` の形だけ。`*` 単体は拒否する
- 許可は版ごとに保存し、`connect-src` に足す。ページの上の行に「外部と通信」と出て、「情報」に通信先が並ぶ。許可は公開するエージェントが自分で付けられるので、持ち主が見て気づくための印
- root は `/settings/external` で、許可しているページの一覧を見て外せる。外したら、次に公開されるまでその版も許可なしで配信する
- 画像・フォント・CSS の読み込み（`img-src` など）は今までどおり許可リストの CDN と `data:` だけ。外部の画像を使うときは、ファイルとして一緒に公開する
- `Access-Control-Allow-Origin: *`（opaque origin から `fetch('data.json')` や `<script type="module">` を読むと CORS になるため。認可はトークンでしているので問題ない）
- `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: private, no-store`

管理画面側（`/`, `/a/*`, `/settings` など）は、フォームの POST に `Origin` の検査と CSRF トークンを付ける。sandbox のページ自身がフォームを送っても、`Origin: null` になって弾かれる。

`allow-popups-to-escape-sandbox` は 2026-11-18 に足した。ないと、ページの中の `target="_blank"` のリンクで開いたタブも sandbox を引き継ぎ、そこで開いた別のページやログイン画面が opaque origin で動いて、パスキーのログインが「Failed to fetch」で失敗する。足しても、ページ本体は sandbox のままで、そのタブで `/c/*` を開いても応答の CSP で再び sandbox になる。新しいタブはページから見てクロスサイトなので、`SameSite=Strict` のセッション cookie は最初の読み込みに付かない（ログイン画面が出ることがある）。

### ページのファイルが画面に言えること、言えないこと

2026-12-27 にまとめた。ページのファイルは、だれが書いたものでもありうる（読んだ文に言われて、エージェントが書いたかもしれない）。枠の中のスクリプトは、画面へ `postMessage` で何でも言える（`render/messages.ts` の `artifact:…`）。枠にはオリジンが無いので、画面は「どの枠の窓から来たか」しか分からない。だから、言われたことは次の 3 つに分けて聞く。新しい言葉を足すときは、どれに入るかを先に決める。

- **だれが言っても聞くこと**（読む人が何も押していなくても）: 「来た」「どのファイルに居る」（`artifact:here`）、どこまで送ったか（`artifact:spot`）、アドレスの `#`（`artifact:hash`）、選んだ言葉と、箇所の位置。画面は、今の 1 歩に覚えるか、ボタンやカードの位置を合わせるだけ。何も開かず、何も閉じず、何も保存しない。値は 1 つずつ形と長さを確かめ、ファイルは、このページ自身の `/c/<トークン>/` の下のものだけを覚える
- **読む人が押したときだけ聞くこと**（ブラウザの `navigator.userActivation`。枠の中のクリックやキーは、外の画面にも数えられる）: 紙を開く、リンクをたどる、紙を手前に出す、履歴に 1 歩を足す（`#`、別のファイル）、箇所のカードを開く・閉じる、検索の欄へ行く（「/」）。押していないページが言っても、何も起きない
  - Escape だけは、ブラウザが「押した」と数えない。ページの言う Escape は、読む人が画面の側で最後に何かを押した後にそのページの中を押していて、キーがそのページにある間だけ、画面の上のものを 1 つ閉じる（「キーは、目のあるところにある」）。読む人が画面の上で開いたばかりのものは、ページの言葉では閉じない
  - 画面がページにキーを渡すのは、開くたびに 1 回。ページが自分でキーを引き寄せることはできない
- **サイトが自分で描いた文書だけが言えること**: 読む人の名前で保存されること。今は記入欄だけ（`artifact:fill-…`）。Markdown のページの文は、サイトの `doc.html` が描き、書いた人のスクリプトはそこでは動かない（DOMPurify）。この文書だけが、画面との「線」（`artifact:line`、下の「ブラウザで書くページ」）を持つ
  - 線は、**画面が最初のファイル（`doc.html`）のアドレスで開いた枠**の、最初の 1 本だけ。文書は、自分の文を描く前に線を開く。その枠の中で先に話せるものは、ほかに無い
  - Markdown のページにも、一緒に公開した HTML のファイルがありうる（ブラウザの編集画面からは絵しか足せないが、端末は何でも公開できる）。そのファイルは同じ `/c/<トークン>/` の下にあるので、トークンを知っている。だから、トークンを言えるだけでは信じない。画面が枠を**ほかのファイルで開いたとき**（そのファイルに居て読み直した、戻ってきた）は、線を受けない。記入欄はそこには無いので、失うものも無い（2026-12-27 に直した。その日の「ファイルも歩みと一緒に残る」で、枠が最初のファイル以外でも開くようになり、そのファイルのスクリプトが先に線を開けば、読む人の名前で文を保存できた。書けるのはそのページの文だけで、ファイルを公開した人は元からページを公開できるが、読む人の名前の版が残る）
  - 画面が自分で枠を別のファイルへ導くとき（「戻る」「進む」で別のファイルの歩みへ、覚えたファイルがもう無いとき）、記入できるページでは、枠を新しく作って、最新の版を開く（`pages/script/place.browser.ts` の `lead`）。線を待っている枠に、ほかのファイルを入れないため。文へ戻ったときは、新しい枠なので、すぐまた記入できる（前は「開き直されました。もう一度開いてください」と出た）。記入できないページ（HTML のページ、見るだけの人）では、今までどおり同じ枠の中で移る（白く瞬かない）
- **言える回数にも限りがある**。ページが場所を言うたびに、画面はブラウザの履歴に書く（`history.replaceState`）。Safari は、画面が履歴に書ける回数を 30 秒に 100 回までにしていて、超えると断る。ページがそれを使い切ると、画面自身のリンクが動かなくなる。だから、ページの言う場所（`artifact:here`・`artifact:spot`・`artifact:hash`）を書くのは、続けて 20 回まで、その後は 1 秒に 1 回（`pages/script/place.browser.ts` の `allowance`）。書けなかった分は、最後に言われた場所を 1 秒以内にまとめて書く。読む人が画面の上で何かを押したら、待たせている分をその場で書き、その次に言われた場所も待たせない（押した先で別の歩みになると、もう書けないため。「編集」を押したときの `artifact:where` の答えがこれ）。読む人が押して足す 1 歩（`#`、別のファイル）は、続けて 5 歩まで、その後は 2 秒に 1 歩。超えた分は、歩みを足さずに今の歩みに書く。値が変わっていなければ、書かない
  - ページが言う `#` が、画面自身のもの（下から出る紙やコメントの id。たとえばプロジェクトの一覧 `#projects`）なら、覚えもせず、アドレスにも書かない（2026-12-27 に直した。前は、覚えるだけは覚えていて、次に位置を書くときにアドレスに入った。スマホで読み直すと、その紙が上がった）
- **ページのファイルにできないこと**: 画面や設定の DOM と cookie に触る、サイトの API をセッションで呼ぶ（上の sandbox）。読む人が押していないのに、何かを開く・閉じる・履歴に 1 歩を足す。読む人の名前で何かを保存する

## 認証

### 人（ブラウザ）: パスキー

2026-10-17 に Google ログインからパスキーへ切り替え、Google ログインはそのあと削除した。デプロイする人が Google Cloud で OAuth クライアントを作る手間をなくすため。外部サービスの登録は一切要らない。

- 人は D1 の `users`（名前と役割）で表し、ログインはその人のパスキー（`passkeys`）で行う。メールアドレスは使わない
- 検証は `@simplewebauthn/server`（Workers で動く）。attestation は `none`、discoverable credential（`residentKey: required`）なので、ログインでユーザー名を聞かない。user verification は `required`
- challenge は D1 に置かず、署名付きの短命 cookie（5分、1回で消費）に入れる
- パスキーの JSON 処理は外部ライブラリなしで自前（`/assets/passkey.js`）。CDN を読まないので、管理画面の CSP は `script-src 'self' 'nonce-…'` のまま
- 1台の端末（またはパスワードマネージャー）に同じ人のパスキーは1つ（`excludeCredentials`）。別の端末からは `/account` で追加する

パスキーは、作ったホスト（rpId）のもの。サイトのアドレスが変わっても（`FORMER_HOSTS`）、次の 2 つの道で、前のパスキーのまま入れる。作り直さなくてよく、サイトもそれを勧めない。

- **1 度で入る**: 今のホストの `/auth/login` が、前のホストのパスキーを求める。前のホストの `/.well-known/webauthn` が今の origin を挙げているので、ブラウザがそれを許す（WebAuthn の Related Origin Requests）
- **前のホストを通る**: それができないブラウザは `SecurityError` を返す。スクリプトは前のホストの `/auth/former` へ進み（その前に、答えるかを `/health` で確かめる。答えなければ、その場でそう言う。このため、前のホストのパスキーを探せるログイン画面だけ、CSP の `connect-src` に前のホストが入る）、そこで同じパスキーを使うと、セッションは作らずに今のホストのログインリンク（2分・1回）へ進む。パスワードマネージャーの答え方はまちまちなので、「パスキーが見つからないとき」にも、この画面へのリンクがある

ブラウザは一度に 1 つのホストのパスキーしか探せない。だが、どのアドレスで作ったかを、人は覚えていないし、選ばされるのは面倒でしかない。だから**ログインのボタンは「パスキーでログイン」の 1 つだけ**で、探すホストはサイトが決める（`accounts/screens/former.ts` の `likeliestFirst`）。上から順に見る。

1. このブラウザが最後に使った、または作ったパスキーのホスト。cookie `__Host-codesk_passkey_of` に、ホスト名だけを覚える（`accounts/last-passkey.ts`）。ログアウトしても残る。前のホストのないサイトは覚えない
2. 同じ種類のブラウザが作ったパスキーのホスト。`passkeys.label` と、今のブラウザの `User-Agent` を比べる。Apple と Google のパスワードマネージャーは、同じパスキーをその人のほかの端末にも配るので、iPhone と iPad と Mac の Safari はひとまとめ、Chrome と Android もひとまとめに見る（iPad の Safari は、Mac だと名乗る）
3. オーナーのもの、次に、最後に使われたもの

- どのホストのものかは `passkeys.rp_id` に書く。作ったときと、使ったときに分かる。null は「まだ分からない」で、それを理由に断ることはない。前のホストのものだろうと見て、どのホストでも探せるようにする
- だれもパスキーを持っていないホストは、画面に出さない。前のホストのものがなくなれば、ログイン画面は、引っ越していないサイトと同じになる
- **外れたとき**は、下の「パスキーが見つからないとき」が自分で開く。ほかのホストのボタンはその中にある。上のボタンは同じホストを探すまま。ブラウザは「無い」と「閉じた」を同じ答え（`NotAllowedError`）で返すので、押すたびに次のホストへ移ると、うっかり閉じただけの人に、違うアドレスのものを聞くことになる
- ログインしていない人にも、どのホストを先に探すかは見える。そこから分かるのは、どの種類のブラウザで作ったパスキーが、どのホストのものか、まで
- 2026-12-30 に変えた。それまでは、ホストごとのボタンが並び（アドレスを 2 度変えたサイトでは、毎回 3 つから選ぶ）、前のパスキーで入った人には、今のアドレスのパスキーを作るかを、アドレスごとに 1 度聞いていた（`/auth/passkey-here`、`told_for`）。今のアドレスのパスキーは、`/account` からいつでも作れる。前のアドレスのものには、そこに「〜 で作成」と出る

- 今のホストは自分の全部のホストのパスキーを受け付け、前のホストは自分のものだけを受け付ける。`Origin` は届いたホストのものだけ
- 新しいパスキーは、いつも今のホストのもの。`excludeCredentials` には今のホストのものだけを入れる。前のものを持つ端末でも、新しいものを作れるように
- サイトのアドレスでなくなったホストのパスキーは、使えないものとして数える。使える最後の 1 つは外せない
- ブラウザが cookie を送らずに前のホストから来ることがある（Safari は、手で開いた前のアドレスからの転送でも送らない）。ドメインの違うホストの間でだけ起きる。`FORMER_HOSTS` があるとき、手で開いた `/auth/login` は「開いています…」を一度はさむ

### 人が増える経路

| 経路 | 使う場面 |
|---|---|
| 持ち主の招待リンク | 最初の持ち主。デプロイスクリプトが owner がいないとき（または `--owner-link`）に D1 へ直接作り、URL を表示する。1日・1回限り |
| 閲覧者の招待リンク | 持ち主が `/settings/people` で作る。7日・1回限り。開いた人が名前を入れてパスキーを作る |
| `codesk open` | 登録済みの PC から、端末の鍵で署名した使い捨てのログインリンク（2分・1回）を開く。承認した人として成果物を閲覧できるが、アカウント・設定・ペアリング操作はできない |
| QR コード | `/account` で使い捨てのログインリンクを QR にして表示し、スマホで読み取ってログインする。そのスマホでパスキーを足す |

招待リンクとログインリンクは、トークンそのものではなく sha256 だけを D1 に保存する。作った人に見せる画面は、作ったセッションだけが開ける封をした住所を持ち、リンクが使える間はもう一度見られる（「設定と共有」）。招待の受け付けは「招待を使用済みにする → ユーザーを作る（その招待を自分が使った場合だけ）→ パスキーを登録する」を1トランザクションで行い、同時に開かれても1人しか作られない。

ログインリンクは、開いた人を、それを作った人としてサインインさせる。自分のリンクを人に送りつければ、相手に自分の名前で書かせることもできる。そこで次のときは、だれとしてサインインするのかを見せて聞き、押すまでリンクを使わない。

- 別の人がサインインしている
- ほかのサイトから来た（`Sec-Fetch-Site` で見分ける）。このときブラウザは cookie を送らないので、だれがサインインしているのか分からない

同じ人がパスキーでサインインしていれば、そのセッションを残す。`codesk open` の閲覧専用に落とすことはない。

### 役割

| 役割 | できること |
|---|---|
| root（Owner） | すべて。人の招待と削除、端末の承認と失効、外部通信の許可の取り消し、ゴミ箱 |
| viewer | 一覧と閲覧、自分のパスキーの管理（`/account`） |

- 自分自身は削除できないので、持ち主が0人になることはない
- 人を削除すると、その人のパスキーとセッションも消え、次のリクエストから見えなくなる
- 最後の1つのパスキーは削除できない（先に別のパスキーを足す）
- セッションは D1 に保存し、`APP_HOST` 限定の cookie（`HttpOnly; Secure; SameSite=Strict; __Host-` プレフィックス）を発行する。有効期限は30日
  - `Strict` にするのは、sandbox のページからのリクエストに確実に付かないようにするため。CLI や QR コードで開いたリンクから来た直後はクロスサイト扱いで cookie が付かないので、ログイン直後は同じサイト内のページへ一度移ってから表示する
  - ほかのサイト（チャット、GitHub など）のリンクから来たときも同じで、「開いています…」の画面を一度はさむ。この画面と、パスキーでログインしたあとは、スクリプトが次の住所へ進む（`ui/going-on.browser.ts`、`accounts/passkey.browser.ts`）。アドレスの `#` から後ろはサーバーに届かないので、ブラウザが持っている分をスクリプトが次の住所に付ける。だから `/a/<id>#見出し` や `/issues/KEY#c-<id>` のリンクは、途中でログインをはさんでも、その見出しやコメントの所で開く。スクリプトの無いブラウザは `<meta http-equiv="refresh">` で進み、画面の上端で開く
  - ログインの画面は、戻る先にしない。パスキーでログインしたあとや招待でアカウントを作ったあとは、その画面を次の画面で置き換える（`location.replace`）ので、「戻る」はログインの前にいた所へ戻る。パスキーでログインしている人が `/auth/login` を開いたとき（開いたままだったタブ、ブックマーク）は、`next` の先（なければホーム）へそのまま進む。`codesk open` の閲覧専用のセッションには、今までどおりパスキーを聞く
  - ログアウトのあとの画面（`/auth/logout`）は、読み直しても、タブを復元しても、同じ「ログアウトしました」を出す。ログアウトするのはフォーム（POST、CSRF と Origin を確かめる）だけで、住所を開いただけではだれもログアウトしない。ログインしている人がこの住所を開くと、ホームへ進む。ほかのサイトから来たとき（cookie が付かないので、ログインしているかどうか分からない）は「ログアウトしました」とは言わず、ほかの画面と同じ道でホームへ進む
  - サイトに入る前の画面は、することが 1 つなので、開いたときからそこにキーがある（`autofocus`）。ログインは Enter でパスキーを聞き、招待は名前をそのまま打てて、秘密のリンクは Enter で表示する。ログアウトのあとと、使えなくなったリンクの画面は、ログインへのボタンにある。確かめるための画面（ログインリンクの「〜としてログインしますか？」、パソコンをつなぐ）には付けない。前の画面で押したキーが、そのまま答えになってはいけない
- `codesk open` で作るセッションは閲覧専用。アカウント、管理画面、端末承認はパスキーで作った通常セッションだけに許可する
- サインアウト（ほかのブラウザのものも）、パスキーの削除、端末の失効は、その前に頼まれていた途中のもの（パスキーの追加、使われていないログインリンク）も一緒に終わらせる。端末を失効すると、その人が `codesk open` で開いたセッションはすべて終わる（どの端末が開いたかは、セッションには残らない）
- ログイン、パスキー・ユーザー・端末の変更、成果物の公開・削除は追記専用の `audit_events` に記録し、`/settings/log` に表示する。トークン・コード・Cookie・本文は記録せず、180日を過ぎた行は日次処理で削除する

### エージェント（CLI / MCP）: 端末ごとの公開鍵

API トークンをコピーして貼る方式はやめる。`gh auth login` のように、ブラウザで承認したら端末の公開鍵が登録される方式にする。

1. `codesk login --host codesk.example.com` を実行すると、Ed25519 の鍵ペアを作り、秘密鍵を `~/.config/codesk/key`（パーミッション 600）に保存する
2. CLI は公開鍵と端末名（`codex-laptop` など）を送り、短いコード（`ABCD-1234`）と承認 URL を受け取る
3. ブラウザで承認 URL を開き、root でログインして、同じコードが表示されていることを確かめて承認する（viewer は端末を登録できない）
4. サーバーは公開鍵を D1 に登録する。CLI はポーリングで承認を受け取る

以降のリクエストは秘密鍵で署名する:

```
Authorization: Artifact-Sig key=<keyId>, ts=<unix秒>, nonce=<ランダム>, sig=<base64>
署名対象: METHOD \n パス?クエリ \n ts \n nonce \n sha256(本文)
```

- サーバーは `ts` のずれを5分まで許し、`nonce` を5分間記録して再送を拒む
- サーバーには秘密がない（漏れても公開鍵だけ）。端末ごとに管理画面から失効できる
- どの端末が作った版かを `versions.created_by` に残す

Codex と Gemini を同じ端末で使うなら、鍵は1つで共有する。分けたければ `codesk login --profile gemini` のようにプロファイルを分ける。

## API

`/api/v1/*`。すべて署名必須。

| メソッド | パス | 内容 |
|---|---|---|
| `POST` | `/api/v1/blobs/check` | `{hashes: [...]}` を受け、まだ届いていないハッシュを返す |
| `PUT` | `/api/v1/blobs/:sha256` | ファイル1つを生のまま送る。Worker は R2 へそのまま流し込み、R2 がハッシュを検証する |
| `POST` | `/api/v1/artifacts` | 新規作成。本文は `manifest`（JSON）だけ。参照するファイルが全部届いていることを確かめ、`{id, url, version, project}` を返す（`project` はページが入ったプロジェクト。0.10.1 から） |
| `POST` | `/api/v1/artifacts/closed` | 同じだが、初めから持ち主だけが見るページを作る（「ページごとの権限」。1.1.0 から） |
| `PUT` | `/api/v1/artifacts/:id` | 新しい版を作る。`base_version` が最新と違えば 409 と最新の版番号を返す |
| `GET` | `/api/v1/artifacts` | 一覧（更新日時の新しい順）。`?project=<名前>` でそのプロジェクトだけ、`?project=` で属さないものだけ |
| `PATCH` | `/api/v1/artifacts/:id` | 版を作らずに動かす。`{project}` で別のプロジェクトへ（下のページごと。`null` で外す）、`{parent}` で同じプロジェクトの別のページの下へ（`null` で一番上）、`{position}` で兄弟の中の何番目か（1 から） |
| `GET` | `/api/v1/projects` | プロジェクトとページ数（属さないものは `null`） |
| `GET` | `/api/v1/design` | 持ち主のデザイン指示の本文。全ページ向けと、`?project=<名前>` のプロジェクト向け。下の「デザイン指示」 |
| `GET` | `/api/v1/artifacts/:id/comments` | ページのコメント。スレッドの最初のコメントの後に、その返信が続く |
| `POST` | `/api/v1/artifacts/:id/comments` | `{body, reply_to?, quote?, resolve?}` でコメントか返信（端末の名前で）。`resolve` は返信したスレッドを解決にする |
| `PUT` | `/api/v1/artifacts/:id/text` | `{version, text, links}` で今の版の本文とリンクを入れ直す。版は作らない（`codesk reindex` が、0009 より前のページに使う） |
| `GET` | `/api/v1/search?q=` | タイトル・説明・本文に、言葉を全部含むページ（スペース区切り）。抜粋では見つかった所を `[[` と `]]` で囲む |
| `GET` | `/api/v1/artifacts/:id` | メタデータと版の一覧（版ごとに、ページの上に出る `source` も。`codesk status <URL>` が使う） |
| `GET` | `/api/v1/artifacts/:id/files/*path` | ファイルを読む（`?version=` で過去の版） |
| `DELETE` | `/api/v1/artifacts/:id` | ゴミ箱へ移す（`TRASH_DAYS` 日後に本当に消える） |
| `POST` | `/api/v1/sets` | 束（ページの組）を公開する。下の「束」 |
| | `/api/v1/issues/*` | 課題。下の「課題（Issues）」の表 |
| `POST` | `/api/v1/devices/pair` | `codesk login` の開始（これだけ署名なし。公開鍵を受け取りコードを返す） |
| `GET` | `/api/v1/devices/pair/:code` | 承認待ちのポーリング |

`manifest` の形:

```json
{
  "title": "Q3 売上ダッシュボード",
  "description": "地域別の売上推移",
  "entry": "index.html",
  "files": { "index.html": "sha256:…", "data.json": "sha256:…" },
  "allow_connect": ["api.example.com"],
  "base_version": 3
}
```

公開の流れ: `blobs/check` → 足りないファイルだけ `PUT /api/v1/blobs/:sha256` → `manifest` を `POST`（新規）か `PUT`（更新）。すでに届いているファイルは送らない。

### 束（ページの組）

1 つのビルドが、関係する何枚ものページを作ることがある（地図と、その流れごとの動画など）。フォルダ 1 つを 1 ページにすると、
動画は地図の中のファイルでしかなく、一覧・ツリー・検索・コメントに出ず、自分の URL も持たない。束はそれらを 1 枚ずつのページにする。

- ビルドはページのフォルダに `codesk-set.json` を書く。束の名前（`set`）と、ページごとの名前（`key`）・題・入口・親（束の中の別の
  ページの名前）・本文（script が描くページの検索用）、それに元のコミット（`source`）。
- `codesk publish <フォルダ>` はそれを見て `POST /api/v1/sets` に送る。束はプロジェクトと名前で、ページは束の中の名前で見つかるので、
  同じビルドをもう一度公開すると同じページ（同じ URL）が更新される。`--url` を付けると、その URL のページが束の一番上のページになる
  （`adopt`。今までの URL のまま束に入る）。
- どのページの版も、束のファイルを全部持つ。だから別のタブや公開リンクで開いても、ページからほかのページのファイルへの相対リンクが効く。
  ビューアでは nav.js が「束のほかのページの入口 → そのページ」の表を持ち、そうしたリンクを押すとそのページ（`/a/<id>#…`）へ移る。
- ページの版が増えるのは、そのページの入口・ページどうしが共有するファイル・題・説明・本文のどれかが変わったときだけ。
- 版には `source`（何から作ったか）を残し、ページの上に「from Harbor 4a9a5f5」のように出す。確かめはしない（ビルドの言い分）。
  版が増えなかったページも、そのビルドの `source` に書き換える。同じファイルを、今度はそのコミットから作ったので。
- 応答の各ページには、公開のあとでデータベースから読み直した今の版の `source`（ページの上に出るもの）を付ける。CLI はそれを
  「Each page's bar says: from …」と出し、今送ったビルドと違うことを言うページがあれば並べる。公開した側が、ブラウザで開かずに
  確かめられるように。1 枚ずつなら `codesk status <URL>`（MCP では `read` の見出し）。
- ビルドがもう作らなくなったページは消さず、応答の `left` で知らせる。`codesk publish --prune` を付けると、CLI がそれらを
  ゴミ箱に移す（30 日は戻せる）。
- ゴミ箱にあるページも、束の中の名前を持ったままでいる。ビルドがその名前のページをまた作ると、そのページがゴミ箱から戻り、
  同じ URL のまま更新される（応答では `restored`）。その名前に別のページを `adopt` したときは、そちらが名前を持ち、ゴミ箱の
  ページは束を抜ける。

D1: `page_sets`（id・project・key・title）、`artifacts.set_id`・`set_key`、`versions.source`（0020）。

### Worker の CPU 時間を使わない

Workers の無料プランは1回の処理あたり CPU 10ms まで。数 MB のファイルを Worker で multipart として解析したり、sha256 を計算したりすると、すぐに超える。

- ファイルは1つずつ生のまま `PUT` し、Worker は本文を読まずに `R2.put(key, request.body, { sha256 })` へ流す。ハッシュの検証は R2 がやるので、Worker の CPU はほとんど使わない（待ち時間は CPU 時間に数えない）
- `PUT /api/v1/blobs/:sha256` の署名は、本文のハッシュの代わりにパスの `sha256` を使う（本文と一致するかは R2 が確かめる）
- 配信も `R2.get()` の本文をそのまま応答に流す
- 署名の検証（Ed25519）、HMAC、パスキーの署名の検証（ES256 など）は Web Crypto のネイティブ実装で、どれも 1ms 前後

### 制限

- 1ファイル 25MB、1版 100MB、1版 500ファイルまで（画面キャプチャの一覧のような、画像の多いページが収まるように。files の JSON は500件でも D1 の1行に十分収まる）
- 拡張子から決めた Content-Type だけを許可（html, css, js, json, svg, png, jpg, webp, gif, woff2, mp4, pdf, txt, md, csv）
- 入口（`entry`）は `.html` か `.md`。`.md` は人がブラウザで書くページ（「ブラウザで書くページ」の節）。エージェントは新しいページを HTML で作り、`.md` はそのページを直すときだけ使う

## データ

### D1

```sql
create table artifacts (
  id text primary key,          -- 推測できないランダム ID（base32 16文字）。URL の /a/:id になる
  title text not null,
  description text,
  current_version integer not null,
  created_at text not null,
  updated_at text not null,
  deleted_at text,              -- ゴミ箱に入れた日時。TRASH_DAYS 日後に Cron で本当に消す
  share_nonce text,             -- 公開リンクの nonce。null なら公開していない
  share_expires_at text,        -- 公開リンクの期限
  project text,                 -- 0007。属するプロジェクト（1 つだけ）。null なら属さない
  parent text,                  -- 0008。同じプロジェクトの中の、上のページ。null なら一番上
  position integer not null default 0 -- 0008。同じ親を持つページの中の順番
);

create table versions (
  artifact_id text not null references artifacts(id),
  version integer not null,
  entry text not null,
  files text not null,          -- JSON: { path: { sha256, size, type } }
  label text,
  allow_connect text,           -- JSON: ["api.example.com"]。null なら外部通信なし
  text text,                    -- 0009。CLI が読んだページの本文。検索と版の比較に使う
  created_by text not null references devices(id),
  created_at text not null,
  primary key (artifact_id, version)
);

create table blobs (            -- 0025。R2 にあるファイル
  sha256 text primary key,
  size integer not null,
  kept_at text not null         -- いつから。どこからも使われないまま1日たつと、毎日の掃除で消える
);

create table spaces (           -- 0008。プロジェクトの説明と見せる相手。行の無いプロジェクトは everyone と同じ
  name text primary key,        -- artifacts.project と同じ名前
  description text,
  access text not null default 'everyone',  -- everyone | members
  created_at text not null
);

create table space_members (    -- 0008。Members only のプロジェクトを見られる人と、ブラウザから並べ替えられる人
  space text not null references spaces(name) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  role text not null,           -- viewer | editor
  primary key (space, user_id)
);

create table links (            -- 0009。今の版が指すページ
  from_id text not null,
  to_id text not null,
  primary key (from_id, to_id)
);
-- 0009。今の版のタイトル・説明・本文の全文検索
-- create virtual table page_text using fts5(id unindexed, title, description, body, tokenize = 'trigram');

create table comments (         -- 0010。ページのコメント。reply_to が null ならスレッドの最初
  id text primary key,
  artifact_id text not null,
  version integer not null,     -- 書いたときの版
  reply_to text,
  author_user text,             -- 人なら users.id
  author_device text,           -- エージェントなら devices.id
  author_name text not null,
  body text not null,
  quote text,                   -- 本文の一部へのコメントなら、その文字
  resolved_at text,
  created_at text not null
);

create table page_chunks (      -- 0011。意味検索の段落（Vectorize の <id>:<n> の文字）
  artifact_id text not null,
  n integer not null,
  text text not null,
  primary key (artifact_id, n)
);

create table page_vectors (     -- 0011。Vectorize に入っている版と段落の数
  artifact_id text primary key,
  version integer not null,
  chunks integer not null,
  indexed_at text not null
);

create table devices (
  id text primary key,
  name text not null,
  public_key text not null,     -- Ed25519（base64）
  created_at text not null,
  last_used_at text,
  revoked_at text
);

create table pairings (         -- codesk login の承認待ち。10分で期限切れ
  code text primary key,
  name text not null,
  public_key text not null,
  approved_device_id text,
  expires_at text not null
);

create table users (            -- 人。2026-10-17 に members（メールアドレス）から移行
  id text primary key,
  name text not null,
  role text not null,           -- root | viewer
  email text unique,            -- 未使用（Google ログインの名残。SQLite は UNIQUE 列を消せない）
  created_at text not null
);

create table passkeys (         -- WebAuthn の公開鍵。1人に複数
  id text primary key,          -- credential id
  user_id text not null references users(id),
  public_key text not null,     -- COSE
  counter integer not null,
  transports text,
  label text not null,          -- "Mac · Safari" など
  created_at text not null,
  last_used_at text,
  rp_id text,                   -- 0032。作ったホスト。null は、まだ分からない
  told_for text                 -- 未使用（0032。12-30 まで、今のアドレスのパスキーを 1 度だけ勧めていた名残）
);

create table invites (          -- 招待リンク（sha256 のみ保存）
  token_hash text primary key,
  role text not null,
  created_by text,
  expires_at text not null,
  used_at text,
  used_by text
);

create table login_links (      -- codesk open の使い捨てリンク（2分）
  token_hash text primary key,
  user_id text not null references users(id),
  next text not null,
  expires_at text not null,
  used_at text,
  session_kind text not null     -- full | device
);

create table sessions (
  id text primary key,
  user_id text not null references users(id),
  csrf text not null,
  expires_at text not null,
  session_kind text not null     -- full | device
);

create table nonces (           -- 再送防止。5分で消す
  nonce text primary key,
  expires_at text not null
);

create table sends (            -- 0031。同じ送信で 2 つ作らないための鍵。1 日で消す（「待つとき、届かなかったとき」）
  id text not null,             -- ブラウザが送信ごとに作る鍵（フォームの `once`）
  user_id text not null,        -- だれの鍵か。ほかの人が作ったものへは導かない
  answer text,                  -- 最初の送信が導いた先のアドレス。null は、まだ処理の途中
  created_at text not null,
  primary key (id, user_id)
);

create table audit_events (     -- セキュリティ操作の追記専用ログ。180日保持
  id text primary key,
  event_at text not null,
  request_id text not null,
  actor_type text not null,     -- user | device | anonymous | system
  actor_id text,
  actor_label text,
  action text not null,
  target_type text not null,
  target_id text,
  result text not null,         -- success | denied | error
  ip_address text,
  user_agent text,
  metadata text                 -- 秘密値を含まない小さな JSON
);
```

### R2

- キーは内容ハッシュ: `blobs/<sha256>`。版の `files` がそれを指す
- 同じ内容は1回だけ保存される。どの版からも課題からも参照されなくなった blob は、Cron Trigger で毎日消す（届いてから1日は、これから使われるかもしれないので残す）
- どれが届いているかは `blobs` 表（0025）が覚えている。R2 には1つずつしか聞けず、1回の処理が D1 や R2 に聞けるのは、無料プランでは合わせて 1,000 回まで（2026-12-25 に [Limits](https://developers.cloudflare.com/workers/platform/limits/) で確認）。100ページ・500ファイルの束は、それを超えていた。表なら1回で済む。R2 から失われたファイルは、毎日の掃除が表からも消す。次の公開で送り直してもらえ、それを使うページも元に戻る
- 掃除は先に表から消し、それから R2 を消す。版を保存するときは、その束ねた書き込みの中で、ファイルがまだあることをもう一度確かめる（`stillKept()`）。調べてから保存するまでの間に掃除されたファイルを、版が指すことはない

### 削除と版の保存

- 削除は論理削除。`deleted_at` を入れるとページは見えなくなり、`/settings/trash` から戻せる。`TRASH_DAYS` 日後に、毎日の Cron が D1 の行と参照されなくなった blob を消す
- 版は既定で全部残す。中身のハッシュで重複を省くので、テキストの更新ではほとんど容量が増えない
- `KEEP_VERSIONS` を 1 以上にすると、Cron が各ページの最新 N 版だけ残して古い版を消す

## 秘密の受け渡し

2026-11-18 に足した。パスワードや API キーを、ページにも会話にも平文で出さずに人へ渡す。受け取る人のブラウザが鍵の組を作り、送る側（エージェント）はその公開鍵へ手元で暗号化する。Worker は公開鍵と暗号文を中継するだけで、平文を見ない。

1. エージェントが `secret_request`（CLI は `codesk secret request`）でリクエストを作る。受け取り用の URL `/secret/<token>` が返る。token は 256 ビットの乱数で、D1 には sha256 だけを置く
2. ユーザーが URL を相手へ送る。チャットやメールでよい
3. 相手がリンクを開くと、ブラウザが ECDH P-256 の鍵の組を作る。秘密鍵は取り出せない形（`extractable: false`）で IndexedDB に置き、公開鍵だけを送る。登録できるのは最初に開いたブラウザだけで、ほかのブラウザには「別のブラウザで開かれている」と出る
4. エージェントは `secret_status` で、開いた時刻・IP・ブラウザと、公開鍵の指紋（12 桁）を見る。指紋は CLI が公開鍵から自分で計算する。サーバーが鍵をすり替えても、相手の画面の数字と合わなくなる
5. `secret_send` が、ファイル（.env、JSON、テキスト）から値を読み、手元で暗号化して置く。結果には名前と指紋だけを返し、値は返さない
6. 相手の画面が暗号文を取り、秘密鍵で復号して表示する。「保存した」を押すと、サーバーの暗号文とブラウザの鍵を消す

- **暗号**: 送る側が使い捨ての P-256 鍵で ECDH → HKDF-SHA256（salt は送る側と受け取る側の公開鍵を続けたもの、info は `artifact-secret v1\0<id>`）→ AES-256-GCM（追加認証データも同じ）。別のリクエストへ暗号文を付け替えると復号できない。ブラウザ側のコードは `@codesk/shared/secret-crypto` で、`/assets/secret.js` と、Worker と CLI のテストが同じものを使う
- **ページと分けた理由**: ページは版を残し、消してもゴミ箱に残り、一覧に出て、中身を平文で置き、sandbox の枠で動く（鍵を保存できない）。秘密のリクエストは版を持たず、受け取り・削除・期限で暗号文をその場で消し、一覧は `/settings/secrets` にだけ出す。受け取る画面はサイト本体の画面（パスキーのログインと同じ CSP）
- **期限**: 既定 72 時間、最長 168 時間。Safari は 7 日使われなかったサイトのデータ（鍵）を消すため。毎日の Cron が期限切れの暗号文を消し、終わったリクエストは 30 日後に行ごと消す
- **受け取る人のアカウントは求めない**: 外の人にパスキーを作ってもらわずに済む。代わりに、受け取る前のリンクの横取りは、開いた時刻・IP・指紋を見てから送ることで防ぐ
- **守れないこと**: Worker を乗っ取られて偽の受け取り画面を配られる場合と、受け取る人の端末が乗っ取られている場合。Web で暗号化する仕組みに共通の限界

### 先に置くリンク（share）

2026-11-19 に足した。上の流れは、相手が開くのを待ってから送るので、やり取りが 2 往復になる。share は、送る側が先に暗号文を置き、相手はリンクを開いて「表示する」を押すだけで読める。1Password の共有や Bitwarden Send と同じく、鍵はリンクの `#` の後ろに入れる（ブラウザは `#` の後ろをサーバーに送らない）。さらに、最初に開いたブラウザだけが読めるようにする。

1. エージェントが `secret_share`（CLI は `codesk secret share`）を呼ぶ。CLI が 32 バイトのリンクの秘密を作り、HKDF-SHA256（salt なし、info `artifact-secret share v1`）で AES-256-GCM の鍵にして、値を暗号化する（内側の封筒）。Worker には内側の封筒だけを送り、リンク `/secret/<token>#<リンクの秘密>` を受け取る
2. ユーザーがリンクを相手へ送る
3. 相手がリンクを開くと、画面は「表示する」ボタンを出すだけで、何も登録しない。チャットやメールの下見（プレビュー、ウイルス検査）もリンクを開くため
4. ボタンを押すと、ブラウザが `#` からリンクの鍵を作り、ECDH P-256 の鍵の組を作って、どちらも取り出せない形で IndexedDB に置く。公開鍵を送る
5. Worker は、内側の封筒を、その公開鍵あての封筒 v1（上と同じ暗号）で包み、内側の封筒と置き換える。登録と置き換えは 1 つの更新で行い、行がまだ内側の封筒を持っているときだけ通るので、同時に押しても 1 台だけが勝つ
6. ブラウザは包んだ封筒を取り、自分の秘密鍵で開き、リンクの鍵で内側を開いて表示する。`#` はアドレスバーから消す。同じブラウザなら、あとで `#` なしで開いても読める

- **守れること**: 開かれる前は、サーバーにあるのはリンクの鍵がないと開けない暗号文だけ。開かれたあとは、リンクを手に入れても、そのブラウザの秘密鍵がないと開けない。ほかのブラウザは登録で断られる
- **守れないこと**: 相手より先にリンクを開いた人は読める（1Password の共有と同じ）。`secret_status` と `/settings/secrets` に開いた時刻・IP・ブラウザが出るので、違えば消して作り直す。Worker を乗っ取られた場合は、上と同じく守れない
- **D1 に残るもの**: 開かれる前の内側の封筒は D1 に入る。D1 の Time Travel で過去の状態に戻すと読めるが、それでもリンクの秘密がないと開けない
- **指紋は使わない**: 送る前に相手を確かめる手順がないため。確かめたいときは `secret_request` を使う
- **`PUT /api/v1/secrets/:id/sealed` は share には使えない**（409 `share_mode`）。`GET /secret/:token/sealed` は、開かれる前は 409 を返し、内側の封筒を渡さない

| パス | 認証 | 内容 |
|---|---|---|
| `GET /secret/:token` | URL のトークン | 受け取る画面 |
| `GET /secret/:token/state` | 同上 | 状態と、登録された公開鍵 |
| `POST /secret/:token/claim` | 同上と Origin | 公開鍵を登録する（1 回だけ。P-256 の点か確かめる）。share はここで暗号文を包む |
| `GET /secret/:token/sealed` | 同上 | 暗号文。最初に取られた時刻を記録する |
| `POST /secret/:token/received` | 同上と Origin | 受け取った。暗号文を消す |
| `POST /api/v1/secrets`、`GET /api/v1/secrets` | 端末の署名 | 作る（`share` を付けると先に置くリンク）、一覧 |
| `GET /api/v1/secrets/:id`、`DELETE /api/v1/secrets/:id` | 端末の署名 | 状態、消す |
| `PUT /api/v1/secrets/:id/sealed` | 端末の署名 | 暗号文を置く（開かれたあと 1 回だけ） |
| `POST /settings/secrets/:id/delete` | root | 消す |

```sql
create table secrets (          -- 0005_secrets.sql
  id text primary key,
  token_hash text not null unique,  -- 受け取り用 URL のトークンの sha256
  label text not null,              -- 受け取る人に見せる名前（秘密ではない）
  created_by text not null,         -- 端末 id。端末を失効しても記録は残すので外部キーは付けない
  created_at text not null,
  expires_at text not null,
  claimed_at text, claim_ip text, claim_user_agent text,
  public_key text,                  -- 受け取る人の公開鍵（P-256、raw を base64url）
  sealed_at text,
  ciphertext text,                  -- 暗号文（JSON）。終わったら null
  opened_at text,
  finished_at text,
  finished_by text                  -- recipient | owner | device | expiry
);
-- 0006_secret_share.sql
alter table secrets add column mode text not null default 'request';  -- request | share。share は開かれるまで ciphertext に内側の封筒
```

## 金庫（vault）

2026-11-19 に足した。API キーやパスワードを、持ち主の鍵と端末の鍵でしか開けない形で保管する。Worker に置くのは暗号文・公開鍵・包んだ鍵だけで、平文も秘密鍵も持たない。

受け渡し（上の節）は「外の人に 1 回渡す」もので、金庫は「自分の端末とエージェントが何度も使う」もの。エージェントは値を見ずに、決めたコマンドの標準入力か 600 のファイルへ流す。

### 鍵の重ね方

| 鍵 | 何を包むか | 秘密鍵の置き場所 | Worker に置くもの |
|---|---|---|---|
| 非常用の鍵（recovery key） | 持ち主の鍵 | 1Password か紙。`codesk vault init` が 1 回だけ表示する | なし |
| 持ち主の鍵（owner key、P-256） | コレクションの鍵 | どこにも平文で置かない。復旧のときだけメモリーに置く | 公開鍵と、非常用の鍵で包んだ秘密鍵（`vault_owner_key_wraps`） |
| 端末の鍵（P-256。署名の Ed25519 鍵とは別） | コレクションの鍵 | OS のキーリング（libsecret / Keychain / Credential Manager、`@napi-rs/keyring`）。使えなければプロファイルの `vault-key.json`（600）。`CODESK_KEYRING=file` で強制 | 公開鍵（`vault_members`） |
| コレクションの鍵（P-256） | 秘密ごとのデータ鍵 | 使うときだけメモリーに置く | メンバーごとに包んだ秘密鍵（`vault_grants`）と公開鍵 |
| データ鍵（AES-256、版ごと） | 値 | 使うときだけメモリーに置く | コレクションの公開鍵で包んだもの（`vault_versions.wrapped_dek`） |

- 公開鍵へ包むのは受け渡しと同じ封筒 v1（使い捨ての P-256 で ECDH → HKDF-SHA256 → AES-256-GCM）。HKDF の info と追加認証データは `artifact-vault v1\0<用途>\0<コレクション>\0<版や相手>` で、別の場所へ暗号文を付け替えると開かない（`vaultContext`、`@codesk/shared` の vault.ts）
- 値は AES-256-GCM。追加認証データにコレクション・秘密の名前・版を入れる
- 非常用の鍵は 32 バイトの乱数を Crockford base32（I・L・O・U なし）13 組で表示する。HKDF-SHA256 で AES の鍵にして持ち主の秘密鍵（JWK）を包む
- 登録した端末の鍵が読めないとき（SSH 越しでキーリングが閉じている、など）は、新しい鍵を作らずに止まり、読めるようにする方法を伝える。別の鍵を登録するとその端末の grant が全部消えるため、作り直すのは人が `codesk vault key --replace` と書いたときだけ。Linux のキーリングは Secret Service と指定して開く。指定しないと `@napi-rs/keyring` は、Secret Service に届かないとき黙ってカーネルのキーリングを使い、そこの鍵は再起動で消える
- 最初の鍵は、同時に動くコマンドのうち 1 つだけが作る。プロファイルの `vault-key.lock` を取れたものが作って登録し、ほかは待ってその鍵を使う（それぞれが作ると、サイトに残る鍵と端末に残る鍵が別になりうる）
- 読める相手を足すときは、コレクションの秘密鍵を相手の公開鍵へ包み直すだけ（秘密を 1 つずつ包み直さない）。端末を外したときは、コレクションの鍵を作り直し、残るメンバーに包み直し、生きている版のデータ鍵も新しい鍵で包み直す（`rotate`）

### 流れ

1. `codesk vault init`（持ち主が 1 回）: 端末の鍵を作ってキーリングへ、公開鍵を登録。持ち主の鍵を作り、非常用の鍵で包んで置き、非常用の鍵を表示する
2. `codesk vault create <collection>`: コレクションの鍵を作り、この端末と持ち主の鍵に包んで置く。コレクションはプロジェクトと環境ごと（`harbor-prod`、`harbor-stg`）
3. `vault put`: 値をファイルから読むか生成し、新しいデータ鍵で暗号化、データ鍵をコレクションの公開鍵へ包んで、次の版として置く。読む権限は要らない（公開鍵だけで入れられる）
4. `vault use`: 端末の鍵で自分の grant を開き、コレクションの鍵でデータ鍵を開き、値を開く。流し先はファイル（600）か、下の「流せるコマンド」の標準入力。人が端末で `--reveal` を付けたときだけ表示する。MCP の `vault_use` はコマンドだけで、ファイルは書かない。読み出しは `audit_events`（`vault.read`）に残る
5. `vault grant <collection> <device>`: 相手の端末が `codesk vault key` で作った鍵の指紋（公開鍵の SHA-256 の 12 桁）を、`vault devices` の表示と見比べてから包む
6. `vault revoke`: grant を消して `rotate`。外した端末が読めた値は変えるよう促す。`list`・`rotate`・`revoke` は、読める相手を名前で出す（後の 2 つは指紋も）。知らない端末が混ざっていれば気づける
7. `vault recover --recovery-key`: 持ち主の鍵を開き、すべてのコレクションの持ち主向けの grant を開いて、この端末が開けないものを包み直す。grant があっても、今の鍵で開けなければ包み直す（前の鍵に宛てたものが残っていることがあり、サイトには見分けがつかない）。自分への grant は、コレクションの秘密鍵で付けた署名（`proof`）を見せた端末だけが置ける。1.0 までは誰でも置けた。開けない grant しか作れないので害はないと考えていたが、grant があるだけで一覧が読め、次の `rotate` でその端末にも新しい鍵が包まれるので、外した端末が自分で戻れた。外した端末も、鍵が替わるまでは前の鍵で署名できる。だから `revoke` の `rotate` は、外す相手を名指しする（`without`）

### API（`/api/v1/vault/*`、端末の署名）

| メソッド | パス | 内容 |
|---|---|---|
| `PUT` | `/members/me` | この端末の暗号化用の公開鍵を登録する。鍵を替えると前の grant は消える |
| `GET` | `/members` | メンバー（端末と持ち主）の一覧 |
| `GET` / `PUT` | `/owner` | 持ち主の鍵と包み。鍵は 1 つだけで、包みは足せる |
| `POST` / `GET` | `/collections`、`/collections/:name` | 作る（自分と持ち主の grant が必須）、一覧（この端末が読めるか付き）、詳細（自分の grant 付き） |
| `POST` / `DELETE` | `/collections/:name/grants`、`…/grants/:member` | grant を足す（他人には自分の grant、自分にはコレクションの鍵の署名が要る）、消す（持ち主は消せない。応答に rotate の材料） |
| `GET` / `POST` | `/collections/:name/rotation`、`…/rotate` | rotate の材料（残るメンバーと生きている版）、鍵の入れ替え（生きている版を全部包み直さないと 409。ほかの入れ替え、値の追加や入れ直し、読める相手の増減と同時なら、後のほうが何も書かずに 409 で、CLI は材料を読み直してやり直す。消して入れ直した秘密は名前も版も同じになるので、材料の `secret_id` で見分ける） |
| `GET` | `/collections/:name/owner-grant` | 持ち主向けの grant（復旧で使う。持ち主の鍵が無ければ開けない） |
| `GET` / `PUT` / `PATCH` / `DELETE` | `/collections/:name/secrets`、`…/secrets/:secret` | 一覧、新しい版（`version` は今の版 + 1。違えば 409）、台帳（説明・使っているもの）、秘密ごと削除 |
| `GET` / `DELETE` | `…/secrets/:secret/versions/:version` | 開くための材料（暗号文・包んだデータ鍵・自分の grant・コレクションの公開鍵。`latest` 可）、版の破棄 |

一覧・読み出し・台帳・破棄は、その時点のコレクションの鍵への grant を持つ端末だけ。`put` は端末であれば誰でも。端末を設定画面で失効すると `vault_members` も失効する（`revokeDeviceMembers`）。

### D1（0016_vault.sql）

`vault_members`（端末か持ち主。公開鍵）、`vault_owner_key_wraps`（持ち主の秘密鍵の包み。`recovery`、将来 `passkey:<id>`）、`vault_collections`（名前、公開鍵、`key_version`）、`vault_grants`（コレクションの秘密鍵をメンバーごとに包んだもの、`key_version` ごと）、`vault_secrets`（名前、説明、`used_by`、`current_version`）、`vault_versions`（`wrapped_dek`、`ciphertext`、`destroyed_at`）。破棄した版は行を残して値を空にする。

### 守れること、守れないこと

| 起きること | 結果 |
|---|---|
| D1 のデータが漏れる | 守れる。暗号文と包んだ鍵、公開鍵しかない |
| 端末を 1 台なくす | `revoke`（鍵の入れ替え）で以後は読めない。その端末が読めた値は変える |
| 端末もパスキーも全部なくす | 非常用の鍵で `recover` |
| Worker が乗っ取られ、持ち主や端末の偽の公開鍵を渡される | 前に使った鍵は守れる。端末ごとに `vault-known-keys.json` に控え、違う鍵を渡されたら `create`・`rotate`・`revoke` は止まる（2026-12-26。それまでは `rotate` が前からある値まで渡していた）。初めて見る鍵は指紋に「first seen here」と付くので、`grant` と同じように両方の画面で見比べる |
| Worker が乗っ取られ、コレクションの偽の公開鍵を渡される | そのあとに入れる値は守れない（`put` は公開鍵だけで包む）。前からある値は守れる |
| 端末そのものが乗っ取られる | 守れない。その端末が読めるコレクションは読まれる |
| エージェントが値を持ち出そうとする（MCP の道具だけで） | ほぼ守れる。流せるのは下の 4 つの使い方だけで、結果に値が入らない。ファイルと envfile の配達先は人が端末で作るものだけ。残るのは、行き先にその端末のログインで書ける他人の置き場（他人が IAM にこちらを足した GCP のプロジェクトなど）を選ばれること |
| エージェントが端末でコマンドを自由に実行でき、ファイルを書き換えられる | 守れない（端末の乗っ取りと同じ）。`--reveal` や `--out` を使える。ツールの設定ファイルや PATH を書き換えて行き先を変えられる。守りはエージェントの実行許可のほう |
| Worker が乗っ取られ、配達先を足される | envfile は守れる（その端末で人が足したものだけ書く）。gcp・github・wrangler・circleci は守れない（住所に署名がない）。届くのはその端末のログインで書ける所だけ |

### 流せるコマンド（`vault use --run` と MCP の `vault_use`）

2026-11-21 に絞った。前はコマンドの名前（gcloud・gh・wrangler・circleci）だけを見ていて、引数は自由だった。`gh gist create --public -` で外へ出せ、コマンドの標準出力はそのままエージェントに返っていた。

流せるのは、秘密を置き場へしまう次の 4 つの使い方だけ（`packages/cli/src/vault/pipes/` に 1 つずつある）。

| 使い方 | 足せるもの |
|---|---|
| `gcloud secrets versions add SECRET_ID --data-file=-` | `--project`、`--location`、`--account`、`--quiet` |
| `gh secret set NAME` | `--repo OWNER/REPO`（ホストなし、必須）、`--env`。組織・ユーザー・Copilot の secret（`--org`・`--user`・`--app`）は読める範囲が広いので入れない |
| `wrangler secret put NAME` | `--name` か `--config <絶対パス>/wrangler.{toml,json,jsonc}`（どちらか必須）、`--env` |
| `circleci context store-secret` | `--org-id ID CONTEXT NAME` か `github\|bitbucket ORG CONTEXT NAME`、`--skip-update-check` |

- 語ごとに確かめる（サブコマンド、位置引数、フラグ、フラグの値の形）。許可リストで、ほかは全部断る。値を表示するもの（`gh auth token`、`gcloud secrets versions access`、`--log-http`、`--debug`、`--no-store`）、ほかのファイルを読み込むもの（`--flags-file`、`--env-file`、`gh secret set -f`）、行き先を変えるもの（`--host`、`--token`、`--configuration`、`--repo HOST/…`、`--cwd`）が通らない。断るときは許される使い方を全部書いて返す
- 実行するのは、確かめた部品から組み立て直したもの。シェルは通さない。例外は Windows の `.cmd`（gcloud と wrangler がそう）で、`cmd.exe` でしか起動できないので、どの語も引用符で囲んで渡し、それでも `cmd.exe` が読み替える字（`"`・`%`・`!`・改行）のある語は断る。Windows で探すのは PATH のフォルダだけ（作業中のフォルダにある `gcloud.cmd` を起動しないため）。`CODESK_GCLOUD` の wrapper は使わない（それ自体が別のプログラムで、エージェントが書き換えうる場所に置かれがちなため。vault push は従来どおり使う）。メッセージに出すコマンドは、端末に貼っても何も実行されないようにシェル用に引用する
- 作業ディレクトリは毎回作る空の一時ディレクトリ。エージェントが作業する場所のファイルで行き先を変えられないようにするため。wrangler 4 は作業ディレクトリの `.env` を自分の環境変数に読み、そこの `CLOUDFLARE_API_BASE_URL` に値とログインを送る。gh は git の remote からリポジトリを選ぶ（なので `--repo` などが必須）
- 出力（標準出力・標準エラー）に値が入っていれば、その出力は丸ごと返さない。探す形は、そのままの値、空白を抜いたもの、1 行だけ（8 文字以上の行）、JSON・URL のエスケープ、16 進、base64（3 通りのずれ、URL 用も）で、どれも続いた 16 文字があれば当たりにする（途中で切れた一部も見つける）。短い値（3 桁の数字など）も探す。空白を抜いた出力（途中で折り返した値）と、二つの出力をつないだものも探す。64 KiB を超える出力も返さない。返すのは終了コードと、ツールの短いメッセージ（2000 文字まで）
- MCP の `vault_use` はファイルを書かない。0600 でも、同じユーザーで動くエージェントは読める。ファイルが要るときは、人が端末で `codesk vault use … --out` を使う（エージェントはそれを頼む）
- 残るもの: どのプロジェクト・リポジトリ・Worker に置くかはエージェントが選べる。その端末のログインで書ける所に限られるが、GCP は他人が自分のプロジェクトの IAM にこちらのアカウントを足せる（承諾が要らない）ので、そこへは置けてしまう

### まだないもの

- ブラウザで開く・入れる（パスキーの PRF で持ち主の鍵を開く）。`vault_owner_key_wraps.wrapped_by` に `passkey:<credential id>` の形を用意してある
- 人から値をもらう「受け入れるまで保留」のリンク
- 署名の鍵（`key.pem`）のキーリングへの移行。今回は暗号化用の鍵だけキーリングに置く
- `/settings` の一覧。いまは CLI と MCP の `vault_list` だけ

### 配達（vault push）

2026-11-19 に足した。秘密ごとに「どこへ配るか」を `種類://住所` で台帳に登録し、`codesk vault push` が遅れている配達先にだけ今の版を配って、何が届いたかを記録する。Secret Manager の置き換えではない。Cloud Run の起動は Secret Manager から読むままにし、金庫は正本と配達の元になる。

| 種類 | 書き方 | 流し方 | 確かめ方・記録 |
|---|---|---|---|
| Secret Manager | `gcp://<project>/<secret id>` | `gcloud secrets versions add … --data-file=-`（`CODESK_GCLOUD` で wrapper を指定できる） | 作られた版番号。`--no-verify` を付けなければ `versions access` で読み戻し、SHA-256 を比べて捨てる。`--format` に `[private]` を付ける（付けないと gcloud が読んだ値を自分のログに残す） |
| CircleCI の context | `circleci://<gh\|bb>/<org>/<context>/<VARIABLE>[?token=<collection>/<name>]`。GitHub App でつないだ組織は slug が無いので `circleci://<組織の id>/<context>/<VARIABLE>` | v2 API の `PUT /context/{id}/environment-variable/{name}`。token は金庫の秘密から読む（無ければ `CIRCLECI_TOKEN`）。どの秘密でも名指しできるので、CircleCI の token の形でないものは送らない | 読み戻せない。一覧の `updated_at` を記録 |
| GitHub Actions の secret | `github://<owner>/<repo>/<NAME>[?environment=…]` | `gh secret set NAME`（標準入力） | 読み戻せない。`gh secret list` の `updatedAt` を記録 |
| Cloudflare Worker | `wrangler://<worker>/<NAME>[?config=…&cwd=…]` | `wrangler secret put NAME`（標準入力）。Worker の新しいバージョンが出る。届け先は必ず住所の Worker で、いつも `--name` で渡す。`config` が別の Worker の設定なら、足すときも配るときも断る。`--env-file` に空のファイルを渡し、作業ディレクトリの `.env` を読ませない（`CLOUDFLARE_API_BASE_URL` で行き先を変えられるため） | `wrangler secret list` に名前があるか |
| 手元のファイル | `envfile:///絶対パス#KEY` | 600 のファイルの、そのキーの最後の行を `KEY=値` に置き換える（無ければ終わりに足す）。引用符は付けない（Docker の `--env-file` は引用符もエスケープも読まない）ので、改行・`#`・前後の空白のある値と、引用符で始まる値は断る | `util.parseEnv` で読み戻して比べる（値のハッシュは記録しない）。平文が残る唯一の口なので、登録に `--plaintext-ok` が要り、一覧に印が付く。書くのは、その端末で人が `codesk vault target add … --plaintext-ok` で足したものだけ（プロファイルの `vault-plaintext-targets.json` に控える。0.10.0 までに足したものは控えが無いので、その端末でももう一度足す）。シンボリックリンクは足すときに断り、あとでリンクに替わっても書かない。サーバーにしかないもの（別の端末で足した、または乗っ取られた Worker が足した）は書かずに `failed` にする。MCP の `vault_target` では足せない |

- 値が端末の外へ出るのは配達先への入力（標準入力か TLS の本文）だけ。引数・ログ・MCP の結果には出ない。ツールのメッセージに値（の続いた 16 文字）が入っていれば、結果にも配達の記録にも載せない。メッセージを短くする前に確かめる。配達先の認証情報は Worker に置かず、gcloud・gh・wrangler はその端末のログインを使う
- `gh` は値の終わりの改行を、`wrangler` は終わりの空白を落とす。そのときは届いたと記録するが、確かめたとはせず、落ちたことを書く。`vault use --run` は、終わりに空白のある値を wrangler に渡さずに断る
- 配達先と配達の記録は D1（`vault_targets`・`vault_deliveries`、0017）に置き、どの端末からも同じ台帳が見える。配達先の住所は秘密ではないが、どこに何があるかは分かるので、grant のある端末にだけ返す
- push は配達先ごとに「記録の版」と「今の版」を比べ、遅れているものだけ配る（`--force` で全部）。`--dry-run` は値を開かずに予定だけ出す。失敗は結果に残して次へ進み、`failed` として記録する。値は届いたのに記録だけ残せなかったときは、`failed` とは記録せずにそう伝える（次の push がもう一度配る）。MCP の `vault_push` は既定で dry-run で、`apply: true` のときだけ配る
- `codesk vault import <collection> <name> gcp://…` は Secret Manager の最新の版を読んで金庫の版にし、配達先を登録して「届いた」と記録する。CircleCI と GitHub は値を読み戻せないので取り込めない
- push は Cloud Run を再デプロイしない。Secret Manager の新しい版は次のリビジョンから効く
- API: `GET /collections/:name/status`、`GET|POST /…/secrets/:secret/targets`、`DELETE /…/targets/:id`、`POST /…/targets/:id/deliveries`。監査は `vault.target_add`・`vault.target_remove`・`vault.push`（配達先と版と結果。値は含まない）

## 課題（Issues）

2026-12-23 に足した。やることの一覧をページの隣に置く。Linear や GitHub Issues のような外の課題管理の代わりに使えるもの。人とエージェントが同じ課題を読み書きし、pull request が状態を動かし、持ち主にしか決められないことは一覧の一番上に出る。

### 決まりごと

- 課題はプロジェクト（`artifacts.project` と同じ名前）に属し、プロジェクトごとに 1 つのキーと番号を持つ（`HAR-12`）。キーは最初の 1 件を作るときに名乗る（`--key HAR`）。番号は欠番のまま再利用しない
- 状態は 6 つ: Backlog、Todo、In Progress、In Review、Done、Canceled。人が決めた流れを強制はしない（どこからどこへも動かせる）
- ほかに持つもの: 優先度、ラベル（つづりはプロジェクトで 1 つにそろえる）、マイルストーン（目標と期日）、親と部品、ほかの課題とのつながり（blocks・related・duplicate）、作業中のブランチ、pull request・コミット・ページ・アドレスへのリンク、コメント、画像、履歴
- **消えるものを作らない**: どの変更も履歴（`issue_events`）に残る。説明を書き換えると、前の文が履歴から読める。削除はゴミ箱へ入れるだけで、`TRASH_DAYS` 日後に本当に消える
- **同時に変えても失わない**: 課題は `version` を持つ。変更は、読んだ時点の課題から組み立て、その `version` のままのときだけ 1 つの `batch` で書く。ほかの人が先に書いていたら、何も書かずに読み直して組み立て直す（8 回まで）。説明は、読んだときの文（`base`）と今の文と新しい文を 3 方向で合わせ、同じ所を変えたときだけ 409 で知らせる
- 作業の取り合い: エージェントが In Progress にするとき、別のブランチで進んでいる課題は 409 で断る（`take` で引き取る）。人は止めない

### 決めてほしいこと

- 質問はコメントの 1 種で（`asks`、選択肢つき。その 1 つを勧められる）、1 つずつ別々に決着する。課題の `decision_at` は「決着していない質問のうち一番古いものの時刻」で、質問から計算し直すので、ラベルのように付けっぱなしにならない。閉じた課題は待たない。開き直すとまた待つ
- 返事は、どの質問への返事か（`reply_to`）と、いつの文を読んだか（`as_of`）を持つ。質問が複数あるのに指していない、質問が書き換わっていた、もう決着していた、のどれも 409 にする。「はい」が別の質問への「はい」にならないため
- 決められるのは持ち主だけ。エージェントは、持ち主が会話の中で決めたことを `settles` で記録できる（持ち主の名前では書かない）。`codesk issue answer` は、持ち主が自分の端末から自分の名前で答えるためのもの

### GitHub

- リポジトリ（`my-org/app`）か持ち主（`my-org`）ごとに webhook の受け口を作る。秘密は `SESSION_SECRET` と受け口の id から作るので、D1 には無い。受け口ごとに、動かしてよいプロジェクトを 1 つに絞れる（絞らなければ全部）。フォークからの pull request は見ない（誰でも開けるため）
- 受け口は外からの入口なので、開けるのは持ち主だけ。`codesk issue connect` は、端末が頼み（`POST /hooks`）、持ち主がブラウザで承認し（プロジェクトの設定）、頼んだ端末だけが秘密を受け取って、`gh` で GitHub に webhook を足す。承認までは何が届いても 404、1 日承認されなければ消える。秘密は `gh` に標準入力で渡し、画面にも引数にも出さない。手で作るときは、設定の画面で作って、番地と秘密を GitHub に貼る
- `--autolink` を付けると、GitHub の自動リンクも足す（GitHub に書いた `HAR-12` が課題へのリンクになる）。サイトは GitHub に何も書かない。書くのは、その人の `gh` だけ
- どの課題のものかは、ブランチの名前・題・説明から読む。Linear の書き方に合わせた:

| 書き方 | つながり |
|---|---|
| ブランチか題に `HAR-12`、説明に `Closes`・`Fixes`・`Resolves HAR-12` | マージで課題が終わる |
| 説明に `Part of`・`Refs`・`Contributes to HAR-12` | 課題の一部。マージしても終わらない |
| 説明に `Related to HAR-12` | リンクするだけ。動かさない |
| 説明に `Skip HAR-12` | リンクしない |

- 状態は、その課題の pull request とコミットの全部から計算する（`standing`）。開いていれば In Review、下書きなら In Progress、終わらせるものが全部既定のブランチに入ったら Done。全部マージされずに閉じたら In Review から In Progress へ戻す
- 動かすのは、計算の結果が**変わったとき**だけ。だから人が手で決めた状態は、次に何かが起きるまで残る。順番が前後して届いた古い知らせは、人が決めた後のものなら、つなぐだけで動かさない
- workflow の実行（`workflow_run`）から課題を作れる。次の「実行から課題を作る」を参照
- webhook の無いときは `codesk issue sync`（手元の `gh` に聞いて同じ API に送る）

### PR の差分

2027-01-02 に足した。作ったものを受け取るとき、コードを見るには GitHub へ移って、戻って、ボタンを探す必要があった。PR の行に「2ファイル +12 −4」のボタンを置き、押すと同じ所に差分が出る（`issues/diffs.ts` が読み、`issues/diff-part.ts` が描く）。

- **番地は課題のもの**に `?diff=<リポジトリ>-<番号>` が付くだけ（`/issues/HAR-12?diff=app-251`、`/p/<名前>/review?issue=…&diff=…`）。「戻る」で課題に戻る。その課題の PR でないものは、番地に書いても出ない。レビューの画面では、「受け取る・戻す」の段が差分の下にも同じ所にある
- **見えるのは、画面にパスキーで入っている持ち主だけ**（`seesDiffs`）。招待された人、見るだけの端末のリンク、API、MCP には出さない。課題を見せてよい人と、コードを見せてよい人は違うので
- **読むためのトークン**は Worker の秘密 `GITHUB_READ_TOKEN`。1 つのリポジトリの Pull requests を読むことしかできないものを、持ち主が GitHub で作る。サイトは GitHub に何も書かないので、`gh` の鍵や GitHub App のような強いものは要らない。無い・切れた・そのリポジトリを読めない・聞きすぎた、を言い分けて、GitHub へのリンクを出す（`WhyNot`）。公開のリポジトリは、どのトークンでも読める。github.com でないものにはボタンを出さない（トークンをほかのサーバーへ送らない）
- **コードは置かない。** D1 にも R2 にも入れない。GitHub の答えを、データセンターのキャッシュに 2 分だけ置く（`caches`）。鍵に最新のコミットが入るので、push の後に古い差分は出ない。課題を開いたときに、閉じていない PR を 3 つまで先に読む（`readAhead`）ので、押したときにはもうある
- **1 度に 30 ファイル**。無料プランの 1 回 10 ミリ秒の CPU に収めるため。40 ファイルの PR で、読むのに約 1 ミリ秒、描くのに 2〜3 ミリ秒（2027-01-02 に手元の Node で測った。起動した直後の 1 回目は 14〜25 ミリ秒）。1 ページに開いておく行は合わせて 1,000 行まで、1 ファイル 400 行まで。残りは名前だけで、押すとその 1 ファイルだけを開く。lock ファイルと消えたファイルは、初めから畳む
- **秘密が入っていそうな名前のファイル**（`.env`・鍵・`credentials` など、`may-secret.ts`。Agent Deck と同じ決まり）は、名前だけ出して中身は出さない
- **行数**（`issue_refs.files`・`additions`・`deletions`）は、webhook と `sync` が伝える。まだなら「差分」とだけ書き、1 度読んだら覚える。push の後に行数を言わない知らせ（古いコマンド）が来たら、忘れる

### 実行から課題を作る

2026-12-30 に足した。アラートを調べる workflow のように、GitHub の上でひとりでに動くものの結果を、課題として残して持ち主に聞く。どの workflow かはプロジェクトごとの設定（`issue_run_rules`）で、リポジトリ、workflow のファイル、実行名の読み方（`alert-check {env} {id} | {title}`）、ラベル、質問と選択肢を持つ。

- **効くのは持ち主が「はい」と言ってから**: `codesk issue connect --workflow …` で端末が頼み（`POST /runs`）、持ち主がプロジェクトの設定で全部を見て許す。答えの無い頼みは 1 日で消える。変えるときも同じ道を通り、新しいほうを許すまで前のものが効く。頼み直すと id が変わるので、読んだものと違うものを許すことはない
- **入口は増えない**: 知らせは pull request と同じ受け口に、同じ署名で届く。受け口が 1 つのプロジェクトに絞られていれば、ほかのプロジェクトの設定は使わない
- 始まり（`requested`）で課題を作り、終わり（`completed`）で質問を付ける。失敗でも聞く。取り消し（`cancelled`）では聞かない。同じ題の課題が開いていれば、番号とリンクをコメントで足し、同じ質問が決着していればもう一度聞く
- **知らせは 2 回届くことも、前後することも、欠けることもある**: 先に届いたほうが、課題と `issue_runs` の行（リポジトリ・workflow・`{env}`・`{id}`）を 1 つの `batch` で書く。行がもうあれば作らない。聞いたことも同じ行に書く（`asked_at`）
- **外の人の文を入れない**: この課題はエージェントが読んでコードを直す。だから、実行から取るのは GitHub が決める値（番号・時刻・アドレス・結果）と題だけ。題は実行名から来るので、既定のブランチで、手・プログラム・時計（`workflow_dispatch`・`repository_dispatch`・`schedule`）が始めた実行だけを見る。`issues` や `pull_request_target` は、外の人が題を書いて始められる。`push` は、実行名を書かなければコミットの文が題になる。フォークも見ない。題は見えない文字を除いて 200 字で切り、文字のまま出す
- 書いた人は「GitHub」で、人でも端末でもない。エージェントには `by_agent` として伝え、持ち主や招いた人の言葉とは読ませない
- 1 つのプロジェクトで 1 日 30 件まで。超えた分は作らず、設定の「最後の知らせ」に出る。質問は、もう入っている実行なら上限の後でも付く
- **終わりも実行が伝える**（2026-12-31）: `over_name` に合う名前の実行は、同じ `{env}`・`{id}` の前の実行が片付いたと伝える。`issue_runs.over_at` に書き、その課題に載った実行が全部片付いたら Done にする。課題の側から「まだあるか」を GitHub に聞きに行くことはしない
- **途中も実行が伝える**（2027-01-02）: 見つけたものを自分で直す workflow は、どこまで進んだかを `step_name` に合う名前の実行で伝える。`{is}` は 3 つだけ: 自動で進んでいる（`on`）、持ち主の番（`turn`）、進めない（`stuck`）。設定に `step_name` があると、実行が終わっても聞かず、`stuck` のときだけ許された質問と選択肢で聞く。`turn` は、することが GitHub の側にある（PR をマージする）ので、選択肢の無い質問にする。次の段が来たら、その質問は答えなしで片付く
  - 遅れて届いた前の段が後の段を消さないように、実行の番号（`issue_runs.step_n`）が進むときだけ書く
  - 名前に入れるのは PR の番号だけ（`{pull}`）で、アドレスは実行のリポジトリから作る。題は文字のまま出す。名前で、ほかの場所へのリンクを持ち主に見せることはできない
- **説明はページに書ける**（`run-pages.ts`、2027-01-02）: 見つけたものの説明を、許された workflow（`page_workflow`）の実行が `POST /hooks/pages` に Markdown で送る。その実行名の課題に、ページが 1 つ付く（`issue_runs.page`）。もう一度送ると、同じページの次の版になる
  - **鍵は渡さない。** GitHub が実行に出す身分証（OIDC のトークン、RS256）を、GitHub の公開の鍵で確かめる（`core/github-token.ts`）。あて先（`aud`）がこのサイトで、リポジトリ・workflow のファイル・ブランチ・始まり方が設定のとおりのときだけ受け取る。鍵を GitHub に置くと、漏れたときに誰でも書ける。トークンは数分で切れ、どの実行かを偽れない
  - リポジトリは名前だけでなく番号（`issue_runs.repo_id`）でも見る。名前は、手放すとほかの人が取れる。番号と既定のブランチは、署名付きの知らせ（webhook）が課題を作ったときに覚える
  - **課題には、送られた文を 1 字も入れない。** 課題はエージェントが読んでコードを直すので、AI が外の人の文を読んで書いたものを混ぜない。ページの題も、許された形（`page_name`）と課題の題から作る。ページを読むエージェントには、誰も確かめていないことを先に言う（`by_run`）
  - **中身は読むものだけ**（`render/plain.ts`）: 文・表・コード・図と、許されたホストへのリンク。ページを描くのと同じ marked で読み、知らない種類は断る。リンクは `https://` の後のホストだけを見て、その後ろが `/`・`?`・`#` か終わりでないものは断る（`github.com&#46;evil.example` のような書き方に騙されないため）
  - 持ち主のしたことが先: 人が直したページ、消したページ、消した課題には書かない
  - 課題への登録とページの 1 版目は 1 つの `batch`。同時に 2 つ来ても、ページは 1 つ

### 緊急（`alarms/`）

2026-12-31 に足した。急ぐ課題が、ほかの判断待ちに混ざって 18 日待ったことがある。灰色の「緊急」の札と並び順では、急ぎだと伝わらなかった。

- **緊急は、優先度とは別の事実**（`alarms`、課題 1 つに 1 行）: 優先度の「緊急」はエージェントも付けられ、取り込みでも付く。それで帯が出ると、すぐに見慣れて効かなくなる。帯が出るのは、持ち主が画面で「緊急」にしたときと、持ち主が許した workflow の設定（`priority` が 1）から来たときだけ
- **帯は持ち主のどの画面でも一番上に出る**: ホームは全部を大きく、ほかの画面は 1 行（`alarmLine`、`ui/frame.ts`）。赤い枠は「ほかの人が進めている」、赤い塗りは「あなたの番」（持ち主あての質問か、持ち主が受け取るもの）。赤い丸は判断待ちの数でもう使っているので、丸にはしない。閉じるボタンは付けない
- **消えるのは片付いたときだけ**: 終わりを伝える workflow から来たもの（`watched`）は、その workflow か持ち主だけが閉じる。エージェントの `done` は断り（`alarm`）、pull request のマージでも Done にしない。直したものが、見つかった場所にまだ届いていないことがある。緊急でなくする（優先度を下げる）のは、どれも持ち主だけ
- どの画面でも数えるので、セッションの問い合わせに入れる（`ALARMS`）。表には緊急の行しか無く、課題の表は番号で引く
- 1 日 30 件の上限は、緊急とほかを別に数える。騒がしい workflow が、緊急を締め出さないようにするため

**鳴らす**（同じ日）。帯は、CoDesk を開くまで見えない。

- **CoDesk 自身が Web Push で鳴らす**: Agent Deck にも通知はあるが、動いている PC が要る。送るのは Worker（`alarms/push.ts`。RFC 8291 の暗号と RFC 8292 の署名を WebCrypto で書いた。ライブラリは足していない）。署名の鍵は最初の 1 台を足すときに作り、`SESSION_SECRET` で封をして `bell_key` に置く。その秘密を替えると鍵が読めなくなるので、鍵を作り直し、登録も全部消える（ホームの帯に「鳴る携帯やパソコンは、まだありません」と出る）。送り先は、ブラウザの会社の push サービスだけに限る（登録の住所はブラウザが言うので、どこへでも送れるようにはしない）
- **鳴らすかどうかは 1 か所で決める**（`alarms/ring.ts`）: 5 分ごとの Cron が緊急を見て、前に鳴らした後に起きたこと（見つかった・聞かれた・確認に回った）があれば鳴らす。課題を変える側は、何も知らなくてよい。同じ数分の間に続いたことは 1 回にまとまる。1 台にも届かなければ、次の 5 分でまた試す
  - 新しいことは、夜でもすぐ鳴らす。あなたの番のままなら、3 時間後に 1 回（ホームか課題を開いていなければ。22 時から 8 時は鳴らさない）と、毎朝 8 時。時刻は、最後に足したブラウザの時計で数える
  - 持ち主が自分で緊急にしたものは、知っているので鳴らさない。進めているだけの間も鳴らさない
  - 「朝8時まで鳴らさない」は帯を消さない。消すボタンを付けないのと同じ理由
- **鳴るブラウザ**（`bells`）は、持ち主がアカウントの画面で 1 台ずつ足す。ログアウトした（ほかのブラウザからログアウトさせた）ブラウザは鳴らなくなる。ログインの期限が切れただけなら鳴り続ける: しばらく使っていない携帯こそ、鳴らないと困る。押すと、パスキーでログインしてから課題が開く。何台かで鳴っても、内容は同じ
- iPhone と iPad は、ホーム画面に追加したサイトだけに通知を許す（iOS 16.4 から）。そのために `/manifest.webmanifest` とアイコンがある（`site/app.ts`）。service worker（`alarms/sw.browser.ts`）は通知を出すだけで、ページの取り寄せには手を出さない

### 画面

- 一覧は、プロジェクトのもの（`/p/<名前>/issues`）と、全部のプロジェクトのもの（`/issues`）。状態ごとに並び、見出しの数を押すとその状態だけになる。50 件ずつのページで読む。ラベル・マイルストーン・優先度・判断待ち・言葉で絞り込む。検索は課題とコメントの全文（`issue_text`、trigram。2 文字以下は `like`）。行を押すと、課題が横に開く
- `?as=board` はボード。Backlog から Done までの列に、課題が札で並ぶ。札をマウスか指で次の列へ運ぶと状態が変わり、下の端の行から元に戻せる。指では、札に少し触れたままにすると持ち上がる（すぐに動かせば、ボードが動くだけ）。列の中の順番は優先度と時刻で決まり、手では変えない。列に並ぶのは 30 件まで（Done は最近の 10 件）で、残りは列の見出しから一覧で読む。Canceled は一覧にだけ出る
- `/issues/:key`: 質問と返事、説明（チェックボックスはその場で押せる）、部品、リンク、履歴とコメント、横に状態など。決めてほしいものの数は、左端のプロジェクトの印に出る。`/a/:id` の「Links」に、そのページを指す課題も出る
- 2026-12-27 に、触って見つかった点を直した
  - **一覧かボードか**は、プロジェクトごとに、最後に選んだほうをそのブラウザが覚える（Cookie `issues.<プロジェクト>`。たたんだペインと同じく、スクリプトが書き、サーバーが読む。DB には置かない）。アドレスが `as=board` か `as=list` を言えばそれに従い、状態・判断待ち・ページ番号の付いたアドレスは一覧を指す。絞り込みは覚えない
  - **運んだ札**は、サーバーの返事が来るまで薄くなり、列の見出しの数はその場で合う。返事を待つ間に別の課題やほかの画面へ進んでも、「…を…にしました・元に戻す」は進んだ先の画面に出る（`ui/frame/said.browser.ts`）。そこから元に戻しても、その画面のまま「元に戻しました」と出る
  - **元に戻した札**は、長い列の見えない所へ戻っても、目に入る所まで列が動く
  - **キーだけで**: 札や行で Enter を押すと課題が横に開き、フォーカスは一覧に残る。次の Tab は横の課題の最初（状態）へ進み、課題の最後の Tab は一覧の次の行へ、Shift+Tab は同じ道を戻る（`ui/frame/keys.browser.ts`）。横の課題は HTML では一覧の全部の後ろにあるので、これが無いと 50 枚先だった
  - **メニューで選ぶラベル**（課題とページ）は、メニューを閉じたときに保存する。横を押しても、メニューの名前を押しても同じ。Escape は選びかけを捨てて閉じる（`ui/frame/menus.browser.ts`）。「適用」のボタンは、スクリプトの無いとき用に残る
    - **保存の答えを待つ間に、もう一度開いて選んだ分も保存する**（2026-12-27）。遅い回線では、「bug」を選んで閉じ（送る）、すぐ開き直して「urgent」も選んで閉じられる。2 回目に閉じたときは、フォームがまだ送っている途中なので何も送らず、答えが来るとフォームをサイトの状態に戻していたので、「urgent」は何も言わずに消えた。「保存」ボタンを押しても同じだった。送っている途中のフォームのメニューが閉じたら（かボタンが押されたら）、それを覚えておく（`tickNext`、`ui/frame/menus.browser.ts`）。答えの画面が出たとき、送った後に変えた分だけを、サイトの今の状態の上に値で入れ直し（`keepTicks`。箱は並びが変わるので、位置ではなく値で）、メニューが閉じていれば続けて送る。答えが来たときにメニューがまだ開いていれば、選んだ分はそのまま残り、閉じたときに送る。待つ間に Escape で捨てた分は、送らず、見せもしない
  - **最後の判断待ちに答えた一覧**は、「条件に合うものはありません。」ではなく「判断待ちはありません。」と言い、未完了の課題へのボタンを出す
  - **「課題をつなぐ」**の種類は「関連する課題」が最初（まちがって選んでも、状態が変わらない）。無い番号を入れると、その欄にフォーカスが戻る。つないだあとも、フォーカスは「課題をつなぐ」に残る
  - **課題の画面でも `c`** で次の課題を始められる（上の行の「＋」。同じプロジェクトが選ばれている）
  - **スマホのシート**は、上の端のつまみのほか、状態と題の行を下へ引いても閉じる（`ui/frame/sheet-head.browser.ts`。シートが先頭を見せているときだけ。上や横へ動く指は、これまでどおりスクロール）
- スクリプトが無くても、札を運ぶことのほかは全部動く（どの変更もただのフォームで、状態は横に開いた課題からも変えられる）。スクリプト（`ui/frame.browser.ts`）があると、変わった部分だけ差し替え、ほかの人の変更が 30 秒ごとに届き、書きかけは送るまでブラウザに残る。書いている最中の部分には触らない
- 見える範囲はページと同じ。Members only のプロジェクトの課題は、メンバーでない人には一覧にも検索にも、つながりや履歴の中の番号としても出ない。書けるのは、パスキーで入った持ち主とプロジェクトの editor。コメントは見られる人。端末（エージェント）は持ち主の代わりなので全部読める
- 本文は Markdown。自前の描画（`markdown.ts`）は、生の HTML を通さず、どんな文章でも長さに比例した時間で終わる（手元の PC で、ふつうの文章は 1 万字 1 ms・10 万字 7 ms、わざと重くした 10 万字でも 0.1 秒以内。「Worker の CPU 時間を使わない」の節を参照）。課題の番号は題の付いたリンクに、` ```mermaid ` のコードは図になる（「Markdown の中の図」）

### 作業中の会話

2026-12-27 に足した。エージェントとの会話を並べて見せるプログラム（Agent Deck など）が、どの会話がどの課題に取り組んでいて、いまどういう様子かをサイトに伝える。課題を開いた人は、どの PC のどのエージェントがどのブランチで進めているかが分かり、その PC の Deck が外から開けるなら、会話へ進める。

- **課題は変えない。** 伝えても、課題の状態もブランチも履歴も `updated_at` も動かない。課題に取りかかるのは今までどおり `codesk issue start`。課題の状態（`in_progress` など）を `--state` に書くと、400 `bad_state` で `codesk issue start <キー>` を案内する
- **エージェントの道具ではない。** MCP のツールにも skill にも無い。コマンドは `codesk issue --help` の最後に並べ、「Agent Deck のようなプログラムのためのもの」と書く。会話の中のエージェントが自分で名乗る話ではなく、会話を外から見ているプログラムが伝える話なので
- **記録は、伝えた端末のもの。** 鍵は（課題、端末、`session`）。`session` は、そのプログラムが会話に付けた名前（`[A-Za-z0-9:._-]`、200 文字まで）。`agent` は 1 語（`[a-z0-9._-]`、40 文字まで。`gpt-5.1` や `claude_code` が通るように `.` と `_` も採り、大文字は小文字に直す。招待された人にも見える欄なので、文は採らない）。ほかの端末の記録には触れられない。端末を取り消すと、その端末の記録と Deck の番地も同じ `batch` で消える
- **様子は 4 つ**: `asking`（持ち主に聞いている）、`waiting`（持ち主の番）、`working`、`idle`。`ended` は記録をその場で消す。並べる順もこの順で、同じなら長く続いているほうが先
- **言わなかったものは、前のまま。** `name`・`agent`・`branch`・`deck` は、省けば残り、`null`（コマンドでは `none`、名前は空の `--name`）で消える。名前は空白をまとめて 120 文字に切る
- **Deck の番地は origin だけ**（`deckOrigin`、`packages/shared/src/issues/work.ts`。コマンドもサーバーも同じ関数で確かめる）。パス・鍵（`#t=…`）・ユーザー名の付いたもの、その PC からしか開けないもの（`localhost`、`127.0.0.1` など）は断る。会話へのリンクは `<deck>/#s=<session>`、新しく始めるリンクは `<deck>/#s=new&issue=<キー>`（`codesk issue deck <番地>` で端末ごとに持つ、`devices.deck`）
- **前後して届いても、新しいほうが残る。** プログラムは会話が変わるたびにコマンドを別々に走らせるので、順番は保証されない。`at`（プログラムが見た時刻、ミリ秒）の付いた知らせは、すでにある記録の `told_at` より古ければ捨てる。サイトの時計より 5 分を超えて先の `at` は、サイトの時計に直す。秒で送られた `at`（10¹² より小さい数）は断る（1970 年の記録になるのを、作る側がすぐ気づけるように）。`at` の無い知らせは、いつも採る
- **1 台 40 件まで。** 41 件目は 409 `too_many`。1 つの文（`insert … select … where … on conflict do update`）で、数えるのと書くのを同時にする。先に数えてから書くと、同時に来た 2 つがどちらも通る
- **まとめて伝える**（`--all`）: その Deck の会話の全部。同じ Deck が前に伝えて今回は無いものは、終わったものとして消す。同じ PC の別の Deck のものは残す。課題が無い・別のプロジェクトのもの、欄の形が合わないもの（`bad_request`。様子の値が違えば `bad_state`。どちらも `message` に理由）は `skipped` に入れて、残りは採る。1 件の書きまちがいで全部を断ると、その PC の会話がどれも 13 時間後に音沙汰なしになり、7 日で消えるので。全体を断るのは、ファイルの形が違うときと、どの会話か（`key` と `session`）が書かれていないものがあるときだけ。プログラムは起動のときと 6 時間ごとにこれを送り、取りこぼしを直す
- **音沙汰のないもの**: 最後に聞いてから 13 時間（6 時間ごとの知らせ 2 回分と少し）たつと `stale`。PC が眠っているか、プログラムが止まっている。画面ではリンクにせず、列の最後に回す（API の `url` は残る）。7 日たつと、毎日の Cron が消す。ゴミ箱の課題が本当に消えるときも一緒に消える
- **招待された人に見せるのは少し**: どの PC の、どのエージェントが、どのブランチで、動いているか止まっているか（`working` か `idle`）だけ。会話の名前（話した中身から付く）、`session`、Deck の番地、持ち主を待っていることは見せない。API は端末（持ち主の代わり）だけが呼べる
- **`pulse` の `w`**: `GET /pulse` は `{v, w}` を返す。`v` は今までどおり課題が変わると変わり、会話のことでは変わらない（課題を映すプログラムが、会話のたびに一覧を読み直さないように）。`w` は `<件数>.<一番新しい変更の時刻>`、無ければ `-`。同じ中身の知らせ（生きている印）は `w` を変えない
- **`--json` で失敗したとき**: 課題のコマンドは、標準出力に `{"error":{"code":"…","message":"…"}}` を 1 行で出す（終了コードと標準エラーは今までどおり）。`code` はサイトのもの（`not_found`・`other_project`・`too_many`・`bad_state` など）、届かなかった・15 秒待っても返事が無いときは `network`、書き方のまちがいは `bad_args`。これを出さないコマンドは 1.0 より前のもの、とプログラムが見分けられる
- **書く行と読む行**（本物の D1 で測った。会話 46 件・PC 2 台、`packages/worker/test/issue-limits.test.ts`）: 知らせ 1 回で `issue_work` に 1 行を書く。読むのは、すでにある会話の様子が変わっただけなら 16 行、新しい会話なら 55〜60 行（その端末の件数を数えるのに、全部の端末の記録を 1 回なめる）、終わりは 12 行。40 件をまとめて伝えると約 1,200〜1,300 行。全部を読む（`GET /work`）と 272 行。`pulse` は会話 1 件につき 1 行増える（9 行が 53 行）。一覧は 45 件の会話で 113 行増えた（2,330 行が 2,443 行）。どれも問い合わせは 6 回まで

画面（2026-12-27）:

- **一覧の行とボードのカードに印**（`issues/work-marks.ts`、言葉は `issues/work-words.ts`）。行の 2 行目の先頭、キーの前に置く。聞いている会話は太い墨で「laptop が質問中」（laptop asks）、持ち主の番は墨で「laptop が返事待ち」（laptop awaits your reply）、動いているものはプロジェクトの色の点と PC の名前だけ、置いてあるものは輪と PC の名前、音沙汰のないものは様子によらず輪と「tower · 昨日から知らせがない」。カードのように 1 行に入らないところでは、「昨日から知らせがない」がまとまって名前の下に移り、間の点は出ない（点は言葉の前の余白に置いてあり、行の先頭に来ると印の端で切れる）。その 1 行にも入らないときだけ、途中で折る。2 件以上は、いちばん先の 1 件に「+1」。点と輪だけのものにも読み上げの言葉がある（「laptop で作業中」）。完了・中止の課題には出さない
- **表の行**では、印は題の下、題の書き出しにそろえる。題は印があっても無くても状態の記号の横から始まり、折り返す幅も同じ（印が出入りしても行が動かない）。幅の狭いところで表が行の並びになるときも同じ
- **全プロジェクトの一覧とボード**では、印の置き場所（`data-mark`）にその課題のプロジェクトの色相（`--h`）を持たせる。まわりにプロジェクトの色が無く、`--p` が墨になるので、そのままでは動いている会話の点が、聞いている・返事待ちの点と同じ黒になる。持たせるのは置き場所なので、印を入れ替えても残る
- **課題そのものの「判断待ち」と混ぜない。** 朱色は「読む人を待っている課題」の色なので、会話の印には使わない。英語の行では課題の印が「Waiting for you」なので、会話のほうは「waits for you」を避けて「awaits your reply」にした
- **課題の画面と、一覧の横のペインに「作業中の会話」。** 会話ごとに、名前、PC・エージェント・ブランチ、様子といつから。Deck の番地が分かっていて音沙汰もある会話は、行の全体が Deck へのリンク（新しいタブ、`rel="noopener noreferrer"`、`title` は「Agent Deck で開く」）。番地の無い会話と音沙汰のない会話は、リンクにしない。名前の無い会話は「laptop の会話」。完了した課題でも、課題の画面には出す
- **「Agent Deck で始める」は持ち主だけ。** `devices.deck` のある PC が 1 台ならそのままリンク（`<deck>/#s=new&issue=<キー>`。どの PC のどの番地で始まるかは `title` に「laptop · deck.example.com」と入れる。メニューが無いので、ほかに言う場所が無い）、2 台以上なら「どのパソコンで？」のメニューに PC の名前と Deck のホストを並べる。だれも取り組んでいない課題ではボタン、すでに会話があれば一覧の下に静かな「Agent Deck でもう1つ始める」。完了・中止の課題と、Deck を知らせた PC が無いサイトには出さない
- **招待された人**には、印は「動いている」か「置いてある」だけ（聞いている・持ち主の番は「動いている」に見える）。課題の画面では PC・エージェント・ブランチ・いつから。会話の名前もリンクも「始める」も無い。サインインしていない人には何も返さない
- **設定のパソコンの一覧**に、その PC の Deck の番地と「Deckを外す」（`POST /settings/devices/:id/deck/remove`、持ち主だけ、確かめてから）。外すと「Agent Deck で始める」に出なくなり、Deck が次に起動して番地を知らせると戻る。PC と会話の記録はそのまま
- **開いたままの画面は、印だけを入れ替える。** 画面の「何か変わった？」（`/pulse`、`/p/:project/pulse`、`/a/:id/pulse`）の答えに、今までの `pulse` と別に `marks`（その人に見える会話の `w`）を足した。`pulse` が同じで `marks` だけ違うとき、画面は `GET /issues/work`（画面に課題の全体が出ていれば `?all=<キー>`）で印の HTML をもらい、`data-mark="<キー>"` と `data-mark-all="<キー>"` の中だけを `morph` で入れ替える（`ui/frame/marks.browser.ts`）。一覧は読み直さない。印の置き場所の無い画面は何も取りに行かない
- **画面が読む行**（同じ測り方、会話 46 件）: 「何か変わった？」は持ち主で 55 行（会話 1 件につき 1 行）、招待された人で 170〜200 行（課題とプロジェクトを見るので 1 件につき 4 行ほど）。会話が無ければ今までと同じ。印を取りに行く 1 回は持ち主 278 行、招待された人 426 行で、問い合わせは 2 回（だれかを確かめる 1 回と、まとめた 1 回）。課題の一覧を読み直すと 2,500 行なので、その 10 分の 1

### レビュー済みの課題を、エージェントが自分で始める

2026-12-30 に足した。持ち主が課題を読んで「レビュー済みにする」を押すと、手の空いたエージェントが、言われなくてもその課題を始める。始める側は端末で動くプログラム（Agent Deck など）で、サイトは「次はどれか」だけを答える。サイトからエージェントを動かすことはない。

- **レビュー済みにできるのは、画面にパスキーで入っている持ち主だけ**（`isOwnerInPerson`）。`isOwner` は端末にも真になるので、これだけは別に確かめる。API にも MCP にも口は無い。課題はエージェントも書くので、エージェントが自分の書いた課題をレビュー済みにできると、だれも読んでいない仕事が始まる
- **読んだものについてだけ効く。** ボタンは、そのとき画面に出ていた課題の `version` を送る。読んでいる間に変わっていれば 409 `changed_since` で、読み直してもらう。レビュー済みになったあとで、持ち主でないだれかが題か説明を書き換えたら外れる（履歴に残る）。チェックボックス・優先度・ラベル・リンク・コメントでは外れない。始めるエージェントには、題と説明と持ち主の言葉だけに従い、ほかの人のコメントは参考にするよう伝える
- **1 回だけ効く。** `reviewed_at` は、状態が Todo でなくなると消える（`stateFields`）。始めたが出来ずに Todo へ戻した課題を、もう一度勝手に取ることはない。これが無いと、出来ない課題を夜じゅう取っては戻す
- 押せるのは Backlog と Todo の課題だけ。Backlog のものは Todo になる。持ち主が「判断待ちにする」で自分の一覧に置いていた課題は、読んだので一覧から外れる。エージェントの質問が開いていれば、答えるまで待つ
- **次の 1 件**（`takeNext`、`POST /next`）: 動いている[スプリント](#スプリント)の順、そのほかは優先度、レビューした順、番号の順に見て、始められる最初のもの。始められないのは、答えを待っている（`decision_at`）、先に終わるべき課題がある（`blocked_by`）、内訳が終わっていない、の 3 つ。渡すのと In Progress にするのは同じ `batch` で、2 台が同時に聞いても、同じ課題は 1 台にしか渡らない。負けたほうは次の課題をもらう。ブランチは課題のもの、無ければキーと題の英数字の語（48 文字まで。Deck が付ける名前と同じ）
- **返事が途中で失われても、課題は失われない。** 渡した直後に回線が切れると、課題は In Progress なのに、だれも手を付けていないことになる。無人で動くものなので、だれも気づかない。聞く側は問いに名前を付け（`--request`）、返事が無ければ同じ名前でもう一度聞く。サイトは端末ごとに、最後に渡した課題とその名前を持ち（`devices.took`・`took_for`）、同じ名前には同じ課題を返す
- **どの端末が始めるか**（`POST /takes`）: 端末が、自分で始めるプロジェクトの名前を言う（`devices.takes`）。言った端末の無いプロジェクトでは、ボタンも絞り込みの項目も出さない。押しても何も起きないボタンになるので。6 時間ごとに言い直し、13 時間黙った端末は「いまは動いていない」と扱う（作業中の会話と同じ数）。設定のパソコンの一覧にも出る。端末を取り消すと一緒に消える
- **エージェントへの言葉はコマンドの側に置く**（`packages/cli/src/issues/next.ts`）。中に `codesk issue ask …` のようなコマンドの名前があり、コマンドの版と合っていないといけないので。MCP のツール `issue_next` では、同じ話をツールの名前で言う。外に出ること（push・pull request・公開・デプロイ・移行・支払い・削除）は、説明かリポジトリの決まりが許していなければ、課題で聞いてから。終わったら In Review まで。Done にするのは持ち主
- `issue_next` は、持ち主に「レビュー済みのものを順にやって」と言われたエージェントのためのもの。名指しされた課題は、今までどおり `issue_update` で始める
- 画面: 説明のすぐ下に 1 段（一覧の横に開いたときも同じ）。押しても下のものは動かない。押す前は「レビュー済みにする」と、始めるパソコンの名前。押した後は「✓ レビュー済み」と、これから何が起きるか（「laptop のエージェントが、空きしだい始めます」「質問に答えると、始めます」「HAR-2 が終わると、始めます」）と「取り消す」。一覧とボードでは「レビュー済み」の 1 語。招待された人には、その 1 語だけ
- 一覧の絞り込みに「レビュー済み」「未レビュー」が出るのは、レビュー済みの課題が 1 つでもあるときだけ。無ければ、そのための行は 1 つも読まない。あるときは、まだ始めていない課題を数えるので、課題 3,000 件・未完了 300 件のプロジェクトの一覧で 8,450 行が 8,980 行になる（2026-12-30 に `runtime/` の D1 で測った）

### 作ったものを、1 件ずつ受け取る

2026-12-31 に足した。エージェントが作るほうは速く、人が確かめるところに課題がたまる。1 件ずつ課題を開き、PR とコメントを探し、状態を変えて一覧へ戻る、という手間を無くす画面。プロジェクトの「レビュー」（`/p/<名前>/review?issue=<キー>`、`issues/screens/receive.ts`）に、レビュー待ちの課題が 1 件ずつ出る。

- **受け取る人**（`issues.receiver`）は 1 件に 1 人。空なら持ち主。決めるのは持ち主だけで、そのプロジェクトを見られる人から選ぶ。その人が受け取るまで、持ち主の「待っている数」には入らない。人がサイトから消えると、持ち主に戻る（外部キーの `on delete set null`）
- **受け取る・戻すができるのは、画面にパスキーで入っているその人だけ**（`isReceiver`）。API にも MCP にも口は無い。エージェントが自分の仕事を受け取れると、だれも見ていないものがマージされる。持ち主も、ほかの人に頼んだものは、受け取る人を自分に戻してから
- **受け取る**と、マージを待つ PR が無ければ、その場で Done。あれば In Review のまま `accepted_at` を持ち、「マージ待ち」に移る。全部がマージされたと GitHub が伝えたとき（webhook か `sync`）に Done になる。題や説明が `Part of` だけの PR でも同じ。受け取った人は全部を見ているので、残りは無い
- **サイトは GitHub に何も書かない。** マージするのはエージェントで、`issue list --accepted` で受け取り済みのものを見つける。main へのマージまでは受け取った時点で了解済み。本番への公開は、これには入らない
- **見たものについてだけ効く。** ボタンは、そのとき画面に出ていた課題の `version` を送る。見ているあいだに変わっていれば 409 `made_meanwhile`。受け取ったあとに PR へ push があると（`issue_refs.head` が変わると）受け取りは外れ、もう一度その人の番になる。画面にはそう書く。main を取り込むだけの push でも外れる。何が変わったかは、GitHub に聞かないと分からないので
- **戻す**には、どこを直すかを書く（コメントになる）。課題に音沙汰のある会話があれば In Progress に戻し、その会話が続ける。無ければ Todo に戻し、持ち主が戻したものはレビュー済みにして、手の空いたエージェントが始める。ほかの人が戻したものは、持ち主が読むまで始まらない。エージェントを動かすのは持ち主だけなので
- **報告**（`issue edit --report`、`issue_update` の `report`）は、エージェントが引き渡すときに書く文。課題を In Review にし、コメントとして残る（`issue_comments.reports`）。レビューの画面はこれを最初に出す。無ければ、エージェントの最後のコメントを出し、頼んだこと（説明）を開いておく。報告があるときは、頼んだことは畳んでおく
- **順番**: 自分が受け取るもの、優先度、待っている長さ。取り消したものは、元の順番に戻る。左の一覧は「あなたが受け取る」「ほかの人が受け取る」「マージ待ち」の 3 つ
- **番地がどの課題かを言う。** `/review` だけで開くと、最初の 1 件の番地へ移る。読んでいる途中で急ぎの課題が来ても、画面が入れ替わらないように
- **ボタンはいつも同じ所**（`.decide`、下の端に貼り付く）。受け取ると、その場に次の課題が来る。続けて押しても次の課題は受け取らない（出てから 1 秒は押せない。質問に答えるときと同じ）。「受け取りました・元に戻す」の行は、ボタンの上に出す。「戻す」を開くと欄だけになり、書きかけはブラウザに残る
- 朱色の数は、読む人が受け取るものの数だけ。「レビュー」の場所は、プロジェクトにレビュー待ちが 1 つも無いときは出さない
- 課題の画面と一覧の横には「確かめる」（レビューの画面へ）を出す。前にあった「完了にする」はやめた。何を見て完了にしたのかが残らないので。状態のメニューからは、今までどおり Done にできる
- 用語: 「レビュー済み」（`reviewed_at`）は、始める前に持ち主が読んだこと。「受け取り済み」（`accepted_at`）は、作ったものを受け取る人が確かめたこと

### 人にしか分からないことを、試してもらう

2027-01-02 に足した。実機での手ざわりや見た目は、プログラムにもエージェントにも分からない。前は報告の中に「iPhone で見てください」と書くだけだったので、マージすると課題が完了になり、だれも試していないことが残らなかった。

- **試すこと**（`issue_tries`、`issue_update` の `tries`、`issue edit --tries-file`）は、エージェントが引き渡すときに挙げる。すること・うまくいくとどう見えるか・端末・開く所の 4 つ。1 つの課題に 10 個まで。挙げられるのは、課題が In Review か Done のときだけ（作っている途中のものは、試しても変わる）
- **答えるのは、受け取る人本人だけ**（`checkReceiver`）。受け取るのと同じ理由で、API にも MCP にも口は無い
- **答えるまで残る。完了の後も残る。** マージは、実機でどうだったかを何も言わないので。残りは `/p/<名前>/try`（`issues/screens/tries.ts`）に、端末ごとに、レビュー待ちのもの・古いものの順で並ぶ。持ち替えずに続けて試せるように、端末で分ける。答えた後の番地にも端末が入り、その端末の分が終わるまで変わらない（まだ答えていない間に、ほかの端末の分が増えて一番多くなると、次の自動更新でそちらが開く）。札の並びは名前の順で、残りの数では動かさない（押す所が指の下で入れ替わる）
- **何も止めない。** 試していなくても受け取れる。だから、プロジェクトの横の数（答えと受け取りを待つもの）には入れず、「試すこと」の場所とホームの節にだけ数を出す。入れると、急がないものが、急ぐものを隠す
- **「おかしい」はコメントになる**（1 行目に、何を試したかを引用で入れる）。コメントは作業中の会話に届くので、新しい届け方は要らない。レビュー待ちの間は課題を動かさない。ほかのことも試してから、まとめて「戻す」。その「戻す」には、もう書くことが無いので欄を出さない。受け取った後なら、ほかに押すものが無いので、その場で戻る（`handBack`）
- **取り消し**は、コメントごと消す。書いた文は、その欄の下書きに戻る（`data-writes`）。答えたときに課題が戻っていたら、受け取り済み・完了の時刻・持ち主の一覧に載っていたかまで、前のとおりに戻す（`issue_tries.was`）。そのあとにだれかが動かしていたら 409 `gone_on`。コメントだけを消しても同じで、課題も元に戻る（理由の無い「戻した」が残らないように）。ほかの端末で書き直したものは、古い画面の「取り消す」では消えない（`comment`）
- **2 台で同じものに答えたら**、後のほうは 409 `tried`。書いた文は消さずに、課題のコメント欄の下書きに移す（`data-else`。そこに書きかけがあれば、移さずに両方を残す）。書いている途中にエージェントが課題を動かしたときも同じ
- **もう一度試す**: 「おかしい」は、作り直されたときに未回答へ戻る（`tryAnew`）。報告と、ほかの状態から In Review か Done に入ったとき。受け取って完了になったものは、新しい PR で In Review に戻ったとき。「よい」は残る。`tries` は毎回全部を送るもので、同じ言葉のものは答えを保ち、無くなったものは消える。ただし「おかしい」と答えたものは、報告なしでは変えることも外すこともできない（409 `not_right`）
- **「おかしい」がある課題は、マージでは完了にならない**（`pulls.ts` の `wrong`・`afterWrong`）。レビュー待ちならそのまま、作業中ならレビュー待ちに移り、受け取ると完了になる。戻した後でまだだれも始めていなければ、未着手のまま。直ったかどうかを GitHub の知らせから推し量ることはしない。一度試したが、マージの push には前からのコミットも並ぶし、初めて聞く PR が新しいとも限らず、直っていないのに完了になった。「おかしい」と答えたうえで受け取ったときだけは、そのまま完了へ進む。その「おかしい」は、コメントとして残るだけになる。マージの後に「おかしい」を取り消したときも、課題はレビュー待ちに残る
- **戻ったかどうかは、送った後に決まる**（`tried` が返す `Tried`）。画面を描いてから送るまでの間に、マージや push で受け取り済みかどうかが変わることがある。フォームは行き先を 2 つ持つ（`back`・`returned`）
- **QA 済み**（`issue_comments.checked`、`checked`、`--checked`）は、報告に付ける 1 行で、ほかのだれが見て何が見つかったか。報告と一緒のときだけ書ける。一覧には「QA済み」の 1 語だけ。あくまでエージェントの申告で、サイトは確かめていない

### 質問は、受け取る人に届く

2026-12-31 に足した。課題がだれを待っているかは `issues/whose.ts` だけが決め、数えるところも並べるところもそこに聞く。

- エージェントの質問は、その課題を受け取る人に届く。何を作るかを知っているのはその人なので。受け取る人がいなければ持ち主
- **本番・お金・秘密の値のことは、いつも持ち主に聞く**（`issue_comments.for_owner`、`--owner`、`for_owner`）。受け取る人は、自分では決められない質問を「オーナーに任せる」で渡せる
- 持ち主は、だれへの質問にも答えられる。ただし、ほかの人に聞いているものは、持ち主の一覧と数には入らない
- 始めるエージェントには、持ち主と受け取る人のコメントだけに従うように言う
- プロジェクトの数とホームの数は、答えを待つものと受け取りを待つものの合計。どの画面でも数えるので、索引を 1 本ずつ持つ（`issues_decision`・`issues_to_receive`）。重なりを除く `union` では、D1 が番号の順に全部の課題を読む（課題 6,000 件で 1 画面 12,000 行）。`+i.id` と書いて、それを止めている

### スプリント

2026-12-31 に足した。1 件ずつレビューする代わりに、次に何をやるかを 1 度で決め、エージェントが順に進める。プロジェクトの「スプリント」に、いま（`/p/<名前>/sprint`）と次の計画（`/p/<名前>/plan`）の 2 つの画面がある。会話は出さない。会話は PC の持ち主のもので、Agent Deck が出す。

- **持つのは、目標・課題・順番だけ。** 期間、点数、残りの量のグラフ、毎日の集まりは無い。エージェントの速さでは、期間で区切る理由が無い。終わりは次を始めたとき。1 つのプロジェクトで動くのは 1 つ、計画も 1 つ（`sprints` の部分索引が守る）
- **始めることが、レビューを兼ねる。** 計画の課題のうち、エージェントがやるものは全部レビュー済みになる。だから、始めるのも計画を変えるのも、画面にパスキーで入っている持ち主だけ（`isOwnerInPerson`）。始めるフォームは、そのとき見えていた課題の `version` を全部送る（`seen`）。1 件でも変わっていれば 409 `plan_changed` で、何も始まらない。変えるのは 1 つの `batch` で、全部か、無しか
- **エージェントは提案する**（`POST /api/v1/sprints/plan`、`sprint add`・`sprint goal`、`sprint_plan`）。課題は計画の最後に、いまやる理由を付けて入る。目標は案として並び（新しいものから 4 つ）、持ち主が押すか自分で書く。動いているスプリントには足せない
- **やる人**（`issues.doer`）は、空ならエージェント。人の名前があれば、エージェントは始めない。**受け取る人**と一緒に、計画のときに決める。人数や件数の上限は無い。自分で作ったものを自分で受け取ることも止めない
- **取る順番**: 動いているスプリントの課題を並び順に、次に、スプリントの外でレビュー済みのもの（優先度、レビューした順）。始められないもの（答え待ち、前の課題待ち）は飛ばす
- **途中で出た話**は、スプリントが始まってから作られた、まだだれも始めていない課題。勝手には入らない。持ち主が「次の候補へ」（`candidate_at`。次の計画の候補の先頭に出る）か「いまやる」（先頭に入り、レビュー済みになる）を選ぶ。エージェントには、ほかに見つけたことは課題にして、始めないように言う
- 終わっていない課題は、次を始めたときにそのまま移り、先頭に来る。計画が始まる前に終わっていた課題は、前のスプリントのものになる
- **進行の画面**は、見る人を待っているもの、その人がやるもの、残り（何を待っているかの 1 行）の順。朱色は、見る人を待っているものだけ
- **ふりかえり**は、全部が終わったときと、前のスプリントに出る。終わった数、戻した数、時間の内訳（答えを待った・作業・確かめるのを待った）。だれを待ったかは出さない。課題の履歴から計算するので、記録は増えない（`sprints/times.ts`）
- 最初のスプリントを始めるまで、招待された人には「スプリント」は出ない（計画に何か入れば出る）
- 読む行（`runtime/` の D1、課題 60 件・スプリント 26 件）: 計画 1,084 行、進行 1,254 行、始める 1,430 行。どれも課題の全部は読まない

### 画像

`codesk issue … --picture shot.png` か、ブラウザで貼り付ける。R2 にはページのファイルと同じ `blobs/<sha256>` で置き、`/issues/files/<sha256>.<拡張子>` で見せる。種類は中身の先頭のバイトで確かめ、1 枚 15MB・人ごとに 1 日 200 枚まで。どの課題がどの画像を使うか（`issue_file_uses`）を持ち、履歴の文が見せているものも含めて、どこからも使われなくなったら Cron が消す

ブラウザは、大きすぎる画像（15MB を超えるもの）を送る前に断り、名前を言う（「“quay-photo.png”は大きすぎます。画像は1枚15MBまでです。」。ページの編集画面と同じ言い方）。前は、全部送ってから断られた。遅い回線では 1 分ほど待って、名前の無い 1 行が出るだけだった。上限は `packages/shared/src/issues/limits.ts` の 1 か所（`@codesk/shared/issue-limits`）。

### API（`/api/v1/issues/*`、端末の署名）

| メソッド | パス | 内容 |
|---|---|---|
| `GET` / `POST` | `/` | 一覧（`project`・`state`・`label`・`milestone`・`parent`・`deciding`・`reviewed`・`accepted`・`q`・`since`・`limit`）、作る |
| `GET` / `PATCH` | `/:key` | 1 件の全部、変える（`edits`・`check`・`uncheck` で説明の一部だけも。`report` で作ったものを引き渡す） |
| `POST` / `PATCH` | `/:key/comments`、`…/:id` | コメント・質問・返事、自分の書いたものを直す |
| `GET` | `/pulse` | `{v, w}`。`v` はどの課題やマイルストーンが変わっても変わる値。繰り返し見に来るもの（課題を映すほかのプログラムなど）は、これが変わったときだけ一覧を読む。`w` は作業中の会話が変わると変わる値 |
| `POST` | `/:key/work` | その端末の会話 1 つの様子を伝える（`session`・`state`・`name`・`agent`・`branch`・`deck`・`project`・`at`）。答えは、その課題の作業中の会話の全部と `notes` |
| `GET` / `POST` | `/work` | 作業中の会話の全部（`{w, work}`）、その端末の Deck の会話をまとめて伝える（`{deck, sessions}`、40 件まで。答えに `skipped`） |
| `POST` | `/deck` | その端末の Deck の番地（`{url}`、`null` で外す） |
| `POST` | `/next` | レビュー済みの次の 1 件を始める（`{projects?, request?}`）。答えは `{issue, waiting}`。`issue` は 1 件の全部か `null`、`waiting` はレビュー済みでまだ始められないもの |
| `POST` | `/takes` | その端末が、どのプロジェクトのレビュー済みの課題を自分で始めるか（`{projects}`、`null` でやめる） |
| `GET` / `POST` | `/trackers` | 課題を持つプロジェクトの一覧（マイルストーンとラベルつき）、始める |
| `POST` | `/milestones` | マイルストーンを作る・変える |
| `POST` | `/pulls` | pull request の今の様子を伝える（`sync` が使う） |
| `GET` / `POST` | `/hooks` | webhook の受け口の一覧、新しい受け口を持ち主に頼む（`connect` が使う） |
| `GET` / `POST` | `/runs` | 課題を作る実行の設定の一覧、新しい設定を持ち主に頼む（`connect --workflow` が使う） |
| `POST` / `GET` | `/files`、`/files/:name` | 画像を課題で使えるようにする（中身は `/api/v1/blobs`）、読む |
| `POST` | `/import` | ほかの課題管理から取り込む |

スプリントは `/api/v1/sprints`:

| メソッド | パス | 内容 |
|---|---|---|
| `GET` | `/` | 動いているもの、次の計画、候補（`project`） |
| `POST` | `/plan` | 次の計画への提案（`{project, goal?, add?: [{key, why?}]}`、50 件まで）。答えは同じものと、入らなかった理由などの `notes`。始める口は無い |

### Linear から

`codesk issue import linear --team HAR` が、番号・状態・優先度・ラベル・親子・つながり・コメント・リンク・画像を移す。Linear の project はマイルストーンになる。Linear には読むだけで何も書かない。`--dry-run` は何が起きるかだけを出す。

- 何度でもやり直せる。前に取り込んだ課題は、こちらで変えていなければ更新し、変えていれば残して知らせる（`--force` で上書き）
- pull request がこちらで進めた課題は、状態（とブランチ、始めた時と終えた時）だけを残し、ほかは更新して、どれかを知らせる。向こうの状態が前の取り込みのときと違えば、それは新しい知らせなので、向こうに合わせる。ただし、前の取り込みより後に pull request が進めたものは残す
- 課題は、番号ではなく向こうの id（`issues.source`）で見分ける。向こうで番号が変わった課題は、こちらの番号のまま更新する。こちらで別のプロジェクトにあるものには触れない。どちらも知らせる
- 本文の中の Linear のアドレス（課題・コメント・画像）は、こちらのものに書き換える
- 移さないもの: 担当者、動画などの添付、Linear の文書へのリンク先（リンクは残る）

### 無料プランに収める

課題は毎日増え、開いたページや、課題を映すほかのプログラムが何度も見に来る。Cloudflare の無料プランの上限（[Workers](https://developers.cloudflare.com/workers/platform/limits/)、[D1](https://developers.cloudflare.com/d1/platform/limits/)。2026-12-24 に確かめた）のうち、効いてくるのは 3 つ。

| 上限 | どう収めているか | 実測（課題 245 件・コメント 441 件） |
|---|---|---|
| CPU 時間 1 回 10 ms | 一覧は増え続けるものの最初の 20 件だけを描く。決めてほしいことは 10 件ずつ。取り込みは 1 回 5 件 | 一覧 7.7 ms、ボード 7.9 ms、1 件 3〜6 ms、取り込み 1 回 8 ms 以下（手元の PC の workerd で。本番では測っていない） |
| D1 と R2 への問い合わせ、合わせて 1 リクエスト 1,000 回（`batch` は 1 回と数える。2026-12-25 に確かめた） | 課題ごと・プロジェクトごとに聞かず、まとめて聞く | 画面は 11 回まで、API は 15 回まで、取り込みは 20 件で 30 回 |
| D1 で読む行 1 日 500 万行 | 繰り返し聞くのは `pulse` だけにして、変わったときだけ読み直す。集計は課題を 1 回なめるだけで済ませる | 一覧 1 回で約 8,000 行、1 件で約 3,400 行、`pulse` は 10 行と、課題のあるプロジェクト 1 つにつき数行 |

問い合わせの回数と行数は `packages/worker/test/issue-limits.test.ts` が全部の画面と API で数え、上限に近づくと失敗する。

### D1（0021_issues.sql）

`issue_trackers`（プロジェクトとキー）、`issues`、`issue_labels`、`issue_links`、`issue_refs`（pull request・コミット・ページ・アドレス）、`issue_comments`、`issue_events`、`issue_milestones`、`issue_files`・`issue_file_uses`、`issue_hooks`、`issue_text`（FTS5）。`0026_issue_sources.sql` は、よそから来た課題を向こうの id で引くための索引。

プロジェクトの最初の課題は、`issue_trackers` の行と同じ `batch` で書く。断られた課題が、キーだけを残していくことはない。

`0030_issue_work.sql` は作業中の会話（`issue_work`。主キーは課題・端末・`session`、`without rowid`）と、端末の Deck の番地（`devices.deck`）。

`0033_run_issues.sql` は、課題を作る実行の設定（`issue_run_rules`）と、取り込んだ実行（`issue_runs`。90 日で消える）。

`0034_reviewed_issues.sql` は、レビューした時刻（`issues.reviewed_at`）と、端末が自分で始めるプロジェクト（`devices.takes`・`takes_at`）、最後に渡した課題（`devices.took`・`took_for`）。

`0035_receiving.sql` は、受け取る人・受け取った時刻と人（`issues.receiver`・`accepted_at`・`accepted_by`）、報告（`issue_comments.reports`）、PR の最新のコミット（`issue_refs.head`）。`0036_asked.sql` は、持ち主だけへの質問（`issue_comments.for_owner`）と、受け取り待ちを数える索引。

`0037_sprints.sql` は、スプリント（`sprints`）と、課題がどのスプリントの何番目か（`issues.sprint`・`place`・`sprint_why`）、やる人（`doer`）、次の候補（`candidate_at`）。

`0040_tries.sql` は、試すこと（`issue_tries`。残りを数える索引は、答えていないものだけ）と、報告の QA の 1 行（`issue_comments.checked`）。

`0041_pull_sizes.sql` は、PR が何ファイル・何行を変えるか（`issue_refs.files`・`additions`・`deletions`）。

`0042_run_steps.sql` は、どこまで進んだか（`issue_runs.step`・`step_n`・`pull`・`asks`）と、それを伝える実行の名前（`issue_run_rules.step_name`）。

`0043_run_pages.sql` は、実行が書くページ（`issue_runs.page`）と、それを許す設定（`issue_run_rules.page_name`・`page_workflow`・`page_hosts`）、実行のリポジトリの番号と既定のブランチ（`issue_runs.repo_id`・`branch`）。

- 課題の変更のベルの通知（決めてほしいものの数だけがヘッダーに出る）
- GitHub への書き込み（pull request に課題へのリンクを足すなど）

## 料金

2026-10-16 に Cloudflare の料金ページ（[Workers](https://developers.cloudflare.com/workers/platform/pricing/)、[R2](https://developers.cloudflare.com/r2/pricing/)）で確かめた値。

| サービス | 無料プラン | Workers Paid（月 $5 から） |
|---|---|---|
| Workers リクエスト | 1日10万 | 月1000万込み、超過は100万ごとに $0.30 |
| Workers CPU 時間 | 1回 10ms まで | 月3000万 ms 込み |
| D1 読み取り | 1日500万行 | 月250億行込み |
| D1 書き込み | 1日10万行 | 月5000万行込み、超過は100万行ごとに $1 |
| D1 保存 | 5GB | 5GB 込み、超過は $0.75/GB・月 |
| R2 保存 | 月 10GB | 同じ。超過は $0.015/GB・月 |
| R2 Class A（put・list） | 月100万回 | 超過は100万回ごとに $4.50 |
| R2 Class B（get・head） | 月1000万回 | 超過は100万回ごとに $0.36 |
| R2 転送量 | 無料 | 無料 |
| Workers AI（意味検索の埋め込み） | 1日 10,000 Neurons。使い切るとその日は失敗する | 同じ量込み、超過は 1,000 Neurons ごとに $0.011 |
| Vectorize（意味検索の索引） | 保存 500万次元、検索 月3000万次元 | 保存 1000万次元・検索 月5000万次元込み |

R2 は無料プランでも Paid でも無料枠が同じで、超えた分だけ従量になる。Rate Limiting の binding は料金ページに記載がない。使えなかったら D1 で回数を数える。

### 見積もりの前提

1回の操作で使う量:

- 閲覧1回: Worker 6リクエスト（外枠1 + ページ本体とその付属ファイル5）、R2 get 5回、D1 はセッションの読み取り数行
- 公開1回: Worker 4リクエスト（check・ファイルの put 2・manifest）、R2 put 2回、D1 書き込み 約12行（ファイル・版・ページの更新・署名の nonce の記録と掃除）
- 保存量は、公開1回で増える分（重複を除いた新しいファイル）で数える

### 個人で使う場合

1日に公開 20回、閲覧 50回。1回の公開で新しく増えるのは 300KB（HTML と小さい画像）。

| 項目 | 使う量 | 無料枠に対して |
|---|---|---|
| Workers リクエスト | 1日 約400 | 0.4% |
| D1 書き込み | 1日 約250行 | 0.25% |
| R2 保存 | 月に 約180MB 増える | 10GB に届くのは約4年半後 |
| R2 Class A | 月 約1200回 | 0.1% |
| R2 Class B | 月 約1万回 | 0.1% |

**月 $0**。

### 多めに使う場合

閲覧者 10人と共有。1日に公開 200回、閲覧 1000回。1回の公開で新しく増えるのは 1MB（画像が多め）。

| 項目 | 使う量 | 無料枠に対して |
|---|---|---|
| Workers リクエスト | 1日 約7000 | 7% |
| D1 書き込み | 1日 約2500行 | 2.5% |
| R2 保存 | 月に 約6GB 増える | 2か月目で 10GB を超える |
| R2 Class A | 月 約2万回 | 2% |
| R2 Class B | 月 約20万回 | 2% |

かかるのは R2 の保存だけ。版を全部残すと1年で約72GB になり、(72 − 10) × $0.015 = **月 約 $0.93**。`KEEP_VERSIONS` で古い版を消せば、もっと下がる。

### Workers Paid（月 $5）が要るとき

- 閲覧が1日 約1万6000回を超える（リクエストが1日10万を超える）
- CPU 時間が1回 10ms を超える処理が要る（上の「Worker の CPU 時間を使わない」を守れば、今ある機能では要らない）

### そのほか

- ドメイン: 手持ちのドメインのサブドメインなので追加費用なし。証明書も Cloudflare の無料のもの
- パスキー: 外部サービスなし
- GitHub と npm への公開: 無料

## インストール

npm で配る。パッケージは `@keyhole-koro/codesk`、コマンドは `codesk`。Codex・Gemini・Claude Code はどれも Node 製なので、使う人の手元には必ず Node がある。

```bash
npm i -g @keyhole-koro/codesk
codesk setup --host codesk.example.com
```

- MCP の設定に `npx -y …` は書かない。起動のたびに最新版を取りに行って遅く、乗っ取られた版がそのまま動く。グローバルに入れた固定の版を使い、新しい版があれば `codesk` が知らせる。`npx … setup` は、何もする前に断って、先に入れるよう案内する（npx が PATH に置く `codesk` は、npx が終わると無くなる）
- `codesk setup` がやること:
  1. `codesk login`（ブラウザで承認して、端末の鍵を登録）。同じ配備先ともう組になっていて、その鍵が使えるときは、そのまま使う（組み直すと別の端末になり、金庫を開けなくなるため）
  2. インストールされているエージェントを探し、それぞれの公式コマンドで MCP を登録する（下記）。設定ファイルを直接は編集しない。形式が変わっても公式コマンドが吸収するため。まず足してみて、同じ名前があると断られたときだけ、古い登録を消してから足す。登録できなかったものがあれば、理由を出して終了コードを 1 にする
  3. skills をそれぞれのフォルダにコピーする
  4. 何をしたかを表示する。`codesk uninstall` で MCP の登録と skills を取り除ける
- 余裕があれば、同じリポジトリを Gemini の extension と Claude Code の plugin としても使えるようにする（定義ファイルをルートに置き、`codesk mcp` と同じ skills を指す）

### MCP の登録

`codesk mcp` は stdio で話す MCP サーバーで、エージェントが子プロセスとして起動する。

```bash
# Codex       → ~/.codex/config.toml
codex mcp add codesk -- codesk mcp

# Gemini      → ~/.gemini/settings.json（--scope user で全プロジェクト共通）
gemini mcp add --scope user codesk codesk mcp

# Claude Code → ~/.claude.json
claude mcp add --scope user codesk -- codesk mcp
```

書かれる中身は、たとえば Codex なら:

```toml
[mcp_servers.codesk]
command = "codesk"
args = ["mcp"]
```

## AI から見た使い方

AI にとって CoDesk は、**MCP のツール**（下の表）と **skill 2つ**（`codesk-design`、`codesk-publish`）。

### ツール

Claude の Artifact ツールに合わせる。エージェントにとって分かりやすく、skill も流用しやすい。

| ツール | 引数 | 内容 |
|---|---|---|
| `publish` | `file_path`, `files?`, `title?`, `description?`, `url?`, `allow_connect?`, `project?`, `parent?` | `url` なしで新規、ありで更新。`files` は `{公開パス: ローカルパス}`。`allow_connect` はページから通信してよいホスト。`project` を省くと、新規は作業中の git リポジトリの名前のプロジェクトに入り、更新はそのまま。`parent`（ページの URL）を渡すと、そのページの下の子ページになり、そのページのプロジェクトに入る |
| `read` | `url`, `path?` | 公開中の中身を読む |
| `design` | `project?` | 持ち主のデザイン指示（全ページ向けと、そのプロジェクト向け）。ページを書く前に読む。省くと作業中の git リポジトリの名前のプロジェクト |
| `list` | `limit?`, `project?` | 一覧。`project` でそのプロジェクトだけ |
| `move` | `url`, `project?`, `parent?`, `position?` | 版を作らずに動かす。別のプロジェクトへ（下のページごと）、別のページの下へ、兄弟の中の順番へ |
| `comments` | `url`, `all?` | ページのコメントのスレッド（解決したものは `all` のときだけ） |
| `comment` | `url`, `body`, `reply_to?`, `quote?`, `resolve?` | コメントするか、スレッドに返信する。頼まれたことをしたら `resolve` で解決にする |
| `search` | `query`, `limit?` | タイトル・説明・本文の全文検索。書く前に、既にあるページを探してリンクするため |
| `delete` | `url` | ゴミ箱へ移す。ツール説明に「ユーザーが頼んだときだけ」と書く |
| `issue_list`・`issue_read` | `query?`, `state?`, `labels?` … / `issue` | 課題の一覧と、1 件の全部。「課題（Issues）」の節 |
| `issue_create`・`issue_update` | `title`, `body?` … / `issue`, `state?`, `branch?`, `check?`, `edits?` … | 課題を作る・変える |
| `issue_comment` | `issue`, `body`, `ask?`, `choices?`, `recommended?`, `settles?` … | コメントする、持ち主に決めてもらう、持ち主が決めたことを書く |
| `issue_milestone` | `name`, `due?`, `closed?` … | マイルストーンを作る・変える |
| `front_read`・`front_change` | `project?`, `guide?` / `base`, `steps?`, `undo?`, `asked?`, `wish?`, `what`, `why?` … | プロジェクトの画面に何があるかと、持ち主が残した希望を読む・画面を手順で変える。画面の変え方の説明は、つないでから最初の 1 回だけ付ける |
| `secret_share` | `label`, `file_path`, `keys?`, `expires_in_hours?` | ファイルの値を手元で暗号化して置き、`#` の後ろに鍵の入ったリンクを返す。最初に開いたブラウザだけが読める |
| `secret_request` | `label`, `expires_in_hours?` | 秘密の受け取り用の URL を作る |
| `secret_status` | `id?` | 開かれたか（時刻・IP・ブラウザ）と鍵の指紋。`id` なしで一覧 |
| `secret_send` | `id`, `file_path`, `keys?` | ファイルの値を手元で暗号化して置く。値は引数にも結果にも出さない |
| `secret_delete` | `id` | リクエストと暗号文を消す。ユーザーが頼んだときだけ |

エージェントは MCP の `tools/list` で名前・説明・引数のスキーマを受け取る。`publish` の例:

```jsonc
{
  "name": "publish",
  "description": "ローカルの HTML を非公開ページとして公開し、URL を返す。url を渡すと同じ URL のまま更新する。同じ file_path を再び公開すると自動で更新になる。書く前に codesk-design skill を読むこと。",
  "inputSchema": {
    "type": "object",
    "properties": {
      "file_path":   { "type": "string", "description": "公開する HTML の絶対パス" },
      "files":       { "type": "object", "description": "{公開パス: ローカルパス}。CSS・画像・データなど" },
      "title":       { "type": "string" },
      "description": { "type": "string" },
      "url":         { "type": "string", "description": "更新する既存ページの URL" },
      "allow_connect": { "type": "array", "items": { "type": "string" }, "description": "ページから fetch してよいホスト名。必要なときだけ" }
    },
    "required": ["file_path"]
  }
}
```

`codesk` は「このファイルパスはどのページか」を `~/.config/codesk/state.json` に覚える。

版の番号も一緒に覚え、次の公開の `base_version` にする。ほかの人が保存した後の公開は 409 で断られ、その後に最新の版を読むと（`read`）次の公開が通る（2026-12-25）。

- 書き換えるのは一度に 1 つのコマンドだけ（同じフォルダの `state.lock` を取る）。どのコマンドも全体を読んで全体を書くので、同時に終わると、互いの分を消してしまう
- 書けないとき（読むだけのサンドボックス、いっぱいのディスク）も、公開したページのアドレスは答える。次の公開にそのアドレスが要ることも添える
- 断られる前にほかのプロセスが読んだ分は数えない。同じ端末の別のエージェントが読んだだけかもしれず、古いファイルを持つ側は、ページに自分の知らない変更があることを一度は知らされる
- 同じ MCP サーバーで読んだ分は、断られる前でも数える。サーバーはエージェントと同じだけ動くので、読んだのも公開するのも同じエージェント

フォルダを公開するときは、中のファイルを全部ページに入れる。入れないものは黙って抜かず、結果に名前を挙げる: ページで使えない種類のファイルと、リンク（端末のどこへでも行けるので、たどらない）。隠しファイルと `node_modules` は、いつも入れないので言わない。

### 会話の流れ

「この CSV をグラフのページにして」と頼まれたら:

1. AI は skill の説明文から作業に合うと判断し、`codesk-design` を読む
2. `./out/sales.html` を書く
3. `publish({ file_path: "/home/…/out/sales.html", title: "売上の推移" })` を呼ぶ
4. 結果が返る:
   ```
   公開しました: https://codesk.example.com/a/x7k2m9q4p1r8t3v6（版 1、非公開）
   ```
5. AI は URL をユーザーに伝える

続けて「色を変えて」と頼まれたら、AI はファイルを直して同じ `file_path` で `publish` を呼ぶ。URL はそのままで版 2 になる。

### 答えの最後の 1 行

公開、課題を作る・変える・コメントする、1 つのプロジェクトの課題の一覧、のどの答えにも、最後に 1 行（`note`）が付くことがある。画面のことを聞かないエージェントにも、持ち主の希望が届くように（`src/fronts/note.ts`）。

- 持ち主が画面に残した希望があれば、片づくまで毎回言う。なければヒントを、プロジェクトごとに 14 日に 1 回まで（`fronts.hinted_at`）言う: 最初に選んだ画面が今の中身に合わない、選択肢のない質問が 5 つ以上たまっている
- 一覧にはヒントを付けない。課題を見せるプログラムが一日中読むので、だれも見ないうちに使い切る
- 付けるのは、持ち主のエージェントだけが読む `/api/v1` の答え。本人として書いたコメント（`as_me`）の答えには付けない
- 調べられなくても、もとの答えはそのまま返す
- いつも最後の行に置く。ページや課題に同じ文を書いても、そこには来ない: タイトル・ラベル・マイルストーンは改行を除いて保存し、本文を返す `read` と `issue_read` は、いつもサイトの行（`--- End of HAR-12 ---`）で終わる。そのうえでエージェントには、希望は `front_read` に出たものだけだと伝える（`mcp.ts` と skill）

### エラー

エラーは MCP の `isError` で返し、AI が次に何をすればいいか分かる文にする。

| 状況 | 返す文 |
|---|---|
| 未ログイン | 「ログインしていません。ユーザーに `codesk login` の実行を頼んでください」 |
| 別の端末が先に更新した（409） | 「版 3 が最新です。`read` で最新を確かめ、変更を合わせて公開し直してください」 |
| 大きすぎる | 「1ファイル 25MB までです。sales.mp4 が 80MB あります」 |
| 許可していない種類のファイル | 「.exe は公開できません。公開できる種類: html, css, js, …」 |
| ファイルがない | 「/home/…/out/sales.html が見つかりません」 |

### MCP を使わない場合

同じ機能を CLI でも使える。`--json` で機械が読める形にする。失敗したときは終了コードが 1 で、理由は標準エラーに出る（`--json` でも文のまま）。課題のコマンド（`codesk issue …`）は、`--json` で失敗すると、標準出力にも `{"error":{"code","message"}}` を 1 行で出す（「作業中の会話」の節）。

```bash
codesk publish ./out/sales.html --title "売上の推移" --json
codesk list --json
```

## skills

ページの作り方は Agent Skills（`SKILL.md`）で配る。Claude Code・Codex・Gemini CLI がどれも同じ形式を読めるので、1つ書けば全部で使える。

```
skills/
  codesk-design/
    SKILL.md            # 書く前の手順と守ること（短く）
    references/
      layout.md         # スマホ幅、余白、表やグラフの置き方
      theming.md        # 色のトークン、ダークモード
      libraries.md      # 使ってよい CDN とバージョンの固定（CSP の許可リストと一致させる）
      diagrams.md       # いつ図にするか、Mermaid の設定（トークンの色・ダークモード・スマホ）と構文の落とし穴
  codesk-publish/
    SKILL.md            # いつ公開するか、更新のしかた、秘密情報を載せない、delete はユーザーが頼んだときだけ
```

`codesk-design/SKILL.md` に書くこと:

- `<title>` は2〜4語の名前
- 色は `:root` のトークンで定義し、`prefers-color-scheme: dark` で切り替える。`body` の背景を明示する
- スマホ幅（左右16px の余白、横スクロールなし）で崩れない
- 手順・システム間のやりとり・状態の変化・構成が出てきたら図にする（`references/diagrams.md`）。文章や箇条書きだけで済ませない
- 外部スクリプトは `references/libraries.md` の CDN から、バージョンを固定して読む
- localStorage は try/catch で囲み、なくても動くようにする
- 秘密情報・認証情報・個人データをページに書かない

`codesk setup` が `~/.agents/skills/`（Codex と Gemini CLI の両方が読む）と `~/.claude/skills/`（Claude Code）にコピーする。コピーした skill のフォルダには印のファイルを置き、同じ名前の他人の skill は上書きしない。skills だけ入れ直すときは `codesk install-skills`（`--agent codex` のように対象を絞れる）。npm で `codesk` を更新したら、skills も新しい版に入れ直す。

## 画面

UI は日本語と英語。ブラウザの言語で決まる。README と skills は英語にする（汎用の OSS として出すため）。ページの本文はエージェントがユーザーの言語で書く。

2026-12-25 に作り直した。それまでは、ページの一覧に機能を 1 つずつ足してきたので、同じものの描き方や操作が画面ごとに違っていた。

- **全部サーバーが HTML で描く**。スクリプトが無くても読めて、フォームも送れる。スクリプトがあると、次の画面の HTML を取ってきて、違うところだけを差し替える（`ui/frame/morph.browser.ts`）。読み直しが無いので、開いたページや、スクロールした位置や、書きかけの文が残る
- **見る人に決めてもらうことが、いつも一番目立つ**。朱色は「あなたの番」にだけ使う。押せるものは墨、プロジェクトの色は、どのプロジェクトのものかを言うだけ
- **聞く代わりに、元に戻せるようにする**。消す・動かす・答える・状態を変えるは、すぐにやって、下の端の 1 行から元に戻せる。先に確かめるのは、どのボタンでも戻せないことだけ（公開リンクを止める、人を外すなど）
- **前のアドレスは、全部いまの場所へ移る**（`/?project=`、`/issues?view=board`、`/issues/settings` など。`src/site/before.ts`）。ページやブックマークに書いてあるため
- 開いたままの画面は、1 分に 2 回、何かが変わると変わる短い値（`…/pulse`）だけを聞き、変わったときに読み直す。見ている所は動かさない
- 1 文字のキーがある: `/` で検索、`c` で新しい課題など。画面の中の `aria-keyshortcuts` がその一覧で、入力欄の中では働かない
- 一覧の行にフォーカスがあるとき、上下の矢印キーで行から行へ進む。Home と End は、その一覧の最初と最後の行（「プロジェクトのペイン」）
- 幅 1000px から、左の一覧・中央・右の 3 つが並ぶ。701px から 999px では、右の中身が中央の下に続き、左は押すと出て、もう一度押すまで出ている（場所の並びは上の 1 行。「プロジェクトのペイン」）。700px 以下では、下の端にボタンの並びが出て、左の一覧や課題は下から出る紙になる
- コードの分け方と、画面を足すときの決まりは [code.md](code.md) の「Screens」

### 「戻る」は、入った所から 1 歩だけ出る

2026-12-27 に決めた。画面の横で何かを見るたびに履歴が 1 つ増えていたので、ページの横を 3 回のぞくと「戻る」を 7 回押さないとページを出られず、閉じたばかりのものが「戻る」でまた開いた。編集して保存すると、同じ画面が履歴に 2 つ続き、「戻る」を押しても何も変わらなかった。

- **横で見るものは、多くて 1 歩**。ページの横の面（コメント・詳細・版）、一覧の横の課題、「画面を変える」、スマホで下から出る紙。横に何も無い画面で開いたときだけ、履歴に 1 つ積む。もう何か開いていれば、置き換える
- **見ているものを替えるだけなら、置き換える**。面のタブ、別の課題、案の「いま」と「案」、一覧とボード、並び順、別の版、手で並べ替えるときに選ぶ部品、版の比較で選ぶ 2 つの版（前は、版を選ぶたびに 1 歩増え、3 回選ぶと「戻る」が 4 回要った）
- **閉じると、その 1 歩を戻る**。閉じるボタン、Escape、紙を下へ引く、影を押す、開いたボタンをもう一度押す、のどれでも同じ。1 つ前が「開く前の同じ画面」なら履歴を 1 つ戻り、そうでなければ（リンクから直接開いた、など）置き換える。だから、閉じた後の「戻る」で、閉じたものがまた開くことはない。「進む」では開く
- **フォームを通る 1 周は、始めた所で終わる**。ページの編集、課題やそのコメントの編集、案を見て答える、手で並べ替える。保存のボタン・キャンセル・答えは、開いた元の 1 歩へ戻り、何も積まない（ページの編集の Ctrl+S だけは、保存して編集画面に残る。1 周は終わらない）。「進む」を押せば、もう一度そこへ入る。横に何か開いたまま始めた 1 周（コメントを開いたまま「編集」など）は、横の無い画面で終わり、横のものの 1 歩も残さない
- どの「戻る」も、前と違う画面になる。同じアドレスが履歴に 2 つ続くことはない
- 仕組み（`ui/frame/turn.browser.ts`、`ui/frame.browser.ts`）: 枠のスクリプトは、履歴に積む 1 歩に「どのアドレスから開いたか」（`history.state.from`）を持たせる。置き換えで行く先がそのアドレスなら、置き換えずに 1 つ戻り、サーバーの答え（「保存しました」など）はそこに出す。リンクが置き換えになるのは、切り替え（`.seg`）の中、`data-swap` の付いたもの、閉じるもの（`data-close`、紙のつまみと影）、やめるもの（`data-give-up`）、そして横に何か開いている間の、同じ画面へのリンク。画面を足すときに自分で付けるのは `data-swap` だけ。別の画面を頼むフォーム（`method="get"`。版の比較の 2 つの選択）も、`data-swap` を付けると置き換えになる
- 同じアドレスのまま積む 1 歩（狭い画面の紙、スマホで書きかけのコメントのカード）は、それぞれのスクリプトが数える。こちらには `from` を持たせない
- 残っていること: 横の面を開いたまま、狭い画面で紙を開き、面を閉じてから「戻る」を押すと、紙が閉じて面がもう一度出る（紙の 1 歩の前が、面を開いた 1 歩のため）

### 押したものが、その場で、すぐに答える

2026-12-27 に決めた。遅い回線（テザリングなど）では、押してから 2 秒ほど何も変わらず、上の端の細い線が動くだけだった。押せたのか分からないのでもう一度押すと、頼み直しになって、かえって遅くなった。

- **押したものは、押した形のまま待つ**。リンク・行・ボタンは、押すとその場で（0.1 秒より早く）、押している間と同じ地になる。次の画面が出るか、出ないと分かるまで、そのままにする。レール、左の一覧、場所の並び、切り替え、絞り込み、一覧・ボード・表の行、ホームのカード、ボタン、スマホの下の並びで同じ。いま居る所の印（`aria-current`）は、画面が替わるまで動かさない。まだそこに居るため
- 見た目は 1 つ: 元の地の上に薄い膜（`--fill-2`）を重ねる。切り替え（`.seg`）の中だけは、選ばれているものが浮いて見えるので、沈んだ色（`--sunk`）にする。ポインターが載っているときの地は、その間は付けない。上の端の線は、0.15 秒より長くかかるときに、今までどおり出る
- **同じものをもう一度押しても、頼み直さない**。向かっている先と同じアドレスへのリンクは、何もしない。別のものを押せば、そちらへ行き、前のものの印は消える
- **新しい版の「開く」も同じ**。ページの下の 1 行のボタンは、押した形のまま待ち、その間に何度押しても 1 回しか頼まない
- **ページの中身が遅いときは、その場所に「読み込んでいます…」と出す**。画面は替わったのに紙が白いまま、ということが無いように。0.3 秒より長くかかるときだけ出て、枠の中のページが「来た」と言う（`artifact:here`）か、読み込みが終わると消える
- **フォームのボタンも同じ**。押したボタンが押した形のまま待つ。フォーム全体が薄くなるのは、今までどおり 0.15 秒より長くかかるとき
- **その場で変える値（課題の状態・優先度・マイルストーン、ページの「できること」）は、選んだ値がすぐそこに立つ**。メニューは選ぶと閉じるので、フォームが薄くなっても見えない。値の場所に、選んだものの印と言葉を出し、押した形で待つ。待っている間に別の値を選ぶと、それを出して、前の答えの後で送る（最後に選んだものが残る）。サーバーに届かなければ、元の値に戻して、下の 1 行で言う（`ui/frame/chosen.browser.ts`）
- **押したものが、押したことをする**。画面が替わった直後（0.5 秒以内）に、同じ場所（8px 以内）をもう一度押しても、そこに来た別のものは押されない。ダブルクリックや 2 度のタップの 2 回目は、前の画面に向けたものだから。同じ言葉のもの（「次へ」、同じ行）は、続けて押せる。キーボードで押したものは、目がそこにあるので、止めない
  - **画面が替わらずに、その場でボタンが入れ替わるときも同じ**（2026-12-27）。ページの下の 1 行の「捨てる」をダブルクリックすると、2 回目が、同じ場所に出た「取り消す」を押して、捨てたものが戻っていた。行のボタンを入れ替えたスクリプトが、枠のスクリプトに知らせる（`ui/go.browser.ts` の `hasPut`。押した場所がその行の中のときだけ効く）
  - **下から出る紙が、アドレスの名前で開くときも同じ**（`#left`、`#projects`。2026-12-27）。スマホで「メニュー」を 2 度続けて叩くと、2 回目が、親指の下に上がってきた紙の行（別のページ）を開いていた。画面は替わらないので、`hashchange` を「来た」と数える（`ui/frame/hand.browser.ts`）。閉じた直後に同じ場所を叩いたときも、下にあったものは押されない
  - **同じ言葉でも、別のものを送るボタンは別のもの**。コメントの「解決」を押すと、下のスレッドが同じ場所に上がってきて、そのボタンも「解決」と言う。続けて押すと、上がってきた方も解決していた。フォームのボタンは、送り先（`action`）が同じときだけ「同じもの」と数える。「次へ」のようなリンクと、同じフォームのボタン（チェックを付けて外す）は、今までどおり続けて押せる
- **開いているメニューの横を押すと、メニューが閉じるだけ**。そこにあったリンクやボタンは押されない（スマホでは、メニューの下の行が開いてしまっていた）。ページの中身（枠の中）を押したときは、メニューは閉じるが、中身の側の押しは止められない。枠が何も知らせてこない所（HTML のページを直す画面の、横の「できあがるページ」）を押したときも閉じる: キーが枠の中へ移ると窓が `blur` を言うので、そのとき開いているメニューを閉じる（`ui/frame.browser.ts`。2026-12-27 まで、ファイルのメニューは、できあがるページを押しても開いたままだった）
- **ポインターが載っているものは、ひとりでには動かない**。エージェントの動きに合わせて画面が変わるとき（30 秒ごと）、ポインターの下のリンクやボタンは、その場所に残す（ペインをその分だけ送る）。送れないとき（ペインが短い）は、下に来た別のものが 1 秒だけ薄くなり、押せない。答えが届いた直後の質問と同じ扱い。指やボタンが押されたままの間は、画面を変えない
- **下の端の 1 行（「取り消す」など）は、ポインターが載っている間は消えない**。離れてから 1.5 秒で消える。ボタンに向かっている途中で消えることが無いように
- **下の端の 1 行は、スマホでは、言葉がボタンの横に 1 行で入らないとき、言葉が幅をすべて使い、ボタンはその下の右に来る**（2026-12-27）。前は、ボタンの横の狭い幅で言葉が折り返し、日本語では「「Harbour」を／保存できませんでした。書いた／ものはこの端末に／残っています。」のように 4 行になった。行の長さはそろえる（`text-wrap: balance`）。文の切れ目で折り返すことが多くなる。短い言葉（「保存しました」と「元に戻す」）は、今までどおり横に並ぶ（`ui/style/parts.css` の `.toast`）
- **ページの横にパネル（「このページ」）があって左のペインの場所をパネルが使う幅（1100〜1279px）でも、プロジェクトの場所（トップ・課題・ページ）は上の 1 行に出す**（2026-12-27）。前は 1000〜1099px だけがそうで、1100〜1279px では左のペインも上の行も無く、ほかの場所へ行く道が無かった（`ui/style/frame.css`）
- **ページの横の解決済みのスレッドは、開いたとき、開いているスレッドと同じだけ離す**（2026-12-27、24px。前は 0 で、前のスレッドのボタンのすぐ下に次が始まっていた。`pages/page.css` の `.talk > .fold > .comment + .comment`）
- **下の端の 1 行は、画面のものではなく、言ったことのもの。言ってから 4 秒（ボタンがあれば 8 秒）は、下の画面がどうなっても残る**（2026-12-27）
  - **だれも頼んでいない描き直しでは消えない**。「戻る」は、前の画面を覚えたまま先に出し、少し後にサーバーの答えで描き直す。その描き直しが、戻った先で言ったばかりの 1 行を消していた（編集画面から「戻る」で出た人への「書いたものはこの端末に残っています · 続きを書く」「保存しています…」、始めたばかりのページの「始めたまま残っています · ゴミ箱へ」。どれも一瞬だけ出て消えた）。30 秒ごとの描き直しでも同じ。行に付いたボタンにフォーカスがあれば、それも残す
  - だから、**1 行が出ている間も、画面はほかの人のしたことに付いていく**。前は、描き直すと行が消えるので、行が出ている間（ポインターが載っていれば、いつまでも）描き直しを止めていた
  - **次の画面へ向かっている途中に言った 1 行は、着いた画面に残る**。遅い回線でリンクを押して待っている間に、前に頼んだ保存の答えが届いて「「船」を保存しました。」（または「保存できませんでした · 続きを書く」）と言うと、すぐ後に着いた画面がそれを消していた。読む時間が無かった行なので、着いた画面に持っていく。着いた画面に自分の 1 行（フォームの答え）があれば、そちらを出す
  - 読む人が自分で次の画面へ進んだとき、その前から出ていた行は、今までどおり前の画面と一緒に消える（「つながりませんでした」が、つながった後の画面に残らないように）
  - 仕組み: `ui/frame/toast.browser.ts` の `keepLine`。`ui/frame/turn.browser.ts` の `put` が、画面を入れ替える前に行を外し、後で戻す
- **ログインが切れていたときの言葉は、したことに合わせる**。この端末に残る欄に書いたものがあるフォームでは「送信できませんでした。書いたものはこの端末に残っています。」、状態を変える・答える・並べ替えるだけのときは「変更できませんでした。」だけ。残らない欄に書いたときは「待つとき、届かなかったとき」
- 仕組み: `ui/frame/taken.browser.ts` が、押されたものに `aria-busy="true"` を付ける（表の行は行ごと）。答えが来たとき、来ないと分かったとき、別のものを頼んだときに、`ui/frame/turn.browser.ts` が外す。見た目は `ui/style/frame.css` の「What was pressed is on its way」。押した場所と、ポインターの居場所は `ui/frame/hand.browser.ts`

### キーは、目のあるところにある

2026-12-27 に決めた。何かが開いたら、次のキーはそれのためにある。閉じたら、キーは元のところへ戻る。キーボードで何かをした後、フォーカスがどこにも無い、ということは無い。Escape は、開いているもののうち、いちばん手前のものを閉じる。

- **選んだページが、キーを受け取る**。左の一覧やプロジェクトの画面でページを選ぶと、ページの中身にフォーカスが移り、Space・Page Down・矢印ですぐに読み進められる（前は、押した行にフォーカスが残り、ページをクリックするまで何も動かなかった）。Shift+Tab で一覧へ戻る。ページの横のパネル（版の一覧など）で選んでいるときは、フォーカスはそこに残る
  - 矢印キーで一覧を行から行へ進んでいる人だけは別で、Enter でページを開いても、フォーカスは一覧の行に残る（下の「プロジェクトのペイン」）。Tab やポインターでその行に来て開いた人は、今までどおりページを読む
- **Escape は、ページの文や紙の文の中からも効く**。ページの中身は別の枠なので、そこで押したキーは画面には届かない。ページの側が Escape を画面へ伝え（`artifact:key`）、画面は、画面の上で押したときと同じことをする: メニュー、シート、横のパネル、最後に使った紙、の順に 1 つ。紙の中からは、その紙を閉じる。箇所のカードが開いていれば、カードだけを閉じる
  - ページ自身のもの（開いている `dialog`、ポップオーバー、全画面）があるとき、入力欄の中、ページが自分で Escape を処理したときは、伝えない
  - 閉じた後も、フォーカスはページの中に残る。そのまま読み進められ、もう一度 Escape を押せば、次のものが閉じる
  - 文をクリックした後でも、Escape は最後に使った紙を閉じる（前は、ページの文に触れると、紙は Escape では閉じなくなった）
  - ブラウザは、ページの中で押されたキーを画面に教えない。だから、ページは自分で「Escape」と言うこともできる。しかも Escape は、ブラウザにとって「押した」うちに入らない（`navigator.userActivation` が立たない）ので、ほかの言葉のように「押したときだけ聞く」とはできない。画面に分かるのは次の 2 つまでで、両方そろったときだけ、ページの言う Escape を、読む人が押したものとして数える（`pages/script/stage.browser.ts` の `isReaders`）
    - キーがそのページの枠にあること
    - 読む人が、**画面の側で最後に何かを押した後に、そのページの中で何かを押した**こと（クリック、タップ、Escape 以外のキー。ページが「触られた」と言い（`artifact:touch`）、ブラウザがそのとき「押した」と認めている）
  - だから、読む人が画面の上で開いたもの（コメントの面、メニュー、紙）は、ページが何と言っても、読む人がページの中へ手を移すまで閉じない。戻ってきた画面と一緒に開き直された紙も同じ（2026-12-27 に直した。前は、キーが枠にあるだけで数えたので、ページが Escape を言い続ければ、開き直された紙は開くそばから閉じ、コメントの面も、読む人が画面の字を押したとたんに、ページがキーを引き寄せて閉じた）
  - 箇所のカードも同じ決まりで閉じる。カードの中で書いている間（キーはカードにある）は、ページが Escape と言っても閉じない
  - 紙は、今までどおり、自分が Escape と言えば自分だけを閉じる（自分の紙のことなので、止めない）
  - 画面がページにキーを渡すのは、ページを開くたびに 1 回だけ（`takeKeys`。前は、ページが「用意できた」（`artifact:ready`）と言うたびに渡していて、ページがキーを何度でも引き寄せられた）
  - **残っていること**。読む人がページの中を押した後は、ページが言う Escape と、押した Escape を見分けられない。悪いページは、読む人がそのページをクリックした後なら、横の面や紙を閉じられる（1 回に 1 つ。失うものは無く、画面の側で開き直せば、またページを押すまで開いている）。逆に、画面がキーを渡したばかりで、読む人がまだページの中で何も押していないとき（一覧からページを選んだ直後、読み直した直後）の最初の Escape は、数えられないので、何も閉じない。矢印や Space で読み進めた後、ページをクリックした後は効く
- **開いた紙が、キーを受け取る**。リンクを押して紙が開くと、Space・Page Down・矢印はその紙を送り、Escape はその紙を閉じる（前は、紙の箱にフォーカスがあって、紙もページも動かなかった）。中身が来るまでは紙の箱が持ち（Escape は効く）、中のページか PDF の画面が「来た」と言う（`artifact:here`）と、中へ渡す。もう開いている紙のリンクを押したときも同じ。閉じると、キーは親の紙か、ページへ戻る
  - 押したボタンが消えるときは、キーを次のものへ渡す。紙の説明の「わかった」は、使っていた紙かページへ。「浮かせる」「戻す」は、キーで押したなら、同じ場所に出る反対のボタンへ（同じキーで戻せる）。ポインターで押したなら、その紙の中へ
  - 枠にキーを渡すときは、枠の要素ではなく、枠の窓にフォーカスする（`ui/dom.browser.ts` の `giveKeys`）。枠の要素にフォーカスすると、読む人が別の枠をクリックした後も、画面の `document.activeElement` は前の枠のままになり（Chrome でも Safari でも）、「キーがどの枠にあるか」を見ている所（ページからの Escape）が外れる。Safari は、読む人がまだ触っていない枠の窓にはフォーカスさせないので、そのときだけ要素にフォーカスし、別の枠が「触られた」と言ったとき（`artifact:touch`）に直す
    - ページが「触られた」と言うのは 1 秒に数回まで（0.4 秒に 1 回）だが、キーがよそから戻ってきた後の最初の 1 回は必ず言う（枠の窓の `focus` で数え直す。2026-12-27）。前は、ページのリンクで紙を開き、紙の本文を押し、すぐページの本文を押して Escape を押すと、Safari では何も閉じなかった（リンクを押してから 0.4 秒以内だと、ページが黙っていて、画面は紙の枠にキーがあると思ったまま）。`browser/keys.test.ts` は、時計を止めてこの順で押す
- **フォーカスを求める欄は、見えないところでは受け取らない**。検索結果を下まで送って、結果を開き、戻ってきたとき、送った位置は元どおりで、欄は上の見えないところにある。そこにフォーカスがあると、「/」が欄に「/」と書き込んだ。見えていないときは、フォーカスは中央に置く。「/」を押すと、欄が見えるところまで来て、言葉が選ばれる
- 仕組み: `pages/script/stage.browser.ts` の `takeKeys`、`render/frame/touch.browser.ts` の `passKeysOn`、`pages/papers/frames.browser.ts` の `hearKey`、`ui/frame/focus.browser.ts` の `leaveUnseen`、`pages/papers/desk.browser.ts` の `focusOn` と `isThere`

### 読んでいた所は、そのまま残る

2026-12-27 に決めた。同じものの別の見え方へ行って戻っても（編集、別の版、横の面、横の紙、端末を回す）、読んでいた行が見える所に残る。

- **ページの幅が変わっても、読んでいた行は動かない**。リンクを押して横に紙が開く、紙を閉じる、横の面が開く、スマホやタブレットを回す、のどれでも。ブラウザは、どこまで送ったかを数字（`scrollY`）で覚えるので、行の長さが変わると、同じ数字が別の段落になる（幅 1440 でリンクを押すと、押したリンクが画面の下へ消えた。Chrome の scroll anchoring は、ページのスタイルの切り替わる幅をまたぐと効かず、Safari には無い）
  - 枠の中のスクリプト（`render/nav/lines.browser.ts`）が、文の 1 点を覚える。押したものがあれば、それ（リンクはポインターの高さに残る）。読む人が自分で送った後は、上の端にあるもの（段落と、その段落のどこまで来ていたかの割合）。幅が変わったら、その点が元の高さに来るまで送る
  - 上の端にあるものは、送るたびに `elementFromPoint` で探す（段落の数によらない）。端が段落の間にあれば、96px 下まで探す。ページ自身の固定の帯（`position: fixed`・`sticky`）は数えない。ページが自分の箱の中で動く作りなら、その箱の上の端で探し、その箱を送る
  - 幅が変わった直後（0.15 秒）にブラウザが自分で送り直したら、もう一度合わせる。その間でも、ホイール・指・キーは読む人のものとして通す
  - いちばん上に居るときは、何も覚えない（始まりは始まりのまま）
  - 紙の中のページ、公開リンクのページでも同じ。PDF の画面は別（自分で幅に合わせる）
  - 残っていること: 「戻る」や読み直しで戻る位置は、今も数字で覚えている。紙も一緒に戻るので、たいていは同じ幅だが、窓の幅を変えてから戻ると、別の段落になる
- **ページの中のどのファイルに居たかも、歩みと一緒に残る**（2026-12-27）。いくつものファイルでできた HTML のページ（`index.html` から `other.html` へ、ページ自身のリンクで移る）で、ほかのページへ行って戻る、または読み直すと、前は必ず最初のファイルに戻った
  - 覚えるのは画面の側（`pages/script/place.browser.ts`）。ページは、出どころの無い sandbox の枠の中にあって、自分では何も残せない。これはわざとで、変えない。枠の中のスクリプトが「ここに居る」（`artifact:here`）と一緒に枠のアドレス（パスと問い合わせ）を言い、画面は、それがこのページ自身のファイル（`/c/<トークン>/` の下。`..`・空白・`\`・`#`・ほかのサイトは捨てる）で、最初のファイルと違うときだけ、`history.state` の `file` に書く（`spot` の隣）。ページの言うことはだれのものでもありうるので、覚えるのは「このページのどのファイルか」だけ
  - 戻ったとき・読み直したときは、新しいトークンの下の同じファイルを、覚えた `#` と位置で開く。別の版へ移るときも、同じファイルを開く
  - ファイルが変わったら、位置は 0 から数え直す（前のファイルの位置を、次のファイルに使わない）。どのファイルも、自分の位置を画面に伝える（前は最初のファイルだけ）
  - 覚えたファイルがもう無いとき（新しい版で消えた）は、枠が読み込みを終えて 1.5 秒たっても「ここに居る」が来ないので、最初のファイルを開き直し、覚えを消す
  - **残さないもの**: ページの中でしたこと（数えた数、書きかけの欄、開いたタブ）。戻ると、ページは新しく読み込まれる。残すには、ページに保存する場所を渡すか、画面がページの中身を預かることになり、どちらも sandbox の約束に反する。状態を `#` に書くページは、今でも同じ所に戻れる（skill にそう書いてある）
  - **ファイルを移ることは、画面の 1 歩**。ページの中のリンクで、同じページの別の HTML（`.html`・`.htm`・`/` で終わる、`/c/<トークン>/` の下のアドレス）へ行くとき、枠は自分の履歴を増やさずに移り（`location.replace`）、その前に画面へ伝える（`artifact:file`）。画面は、読む人が押したときだけ、`file` を持つ歩みを足す（`#` の歩みと同じ考え。`render/nav/place.browser.ts` の `stepToFile`）。「戻る」では画面が枠を前のファイルへ戻す（`popstate`）。こうしておくと、ほかの画面へ行って戻った後でも（枠は新しくなっている）、戻る・進むがファイルの間を正しく動く。Safari は、枠が自分で移ったときにできる履歴の項目に `history.state` を残さないので、ブラウザ任せでは戻れなかった
  - 残っていること: リンク以外の移り方（ページのスクリプトが `location` を変える、フォームを送る）は、今もブラウザが枠の 1 歩にする。そのファイルは今の歩みに書くが、Safari では戻ったときに最初のファイルになる。HTML でないファイル（`.txt` など）へのリンクも今までどおり

### 待つとき、届かなかったとき

2026-12-27 に決めた。テザリングのように、つながったまま黙って切れる回線では、押したものがいつまでも待ち続け（上の端の細い線、薄いままのフォーム、「保存しています…」）、何も言わなかった。返事だけが途中で失われると「送信できませんでした」と出るのに、サイトにはもう届いていて、送り直すとコメントや課題が 2 つできた。失敗の 1 行は 4 秒で消え、何も残らなかった。

- **待っていることを言い、やめられる**。リンクやフォームの返事が 5 秒来なければ、下の端の 1 行に「時間がかかっています。まだ試しています…」と「やめる」が出て、待っている間は消えない。「やめる」を押すと、押したものもフォームも元に戻る。だれも頼んでいない読み直し（30 秒ごと）は何も言わない（`ui/frame/waiting.browser.ts`）
- **20 秒何も来なければ、届かなかったものとして終わる**。返事の始まりが 20 秒来ないとき、来始めた後に続きが 20 秒来ないとき。送るものが大きいときは、その分だけ長く待つ（1 秒に 10 kB は通るものとして数える。画像の送信を途中で切らないため）。リンク・フォーム・ページの保存・記入欄・30 秒ごとの確認のどれも同じ（`ui/reach.browser.ts` の `reach`）。前は、確認が 1 回返ってこないと、その画面は二度と新しいものを見に行かなかった
- **返事が無いときは、「届いていないかもしれません」と言う**。届いたかどうかは、ブラウザには分からない。「送信できませんでした」とは言わない
- **書いたものは、書いた場所に残り、そこからもう一度送れる**。書いたもののあるフォームが届かなかったときは、フォームの下に 1 行（「サイトから返事がなく、届いていないかもしれません。」と「もう一度送る」）が出て、もう一度送るまで消えない。画面が新しくなっても残る（`data-ours`。`ui/frame/morph.browser.ts` は、枠のスクリプトがフォームに足したものを消さない）。押すと、キーは書いた欄に戻る。フォームがもう画面に無いとき（カードを閉じた、ほかの画面へ行った）は、いま居る画面の下の 1 行で言い、「開く」が、送った画面（カードなら `?thread=`）へ戻す。書いたものは、そこの欄に残っている（`ui/frame/unsent.browser.ts`）
  - 書いたものの無いフォーム（状態を変える、ボードで運ぶ、ラベル）は、今までどおり、元に戻して下の 1 行で言う
- **同じものを 2 度送っても、できるのは 1 つ**。枠のスクリプトは、フォームを送るたびに鍵（`once`、乱数 32 文字）を付ける。返事が来るまでは、同じ宛先に同じ中身を送る限り同じ鍵を使う（タブの `sessionStorage` にも置くので、読み込み直した後も同じ。中身を書き換えたら別の鍵）。サイトは、新しいものを作るフォーム（ページのコメント、課題のコメント、新しい課題、新しいページ、次のエージェントへの一言）で鍵を覚え、同じ人から同じ鍵がもう一度来たら、何も作らずに、最初の送信が導いた先へ導く（`accounts/session.ts` の `once`、表 `sends`）
  - 最初の送信がまだ処理の途中なら、2 秒まで待つ。それでも終わらなければ 409（「前に送ったものが、まだ届く途中です」）。1 分たっても答えの無い鍵は、失敗したものとして、もう一度受け付ける
  - 断られた送信（何も書いていない、など）の鍵は覚えない。直して送れば通る
  - 鍵の無いフォーム（スクリプトの無いブラウザ）は、今までどおり受け取る
  - 表には、鍵の付いた送信 1 回につき 1 行（書き込みは 2 回: 来たときと、答えが決まったとき）。毎日の掃除が 1 日たったものを消す。`nonces` 表（「前に来たか」だけを覚える）では足りなかった: 2 度目に要るのは、最初の送信がどこへ導いたか（新しい課題やページのアドレス）
  - 途中の機器が代わりに返した 5xx は、サイトが何をしたかを言わないので、鍵はそのまま使い続ける
- **ログインが切れていたときも、約束できることだけを言う**。この端末に残る欄（`data-draft`: コメント、課題）は、今までどおり「書いたものはこの端末に残っています」と「ログイン」（同じタブで行って、戻ると欄に入っている）。残らない欄（設定の「どんなプロジェクトか」、名前など）は、フォームの下に「別のタブでログインしてから、もう一度送ってください」と出し、「ログイン」は別のタブで開く。書いたものは、開いたままの画面にある。前は、同じタブでログインへ行き、戻ると欄は空だった
- 残っていること: 閉じたカードや、離れた課題に「まだ送っていない文がある」ことは、開き直すまでどこにも出ない（下書きは欄に残っている）。箇所の印に小さく出すのが次の一歩。届かなかった後に文を書き換えて送ると、別の送信として扱うので、最初のものが届いていれば 2 つになる


### 画面を止めるページ

2026-12-27 に足した。ページ（HTML）のスクリプトは、外枠と同じスレッドで動く（`/c/<token>/` は同じサイトで、origin の無い sandbox）。重い計算の間は外枠の何も返事をせず、終わらないループなら、そのタブはずっと止まる。「ゴミ箱に入れる」はそのページの画面にしか無いので、開くたびに止まるページは、人には片づけられなかった。

外枠から止めることはできない。できるのは、次に開いたときに動かさないこと（`pages/script/busy.browser.ts`）。

- ページを開くとき、この端末に印を付ける（`localStorage` の `busy:<ページ>` に、版と、続けて何回目か）。枠が読み込まれてから 3 秒、外枠が動き続けたら印を消す。ほかの画面へ行ったとき、タブを閉じたとき、読み直したとき（`beforeunload` と `pagehide`）も消す。どれも、外枠が返事をしているときにしか起きない
- 印が 2 回続けて残ったページ（止まったままタブを閉じた、ということ）を、同じ版で次に開くと、枠を作らずに「ここで開いたとき、2 回続けてこのページが画面を止めたので、今は動かしていません。」と「それでも動かす」を出す。周りの画面（情報、版、コメント）はそのまま使えるので、ゴミ箱に入れることも、前の版に戻すこともできる。新しい版が公開されれば、印は合わなくなって、いつもどおり動く。「それでも動かす」でまた止まったら、次はすぐこの画面になる
- 1 回では止めない。WebKit は、開いてすぐ（3 秒以内）にタブを閉じたり別のアドレスへ行ったりすると、閉じるときの書き込みを落とすことがあり（Playwright の WebKit で 2 回に 1 回ほど）、印が残る。止まっていないページを止めたと言わないために、2 回続くのを待つ。そのぶん、本当に止まるページは 2 回止まる
- 自分のタブが付けた印では止めない。数秒で終わる計算は、終わってから印が消えるので、次も動く
- 届かないところ: 開いて 3 秒より後に止まるページ。HTML の編集画面のプレビュー（そこでも動く）。公開リンクで見る人
- ページを別のサイト（別のプロセス）から出せば、外枠は止まらなくなる。そのほうが根本だが、配り方が変わるので、していない

### 指で使う（スマホとタブレット）

2026-12-27 に直した。iPhone と iPad の大きさで、Safari のエンジン（WebKit）を指で叩いて確かめたときの引っかかり。

- **「メニュー」は、スマホの下の並びのどの画面でも 2 番目**（「ホーム」の次）。プロジェクトでは「ホーム・メニュー・トップ・課題・画面」、課題では「ホーム・メニュー・課題・コメント・編集」、ページでは「ホーム・メニュー・コメント・編集・このページ」。前は、プロジェクトで 4 番目、課題で 3 番目、ページで 2 番目にあり、メニューからページを開いて同じ場所をもう一度押すと「編集」が開いた。並びの先頭 2 つは道（ホームと左の一覧）、残りはその画面のもの、と決める（`fronts/screen.ts` の `dockPlaces` と `dockInside`、`pages/screens/page-frame.ts`）

- **下の並びの名前は、入らないときは印だけになる**。文字を大きくして読む人（ブラウザの文字が 150% や 200%）のスマホで、名前が隣とぶつかり、最後の 1 つが端で切れ、画面が窓より 11px 広くなっていた。並び（`.dock`）を入れ物（`container: dock / inline-size`）にして、幅を文字の大きさ（rem）で測る: 5 つなら 18.75rem、4 つなら 15.25rem、それより少なければ 11.5rem より狭いとき、名前をしまう（読み上げには残る）。前は「窓が 260px 以下で 5 つ」のときだけだった。390px のスマホでは、125% までは名前が出て、150% からは印だけ。しまった名前は自分の場所より広くならない（Safari では、最後の名前がはみ出して画面を広げた）。

- **ボードは、スマホを横にして戻しても、見ていた列にいる**。縦では 1 列ずつ（幅の 86%）、横では列が並ぶので、横にすると窓がボードを動かし、縦に戻すと別の列（3 列目を見ていたのに 2 列目）になっていた。読む場所、課題のシート、コメントのシートは同じ回転で残る。人が動かして（押す・触る・ホイール・キーの後のスクロール）先頭に来た列を、状態の名前で覚え、窓の幅が変わったら、その列が先頭でなければ戻す（`ui/frame/sight.browser.ts`）。窓が動かした分は覚えない: 幅が変わった知らせより先にボードのスクロールが知らされるブラウザもあるので、最後に人が触ったときの幅と違う間のスクロールも数えない。横にして別の列へ動かしたら、縦に戻したときはその列。

- **指で押すものは、縦も横も 40px 以上**（`pointer: coarse` のとき。見た目を小さいままにする所は、当たる所だけを広げる）。全部の画面を 3 つの大きさ（スマホ、縦と横のタブレット）と 2 つの言葉で測って直した。測り方は `browser/checks.ts` の `tooSmall`: 押せるもの 1 つずつ、真ん中から上下左右 19px の所に指を置いて、それ自身に当たるかを見る（前は 15.5px、つまり 32px）。当たる所が片側に寄っているものは、真ん中を通る縦と横の長さで見る。`every-screen.ts` が全画面で、`finger.test.ts` が押して開いたもの（カード、メニュー、返信の欄、ラベル、エディタのメニュー）で確かめる。直したもの:
  - コメントの一覧の引用（そこから文章の箇所へ行く唯一の道）: 22px → 40px（`::after`、1 語だけの引用も幅 40px）。上の行の時刻と「返信」の当たる所とぶつからないよう、指のときだけ 6px 下げた
  - コメントの時刻: 37×36 → 41×40。「返信」と「…」は、隣どうしで当たる所を取り合わない
  - タブレットのヘッダーのプロジェクト名（22px の文字）と、その右の道筋（課題、ページ、親の課題）: 38px → 40px、2 文字の名前（課題、設定）も幅 40px。スマホでは、タイルと隣の道筋が間の 10px を 5px ずつ分ける
  - スマホのプロジェクトのヘッダー: 名前の行（44px）の下 12px に、下の行（動いている課題 など）の当たる所が重なっていた。下の行を 2px 下げ、名前に 40px、下の行のリンクに 40px
  - 状態・優先度・ラベルのメニュー（36px）: 名前と値の並びの行を 40px に、1 行に立つものは `::after` で 40px
  - 「続きを読む」「変わっていない 8 行」「リンクを表示」などの折りたたみ（36px）: `::after` で 40px。「続きを読む」は、上の文に隠れていた上の端も当たる
  - タスクのチェックボックス: 当たる所を 38px → 42px、行の間を 4px 広げた
  - パネルを閉じる ×: 下の切り替え（コメント・情報・版）の当たる所が下の 4px に重なっていた
  - 画面を並べ替えるときのヘッダーの項目（38px → 40px）、エディタの題名の欄（36px → 40px、指のときだけ）
  - **シートのつまみ**（32px）: シートのすぐ上、影の部分の 16px に指を置いても、つまみと同じにシートを引ける（`ui/frame/sheets.browser.ts` の `gripAt`。押すだけなら影が閉じるので、同じこと）。左の一覧とプロジェクトのシートでは、つまみが最初の行の上 6px に重なっていたので、つまみを上の余白の 26px までにした。箇所のカードの上には影が無いので、つまみ自身が 8px 上へ伸びる

### プロジェクトのペイン

2026-12-27 に直した。左の一覧は毎日上から下へ読むものなので、そこでの小さな引っかかりを取った。

- **開いているページは、ポインターの載っている行より、いつも強い**。左の一覧では、強い順に 3 段ある: 居る場所（「ページ」など。紙の色の札、太字）、開いているもの・選んだもの（地 `--picked`、太字）、ポインターの載っている行（地 `--pointed`、ふつうの字）。前は、開いているページとポインターの行が同じ地・同じ字で、隣り合うと 2 つとも開いているように見えた。暗い画面では、ポインターの行のほうが濃かった
  - 字の太さでも分ける。灰色 2 つの濃さの違いは、画面や目によっては見分けにくいため。数や日付（`.m`、`small`）は太くしない
  - 暗い画面では、床（`--ground`）から居る場所の札（`--here`）までの幅が狭いので、左の一覧のポインターの地だけを薄くしてある。スマホの紙（下から出る一覧）は紙の色の上なので、3 つとも別の値（`.sheet.left`）
  - 色は `ui/style/tokens.css`、決まりは `ui/style/frame.css` の「The places inside」
  - 木の最初の行は、上の「ページ」の札から 2px 離す（上の行に並ぶ場所どうしの間と同じ）。前は付いていて、ポインターを載せると、行の地が札につながった。この行をキーで選んだときの枠は、行の内側に引く。外側だと、上に残る場所の並びに上の辺が隠れた（`pages/page.css` の `.places + .branch`）
  - 中央の一覧と表でも同じ（2026-12-27）。横に開いている課題の行は濃い地（`--fill-2`）、ポインターの載っている行は薄い地（`--fill`）。前は 2 つとも `--fill` だった。字は太くしない（題が折り返して、ポインターの下の行が動くため）。表の行は、ポインターが載っている間も、開いている行と同じ角の丸い形になる。右のペインなどの狭い所（表が行の並びになる所）では、地は行に付く（前は、ポインターを載せるとセルごとに地が付いた）。濃い地の上では、赤い「判断待ち」が 4.5 に届かない（4.2）ので、開いている行と押している行では、字の色に少し墨を混ぜる（`color-mix(in srgb, var(--shu) 86%, var(--ink))`）。決まりは `ui/style/parts.css` の `.row[aria-current]` と `fronts/front.css` の `.tablebox`・`.yours`
- **ペインをたたむと、横に広がるだけで、何も下へ動かない**。前は、左をたたむと、場所の並び（トップ・課題・ページ）が中央の上に 1 行入り、中央と右が 46px 下がって、その分低くなった
  - 幅 1000px から: 左が出ている間、場所は左の一番上にある。たたんでいる間（と、左の無い画面）は、上の行の、プロジェクトの名前の隣に並ぶ。上の行の高さは変わらない
  - そのとき、道順（「ページ › 親 › このページ」）の最初の 1 つは出さない。隣の場所の並びで、同じものに印が付いているため。場所の並びに無いとき（木がページを全部持っていて「ページ」の場所が無い、など）は出す
  - 701px から 999px: 上の行には入りきらない（道順とボタンで埋まる）ので、場所は上の行のすぐ下の 1 行で、左が出ても消えない。その代わり、左の中には場所を出さない。同じものを 2 か所に出さないため
  - 700px 以下は今までどおり（下の端の並びと、下から出る紙）
  - HTML では、場所の並び（`nav.tabs`）は上の行（`.head .line`）の中にある（`ui/frame.ts`）。701px から 999px では、そこから出して 1 行にする（`ui/style/frame.css` の「To 999 px」）
- **701px から 999px でも、左は、出したら出たまま**（ブラウザを画面の半分にしたとき、iPad を立てたとき）。そこでは左は中央の横に並び、何も隠さない。前は、中で何かを選ぶたびに閉じ、読み直しても閉じたので、ページを順に見るのに 1 ページごとに 2 回押した
  - 覚え方は、広い画面でたたんだときと同じ: このブラウザに、プロジェクトごと（クッキー `folded.<プロジェクト>` に `stays:1`。たたんだ・開いたの `left:`・`right:` とは別の値。広い画面は「出ている」が元の形、狭い画面は「出ていない」が元の形なので、片方で変えても、もう片方は変わらない）。サーバーがそれを見て描くので、読み直しても、ちらつかない
  - 横に 1 つしか並ばない幅なので、一覧の横で課題を開いたとき・「画面を変える」を開いたときは、左がその場所を譲り、閉じると戻る。その間に左のボタンを押すと、左が上に出る（次の画面へ進むと下がる）
  - 中で選ぶと閉じるのは、左が中央を覆う所（700px 以下の、下から出る紙）だけ
  - 仕組み: `ui/frame/sheets.browser.ts` の `fold`、`ui/screen.ts` の `leftStays`、`.proj.stays-left`
  - 左のペインのボタンの濃さは、この幅では、ペインを出す決まりと同じ条件で CSS が決める。サーバーは窓の幅を知らないので、`aria-expanded` には広い窓での値を書き、スクリプトが動いてから直る。前は、色もその属性に従っていて、閉じているのに、スクリプトが届くまで濃い色（開いている色）で出た
- **場所の並びは、左の一番上に留まる**（幅 1000px から）。長い一覧の下のほうのページを開くと、一覧が動いてそのページが見える所に来るので、前は、トップ・課題・ページが上へ流れて見えなくなり、ほかの場所へ行くには一覧を上まで戻す必要があった
  - 一覧は、場所の並びの下をくぐる。くぐったものがあるときだけ、並びのすぐ下で 8px かけて消える（`.left.went-under`、`ui/frame/lines.browser.ts`）。一番上では、最初の行は欠けない
  - ひとりでに見える所へ来るもの（開いたページ）と、キーで移った先の行は、並びの下で止まる（ペインの `scroll-padding-top`。並びが 2 行か 3 行かで変える）
  - 701px から 999px では、場所は上の行の下にあり、もともと動かない。700px 以下の紙は今までどおり（下の端の並びが、いつも見えている）
- **いま居る場所をもう一度押すと、読み進めた一覧が一番上へ戻る**。スマホの下の端の並び（「トップ」「課題」）が主な使い道で、親指 1 本で長い一覧の上へ戻れる（iOS のアプリのタブと同じ）。左の一番上の場所と、上の行の場所の並びでも同じ
  - 何も取りに行かず、履歴も増えない。動きを減らす設定では、すっと動かずにその場で替わる
  - 押した場所のアドレスが、いまのアドレスとちょうど同じときだけ（絞り込みや、横で開いた課題があるときは、今までどおりその場所の最初の画面へ行く）。もう一番上に居るときは、今までどおり画面を取り直す
  - 仕組み: `ui/frame.browser.ts` の `backUp`
- **矢印キーで、一覧を行から行へ進む**。ページの木、課題の一覧、ページの一覧で、行にフォーカスがあるとき、↓ と ↑ が次と前の行へ移す（前は、ペインが 40px 動くだけで、行を移すのは Tab だけだった）。Enter で開き、フォーカスは行に残るので、そのまま ↓ で次へ進める。メールや課題管理の、一覧と読む場所が並ぶ画面と同じ使い方
  - 矢印は、ペインの中を上から下へ通す。左なら、場所の並び → ページの木 → その下の一覧。端では止まる（回り込まない。そこで終わりだと分かる）
  - Home と End は、いま居る一覧（木なら木）の最初と最後の行
  - 行は見える所に来る。上へ進むときは、留まっている場所の並びの下で止まる
  - 行にフォーカスが無いとき（ペインそのものや、入力欄）は、これらのキーは今までどおり（スクロール、カーソルの移動）。Shift などと一緒のときも触らない
  - ページの木で開いたとき、フォーカスがページへ移らないのは、矢印で進んでいる間だけ（「キーは、目のあるところにある」）。印は `<html data-walks>`（画面のスクリプトは別々の束なので、DOM で伝える。行を離れると消える）
  - サイトにはほかに決まった型が無かった（メニューとボードは Tab だけ）。エディターの道具の並びと同じく、`tabindex` は変えずにフォーカスだけを移す
  - 仕組み: `ui/frame/keys.browser.ts`、`ui/dom.browser.ts` の `walks`、`pages/script/stage.browser.ts` の `takeKeys`

### ホーム（`/`）

- 上から、新聞の最新の号（あるとき）、決めてほしい課題（1 つ目は開いていて、その場で答えられる）、プロジェクト（1 つずつの札。課題のあるものは進み具合、読むものは続きのページ）、最近変わったページ
- 招かれた人には、見られるものだけが出る。決めてほしい課題は持ち主にだけ
- 新聞（2026-12-31）: エージェントが、起きたことを持ち主のためにまとめたページ。ラベルが `news` で、どのプロジェクトにも入らず、見られる人を絞ってあるものを新聞とみなす（`home/store.ts` の `IS_NEWS`）。3 つそろえて見るのは、`news` というラベルを自分の用に使っている人のページを、ホームの上へ持っていかないため
  - 出すのは、24 時間以内に出た最後の 1 号だけ。見出しは説明（`description`）を ` · ` で分けたもので、1 つ目を大きく出す。サイトは記事の中身を読まない
  - 1 日に何号も出るので、「最近のページ」には出さない。「すべてのページ」と検索には、ほかのページと同じに出る。「これまでの号」はラベル `news` の一覧

### プロジェクト

- 1 ページは 1 つのプロジェクトに入る（フォルダの形）。タグにしなかったのは、付け方がばらつくため
- 新しいページは、CLI（MCP サーバー）が動いているフォルダの git リポジトリの名前のプロジェクトに入る。名前は `origin` の URL の最後（`git@github.com:example/Harbor.git` なら `Harbor`）。`origin` がなければ、元のチェックアウトのフォルダ名（worktree のフォルダ名は使わない）。git の外ならプロジェクトなし。`CODESK_PROJECT` で上書きできる（空ならなし）
- 更新はプロジェクトを変えない。`project` を渡したときだけ移す
- 受け取ったプロジェクト名は、大文字と小文字を区別せずに今あるプロジェクトを探し、あればそのつづりを使う（`projectNamed`、`src/projects/projects.ts`。同じつづりのものが先。2026-12-25）。Members only の「Harbor」の横に、だれでも見られる「harbor」ができないように。公開・セット・移動・ブラウザの画面・課題のどれも同じ
  - 「今ある」とは、ページ（ゴミ箱を除く）か課題があるか、Members only であること。ページを全部よそへ移した名前は `spaces` に行が残っていても数えない。数えると、「harbor」のページを「Harbor」へ移してまとめた後も、「harbor」への公開が元の開いた場所へ戻ってしまう。ゴミ箱のページは、戻すときにその名前が今指すプロジェクトへ入れる（「harbor」の最後のページを消し、「Harbor」を作って Members only にした後に戻すと、「Harbor」に入る）
  - つづりだけを変える移動は 409 `same_project` で、変え方を答える（全部のページをよそへ移してから、新しい名前へ戻す）
- ページの「詳細」の「移す」から、持ち主が別のプロジェクトへ移せる

### プロジェクトの画面（`/p/:project`）

2026-12-25 に足した。プロジェクトごとに、見たいものが違う。進める仕事のあるプロジェクトと、順に読む本と、日々の記録では、最初に出てほしいものも、左に並んでほしいものも違う。そこで、枠はどのプロジェクトも同じにして、その中に何を置くかをプロジェクトごとに持つ。

- **枠**: 左端のプロジェクトの並び、上の行、左、中央、右、下の行。場所（トップ・課題・ページ）と「画面を変える」は枠のものなので、どう変えても無くならない。課題とページの全部は、いつも `/p/:project/issues` と `/p/:project/pages` で読める。だから、画面の作り方が悪くても、見えなくなるものは無い
- **中身**は、こちらの用意した部品の並び（「形」。JSON、16 KB まで）: `ask`（判断待ち）、`list`（課題かページの並び・木）、`pick`（ラベルやマイルストーンを選ぶ。選ぶと、ほかの部品もそれに絞られる）、`facts`（数・進み具合・リンク）、`page`（1 ページ、または読みかけの所）、`steps`（前と次のページ）。色・大きさ・HTML・SQL は書けない。部品の数にも上限がある（中央は 5 つまで、など。`packages/shared/src/front.ts`）
- **最初の形は、数えて決める**（`fronts/standard.ts`）。AI も設定も要らない
  - 課題があれば「仕事」: 判断待ちと、動いている課題が中央
  - 課題が無くページがあれば「読む」: 次に読むページが中央、木が左、前と次のページが下
  - ページが 8 つ以上あり、1 日より長い間に 1 つずつ足されたままで、木にも、セットにも、並べ替えたものにもなっていなければ「記録」: 一番新しいページが中央、月ごとの一覧が左
  - 一度決めた形は、数が変わっても変えない。開くたびに画面が変わると困るため。別の形が合うようになったら、エージェントに一言伝える
- **変えるのは**、持ち主か、持ち主のエージェント（`front_read` と `front_change`）
  - 持ち主が頼んだことは、すぐに変わる。元に戻せる
  - エージェントが自分で思いついたことは、部品を 1 つ、使っている場所の終わりに足すだけなら、すぐに変わり、「新しい」の印が付く（7 日に 1 つまで）。それより大きな変更は案になり、いまの画面と並べて見て、使うか見送るかを決める。見送ったものは、持ち主が望むまで出さない
  - 知らないサイトへのリンクを足すときは、頼まれたことでも、ブラウザで持ち主が確かめる
  - 「画面を変える」には、次に動くエージェントへの一言、案、手での並べ替え、これまでの変更がある。どの変更も、1 つずつ取り消せて、その日の画面にも戻せる
- 書くときは厳しく、読むときは寛く: 知らない言葉や無いラベルは、書くときに、あるものを添えて断る。読むときは、分からない部品があっても、残りをそのまま描く
- エージェントの書いたものを、こちらのオリジンで動かしたり HTML として描いたりはしない
- 画面 1 つで、D1 への往復は 3 回まで。読む行の数と一緒に `test/front-limits.test.ts` が数える
- D1: `fronts`（プロジェクトの今の形と、使っている標準の形）、`front_changes`（だれが、いつ、なぜ、持ち主の言葉）、`front_wishes`（エージェントへの一言）、`visits`（読みかけの所。本人にだけ見え、90 日で消す）

### スペース（プロジェクトの木と、見せる相手）

2026-11-19 に足した。Confluence のスペースのように、プロジェクトをページの置き場として使えるようにする計画の 1 段目。続きは「検索・リンク・版の比較」「ブラウザで書くページ」「コメント」「意味で探す」の節。

- プロジェクトの中のページは木になる。`artifacts.parent` が上のページ（同じプロジェクトの中だけ）、`position` が兄弟の中の順番。新しいページは兄弟の最後に付く
  - エージェントは `publish` の `parent`（ページの URL）で子ページを作り、`move` の `parent` と `position` で動かす。親を渡すと、ページは親のプロジェクトに入る
  - 自分自身や自分の下のページの下には置けない（Worker が確かめる）
  - 別のプロジェクトへ移すと、下のページもいっしょに移り、移ったページはそのプロジェクトの表紙の下（表紙が無ければ一番上）に付く。API の `move` で `parent` も渡したときは、その `parent` に従う
  - エージェントが動かしたページは、見せる相手が広がらない（2026-12-26）。上にあったページの制限から外れるときは、それを自分の制限として引き継ぐ（ゴミ箱と同じ `takeOver`）。Members only のプロジェクトから、ほかの人にも見えるプロジェクトへ移すのは断り（403 `opens_page`）、持ち主に頼む。持ち主や editor がブラウザで動かしたときは、移った先に従う
  - ゴミ箱に入れると、下のページは 1 つ上へ上がる（木がゴミ箱の中を指さない）。戻したページは、上にあったページのうち、まだある一番近いものの下に戻る（無ければ一番上）。別のプロジェクトへ移ったページの下でゴミ箱にあったページは、元のプロジェクトに残る
  - **戻したページの下には、入れたときに下にあったページも戻る**（2026-12-27）。ゴミ箱に入れたときに、どこにあって、どのページが上がったかを、監査ログのその行（`artifact.trash` の `metadata` の `above` と `under`）に書いておく。画面から戻すとき（`restorePage`、`src/pages/changes.ts`）は、その行を読み、上がったページのうち、今も同じプロジェクトで、上がった先にそのままあるものだけを、戻したページの下へ移す。戻すのと同じ 1 回の書き込みで行い、戻したページが元の所に戻れなかったときは何も移さない
    - 間にだれかが動かしたページ、ゴミ箱に入ったページは、そのままにする（後から自分で戻ったページは、戻った所にいる）
    - 表に列を足さずに済ませたので、覚えているのは監査ログが残る間（180 日。ゴミ箱は 30 日）で、`metadata` に収まる数（約 240 ページ）まで。監査ログが書けなかったとき、それより多いときは、今までどおり 1 つ上に残る
    - ビルドが同じ名前のページをまた作って戻すとき（`restored`）は、置く場所をビルドが決めるので、下のページは動かさない
- 表紙（2026-11-21 に足した）: プロジェクトの一番上のページのうち、ラベル `home` の付いた最初のものが、そのプロジェクトの表紙。表紙があると:
  - 親を渡さずに作ったページは、ブラウザで書いたものも、API（`publish`）で公開したものも、表紙の下に付く。ブラウザのフォームで一番上を選んだときだけ一番上に付く
  - 「読む」画面は、読みかけの所が無ければ、表紙を中央に出す
- 左の木は、いま読んでいるページの上を開いておく。`/p/:project/pages` は木の全部で、検索すると、合ったページとその上のページを残す
- プロジェクトの設定（`/projects/:name`、持ち主だけ）: 説明、見せる相手、メンバー、マイルストーン、GitHub
  - 見せる相手は「Everyone」（閲覧者の全員。これまでと同じで、既定）か「Members only」（持ち主と、メンバーに入れた人だけ）
  - Members only のプロジェクトのページは、メンバーでない閲覧者には、一覧にもプロジェクトのボタンにも出ず、`/a/:id` と `/a/:id/token` は 404（無いページと同じ答え）
  - メンバーの役割は viewer か editor。editor は、そのプロジェクトのページの親と順番をブラウザから変えられる（別のプロジェクトへの移動は持ち主だけ）。ブラウザでページを書くことも、課題を書くこともできる
  - 公開リンク（`/s/:id/:key`）はプロジェクトの見せる相手に関係なく、リンクを知っている人が開ける。エージェント（端末の署名）は持ち主の代わりなので、すべてのプロジェクトを読める
- D1: `spaces`（name、description、access）と `space_members`（space、user_id、role）。プロジェクトに初めてページが入ったときに `spaces` の行を作る。行の無いプロジェクトは Everyone と同じ。人を削除すると、その人のメンバーの行も消える

### 検索・リンク・版の比較

2026-11-19 に足した。スペースの 2 段目。

- 公開のとき、CLI がページの HTML（入口と、ほかの .html）から本文とリンク先を読み、`manifest` の `text`（10万字まで）と `links`（`/a/<id>` の id）で送る。Worker は解析しない（CPU の節を参照）。本文は script・style・コメントを除き、ブロックごとに 1 行にする。ページの script が実行時に書く文字は入らない
  - 古い CLI は `text` も `links` も送らない。そのときは前の本文とリンクを残す（タイトルと説明は更新する）
- 本文は版ごとに `versions.text` に置く（版の比較のため。版を整理すると一緒に消える）。今の版の本文は FTS5 の `page_text`（`trigram`）にも入れる。trigram は 3 文字の並びで引くので、単語の間に空白の無い日本語も、言葉の一部で見つかる
  - 検索はスペース区切りの言葉を全部含むページ。2 文字以下の言葉が混ざると trigram が使えないので、`instr` で全部を見る（個人の規模なら十分速い。`like` は使わない。D1 ではパターンが 50 バイトまでで、日本語だと 16 文字しか入らない）
  - 並びは bm25 で、タイトル、説明、本文の順に重くする。ゴミ箱のページは出さず、本当に消すときに索引からも消す
  - 見つけたページは、探した言葉の所で開く（2026-12-27。前はいつも先頭で開き、言葉は何画面も下にあった）。言葉で見つけた行のアドレスは `/a/<id>?find=<言葉>`（ラベルは入れない。意味だけで見つけた行には付けない）。サーバーは言葉をページの場所（`.stage` の `data-find`）に書き、画面のスクリプトが枠に伝える（`artifact:find`、`pages/script/found.browser.ts`）。枠の中では、コメントの印と同じ読み方（`marks.browser.ts` の `read`）で、見える言葉を探す。言葉がいくつもあれば、200 字のうちにいちばん多くの種類が集まる最初の所（検索の抜粋と同じ考え）。そこを窓の上から 3 割の高さへ動かし、言葉に色を重ねる（CSS Custom Highlight。ページの DOM は変えない）。色は、押すかキーを打つまで、長くて 8 秒。**見せるのは 1 回だけ**：`find` は `did` と同じく、ブラウザのアドレスにも、その画面のほかのリンクにも残さない（`ui/frame/turn.browser.ts`、`ui/screen.ts` の `addressWith`）。だから戻ったときと読み込み直したときは、読んでいた所に戻り、色は付かない。PDF はまだ 1 ページ目で開く
  - 画面: `/search?q=`。課題も一緒に探す。抜粋は見つかった所に印を付け、残りは全部エスケープする。索引の本文は書いたままの文（Markdown）なので、言葉がリンクのアドレスの中で先に見つかると、抜粋はそこで切られ、読める文には探した言葉が 1 つも無かった。そういう抜粋（1 画面に 20 件まで）は、本文をもう一度読んで、言葉が読める所で切り直す（2026-12-27。`pages/screens/search.ts` の `cutWhereRead`。エージェントへの答えは書いたままの文なので変えない）。その本文は、索引（`page_text`）からではなく、版（`versions.text`。本文つきで来た一番新しい版のもの = 索引が持っているもの）からページの id で読む: 索引は言葉でしか引けず（`id unindexed`）、id で 1 件を読むと、サイトの全ページの本文をたどる（600 ページのサイトで、検索 1 回に 600 行余分に読んでいた。`test/front-limits.test.ts` の `/search?q=tideway` が行数を押さえる）。読める所かどうかは 1 か所ずつ描いて確かめるので、確かめる数も 1 画面で 200 か所まで（前は本文ごとに 200 か所で、リンクの並んだページが 20 件当たると 4,000 回描いた）。Members only のプロジェクトのものは、見られる人にしか出ない。エージェント（`GET /api/v1/search`、MCP の `search`、`codesk search`）は全部を探せる
- リンクは `links`（from_id、to_id）に今の版の分だけ置く。ページの「詳細」に、このページを指すページと課題、このページが指すページを出す。見られないページは出さない
- ページの中のリンクで別のページへ移れるようにする。sandbox はページから外枠を動かさせないので、`/c/*` が HTML の最後のバイトの後ろに `<script src="/c/<token>/!artifact/nav.js">` を足す（解析しないので CPU は使わない。`</html>` の後ろでも body として動く）。この script は、同じホストの `/a/<id>` へのリンクのクリックを受けて、外枠に `postMessage` で頼む。外枠は、送り主が自分の iframe であることとパスの形を確かめてから移る
  - `!` は公開できるファイル名に使えないので、ページのファイルと重ならない
  - 公開リンクと、新しいタブで直接開いたページでは、ふつうのリンクとして動く。`target="_blank"` のリンクは今までどおり新しいタブで開く
  - サイトのほかの画面（課題 `/issues/HAR-12`、プロジェクト `/p/Harbor`、検索など、`/c/` の外の全部）へのリンクは、新しいタブで開く（2026-12-27）。サイトの画面は枠の中に入れさせない（`frame-ancestors`）ので、そのまま進むと枠が真っ白になっていた。`nav.js` が、押したときにリンクへ `target="_blank"` を付ける。紙の中のリンクも同じ。外枠ごと移ることは、ページから外枠に住所を渡すことになるので、していない
- ページの `#` と外枠のアドレスバーの `#` をそろえる（2026-11-21）。`nav.js` は、ページの `#` が変わると外枠に `artifact:hash` で知らせ、外枠はアドレスバーの `#` を書き換える（`hashchange` で知る。`history.replaceState` はイベントが出ないので 1 秒ごとにも確かめる）。人がアドレスバーの `#` を書き換えると、外枠が `nav.js` に渡し、`nav.js` は同じ文書のままその `#` へ移る（読み直さない）
  - 読む人がページの中のリンクで移ったときは、ブラウザの履歴にも 1 つ足し、「戻る」で前に読んでいた所へ戻る。履歴は枠ではなく外枠が持つ。枠が持つと、枠が無くなった後で戻れないため。読んでいた位置も `artifact:spot` で外枠に知らせ、また開いたときに同じ所へ戻す
  - iframe は外枠のスクリプトが作り、src にアドレスバーの `#` を付ける。だから `/a/<id>#…` のリンクは、最初からページのその場所を開く。公開リンクも同じ。スクリプトの無いブラウザには `<noscript>` の iframe を出す
  - 「新しいタブで開く」のリンクにも今の `#` を付ける。`/a/:id/open` のリダイレクト先に `#` は無いが、ブラウザがリンクの `#` を引き継ぐ
  - ページの状態（開いている paper、選んだタブなど）を `#` に書いておけば、リンクでも読み直しでも同じ所を開ける。skill にそう書く。Markdown のページは、描いた後に `#` の見出しへ移る
- ページの PDF を、横の「紙」で開く（2026-12-06）。sandbox の中や、CSP の sandbox が付いた別のタブでは、PDF を表示しないブラウザがある。そこで `nav.js` は、同じトークンの下の `.pdf` へのリンクのクリックを受けて、外枠に `artifact:paper` でファイルのパスを送る。`download` 属性の付いたリンクは今までどおりダウンロードする。`target` は問わない
  - 外枠は、送り主が自分の iframe であることと、パスの形（相対パス、`.pdf` で終わる、空・`.`・`..` の区切りが無い、`/` や `!` で始まらない、512 字まで）を確かめる。紙に、同じ sandbox のフラグの iframe を置き、`/c/<token>/!artifact/pdf.html#file=<パス>` を開く。トークンは送り主の枠と同じなので、リースの延長がそのまま効く
  - 紙の並べ方・浮かせ方・閉じ方は「紙の中の紙」（下）を見る
  - `pdf.html` は PDF.js（`pdfjs-dist`、版を固定、jsDelivr）でページを描く。モジュールは import map の `integrity` で確かめる。PDF.js の worker は、ページと同じスレッドで動かす。opaque origin からは Chrome で worker を作れず、作れるブラウザでも worker の中の import は integrity を確かめないため。大きな PDF では、開くときに少し待つことがある
  - 文字の対応表（CMap）・フォント・色のプロファイル・画像の wasm は、同じ固定の版のフォルダから読む。そのため `pdf.html` の CSP だけ、`connect-src` にそのフォルダを足す。ページ自身と、ほかのファイルの CSP は変えない
  - 紙の中でできること: 文字の選択とコピー、検索（Ctrl+F・Cmd+F、Enter で次、Shift+Enter で前）、拡大・縮小と幅に合わせる、パスワード付きの PDF。ないファイル・PDF でないファイルは、そう知らせる。PDF の中の外へのリンクは新しいタブで開く。Esc で紙を閉じる
  - PDF は、開いたらすぐキーで読める（2026-12-27）。Page Down・Page Up・Space・矢印・Home・End は、PDF の画面のどこを最後に押していても（帯のボタン、何もない所）、ページを送る。検索やパスワードの欄で打っている間と、ボタンの上の Space は別。ブラウザがキーで送るのはフォーカスのある所だけなので、`pdf.browser.ts` は、送るキーが来たときに、ページの入れ物（`#container`）へフォーカスを移す。紙で開いたときは、PDF の枠が読み込まれた時に、紙にあるキーを枠の中へ渡す（読む人がその間にほかへ移っていたら渡さない）。Esc は枠の中からも紙を閉じる。別のタブで開いた PDF も、開いてすぐキーで読める
  - 拡大と縮小は、Ctrl（Mac は Cmd）＋ホイール、Ctrl＋「+」「-」「0」、トラックパッドの 2 本指でもできる（2026-12-27）。ポインタかキーが PDF の画面にある間だけ受けて、ブラウザがサイト全体を拡大するのを止める。その外では、ブラウザのいつもの動きのまま。ホイールは、ポインタの下の所を動かさずに拡大する（1 目盛りで約 1.2 倍）。2 本指は、Chrome などでは Ctrl 付きの細かいホイールとして、Safari では `gesturechange` として届き、開いた分だけ拡大する。「0」は幅に合わせる。キーは、書かれる文字より先にキーの番号で見る（日本語のキーボードでは「+」が別のキーにあり、ブラウザ自身もキーで見るため）。タブレットの画面を指でつまむ操作は、ブラウザに任せたまま（`render/pdf/zoom.browser.ts`）
  - PDF の読んでいた所と大きさを残す（2026-12-27）。読み直した後も、ほかの画面から「戻る」で帰ってきた後も、同じ行が同じ大きさで出る。前は、リンクの `#page=N`（無ければ先頭）と幅いっぱいに戻っていた
    - 所は、PDF のアドレスと同じ書き方で持つ：`page=12&zoom=150,0,640`（何ページ目、何 % か `page-width`、左上に来ているページの中の点）。PDF.js がそのまま読み書きする形（`updateviewarea` の `pdfOpenParams`、`PDFLinkService.setHash`）。受け取る側は形を確かめる（`pdfZoom`: 10〜2500 %、整数の点 2 つ。ほかは捨てる）
    - `pdf.html` は、止まって 250 ms たつと自分のアドレスの `#` を書き換える（`history.replaceState`。sandbox の中でも動き、`hashchange` は出ない）。新しいタブで開いた PDF は、これだけで読み直しても同じ所に出る。`history.state` は使わない（origin の無い文書では、Chromium が読み直しで捨てる）
    - 紙の中の PDF は、外枠が描き直す。`pdf.html` は外枠に `artifact:pdf-spot {page, zoom}` で知らせ、外枠は、ページの読んでいた所（`spot`）と同じく、ブラウザの履歴のその歩に持つ（`history.state.pdfs`。鍵は、持ち主・ファイル・リンクの言うページ）。localStorage の紙の並びには入れない：ほかのタブや次に開いたときは、リンクの言う所から始まる。右のパネルやページの中の `#`、ページの別のファイルへのリンク（`artifact:file`）で歩が増えたときと、「戻る」で前の歩に帰ったときは、開いている PDF の今の所をその歩に書く
    - 読む人が紙を閉じたら、その歩から消す。もう一度リンクを押すと、リンクの言うページが開く
    - 読む人が動かすまでは書かない。頼まれた所へ PDF.js が動いた結果は 1 px ずれることがあり（WebKit は scrollTop が整数）、読み直すたびに書くと少しずつ流れる
    - `pdf.html` の `#` が外から書き換えられたとき、ファイルが同じなら読み直さずにその所へ移る。ファイルが違えば、今までどおり読み直す
    - 「幅に合わせる」のボタンの押された形は、PDF.js の `scalechanging`（`presetValue` が `page-width` か）に従う。残した所が % なら押されていない形で開く
  - 帯のダウンロードは `GET /a/:id/file?v=&path=` を通す。押したときに、リースの無い短い URL を作ってリダイレクトする（「新しいタブで開く」と同じ考え）。枠と同じリース付きの URL を帯に置くと、リンクをコピーして渡された人が、開いている間ずっと読めてしまうため。そのページの PDF だけ、見られる人だけ
  - PDF へのリンクの `#page=N` は、そのページから開く。リンクは `document.baseURI` で読む（`<base href>` のあるページでも、ブラウザと同じ所を指す）
  - ほかのページも紙で開く。ページの中のリンク（ほかのページ、束の中のページ、ページの PDF）を押すと、そのページの中に紙が開く。リンクと、左の木や一覧にあるページを、マウスかペンで運び出すと、放した所に開く
  - 運ぶのはブラウザのドラッグ＆ドロップではなく、ポインタで行う。sandbox の iframe から外枠へのドラッグ＆ドロップは、外枠に dragover・drop が届くかがブラウザで違い、試験の道具（Playwright）では Chrome の本当の動きを確かめられない。`nav.js` は、8px 動いたところでリンクに `setPointerCapture` し、位置を `artifact:carry`・`-move`・`-drop`・`-cancel` で外枠に送る。ポインタをつかまえているので、外枠や紙の上、枠の外に出ても位置が届く（Chrome と Firefox で確かめた）。外枠は iframe の位置を足して、自分の座標にする
  - 運べるリンクでは、ブラウザ自身のドラッグを止める（`dragstart` を取り消す）。運び終えたときのクリックは、クリックとして扱わない。運んでいる途中の Esc でやめる。指（touch）では運ばない（スクロールと区別できないため）。紙を並べる場所の幅が 560px より狭いときも運ばない
  - 紙にページを出すときは `GET /a/:id/token?lease=1` で、リース付きの URL とタイトルをもらう。見られないページは 404 で、紙にそう出す。外枠は、自分の枠と同じように、期限の 2 分前に `POST /a/:id/lease` でリースを延ばす
  - 紙の中のページのリンクは紙の中で開く（`artifact:navigate` を、送り主が紙なら紙で受ける）。紙の中のページの PDF は、そのページのトークンで紙に出す。帯の「Go to this page」で、紙のページへ移る
  - 紙ごとに iframe を作り、紙に出すものを変えない。iframe の `src` を変えると、ブラウザの履歴が 1 つ増え、「戻る」で紙の中だけが戻ってしまう（Chrome で、3 回変えると 2 つ増えた）
  - 運ぶ合図（`artifact:carry`）はページが送るので、信じるのは一部だけにする（2026-12-06 のレビューで直した）。始まりの位置が送ってきた枠の中でなければ受けない。運ぶものの名前の札は、ページの場所の上でだけ見せる（外枠のバーの上には出さない）。送ってきた枠が読み直されたとき、外枠が押されたとき、15 秒動きが無いときに終える。狭い所では、外枠が `artifact:carry-off` で枠に伝え、`nav.js` は運ばない（ブラウザ自身のリンクのドラッグもそのまま）
  - 公開リンクの画面では紙を開かない。PDF は、同じ `pdf.html` を新しいタブで開く
- 紙の中の紙（2026-12-07、[paper-in-paper](https://github.com/Keyhole-Koro/paper-in-paper) にならう）。ページは根の紙で、枠の場所がその部屋。リンクを押すとその紙の中に、運ぶと放した部屋に、子の紙が開く。紙の帯で、ほかの部屋や部屋の中のほかの場所へ移す。浮かせるボタンで、中に開いている紙ごと、ほかの紙の上に浮かせる（もう一度押すと元の場所へ。Shift を押しながら部屋の上で放すと、そこへ入れる）。× と Esc（最後に触った紙）で、中の紙ごと閉じる
  - どの紙の `section` も、ページの枠と同じ場所（`.desk`）の子で、`left`・`top`・`width`・`height` で置く。入れ子は見た目だけで、DOM の中では並んでいる。iframe は DOM の中で動くと読み直しになるので、移す・浮かせる・戻すでは、場所と大きさだけを変える（読み直さないことを Chrome で確かめた）。動くときは 0.16 秒で滑らかに動く（動きを減らす設定では動かない。ドラッグ中も動かさない）
  - 紙をどこに置くかは、並べ方のエンジンが決める。キャンバス（枠の場所と、浮かぶ紙それぞれ）ごとに 1 つ。外枠は、開く・閉じる・移す・触ったを伝え、`layout(幅, 高さ)` で箱（紙の場所、帯の有無、紙自身の中身の場所）、動かせる仕切り、畳んだ紙の札、エンジンが閉じた紙を受け取る。ページの枠には帯が無い
  - 並べ方はページの「詳細」で選び、ブラウザが覚える（`localStorage` の `artifact.paperLayout`）。シンプル（既定）: 紙の中身と開いた子が部屋を分け合う。部屋が横長なら横に、縦長なら縦に並べる（正方形に近い方）。仕切りで重みを変える。重みは中身が 1.2、子が 1。人が変えない限り大きさは変わらない
  - シンプルな並べ方で、**読める幅を守る**（2026-12-27。前は最小が横 160px で、紙を開くたびに全部の列が細くなり、1440px の窓で 4 枚並べるとページが 250px、紙が 208px になった）。部屋の 1 つの部分は横 340px（約 40 字）・縦 110px より小さくしない。部屋に並ぶのは、その幅で入る数だけ。**入らない紙は、長く使っていないものから畳んで、キャンバスの左端の札にする**（paper-in-paper の札と同じ見た目と場所。札の分 32px だけ、ページは右へ寄る）。札を押す（キーでも）と、その紙が元の順番の場所に戻り、キーもそこへ行く。代わりに、いちばん長く使っていない紙が札になる。紙を閉じて場所が空けば、札の紙は自分で戻る。畳んだ紙は閉じない（枠は読み込んだまま、書きかけも残る）。紙の中の紙は、畳んだ紙と一緒に隠れる。ページ自身の中身と、最後に使った紙 1 枚は、どんなに狭くても出す（浮かぶ小さい紙の中など）。幅ごとの数（左の一覧を開いたまま）: 窓 1920px（場所 1586px）はページと紙 3 枚、1440px（1106px）はページと紙 2 枚、1194px（860px）と縦の 834px（740px）はページと紙 1 枚、1000px（666px）と 700px は下の「狭い場所」になり、紙がページを覆う。仕切りを動かしても 340px より細くはならない（`layout.ts` の `LEAST_WIDTH`・`withoutRoom`・`tabsOf`）
  - paper-in-paper: ライブラリの React を使わない入口（`@keyhole-koro/paper-in-paper/core`）の状態と並べ方を使う。触った紙（帯を押す、紙の中を押す・キーを打つ。ページと PDF の画面が `artifact:touch` を送る。0.4 秒に 1 回まで）ほど場所が広い。部屋が狭くなると、使っていない紙の中身を左端の札に畳み、畳んだ紙はやがて閉じる。札を押すと戻る。紙の帯の高さ（40px）をライブラリに渡し、ページの枠の帯は上にはみ出させて切る。仕切りは無い。**札があるときは、札の分 32px だけ、ページと紙を右へ寄せる**（2026-12-27。ライブラリは札の場所を取らないので、前は札がページの文の上に載っていた。シンプルな並べ方と同じにした）。紙の最小の幅は 240px のまま（340px にすると、ライブラリは、部屋が狭くてほかに畳むものが無いとき、中に紙を持つ紙を中身ごと閉じる。タブレットで、ボートとその中のエンジンを開いたあと庭を開くと、札にならずに 2 枚とも消えた）
  - paper-in-paper の分は `src/pages/papers/paper-in-paper.ts`。ほかのスクリプトと同じく、組み立てるときにライブラリごと束ねる。`/assets/paper-pip.js` で配り、選んだ人のブラウザだけが読む（約 52KB、gzip で 13KB）
  - 帯のボタンは、ページへ移る・ダウンロード・浮かせる・閉じる。紙が狭いと、親の名前、リンクの言葉の順にしまう（container query）。運んでいる間は、入る部屋を点線で囲み、入る場所に線を出す。初めて紙が開いたとき、紙の使い方を 1 回だけ出す（閉じると、ブラウザが覚える）
  - 重なり: 紙は深さごとに 10 + 2×深さ、仕切りは 90（そのキャンバスの部屋に立つ紙すべての上。2026-12-27 までは親の 1 つ上で、紙の下だった）、札は 100。指（`pointer: coarse`）には仕切りの真ん中の 80px が幅 40px で当たるが、紙の下にあったので、紙の側の半分は紙（の枠や帯）に隠れていた: 紙の側に 10px ずれた指では線が動かず、縦長のタブレットでは帯をつかんで紙を持ち上げてしまった。当たる所を端から端までにはしない（ページと紙の縁にある文字やボタンを押せなくなる）。仕切りは、つかんだ所から指の動いた分だけ動く（前は指の真下へ飛んだ。当たる所が広いと、つかんだ瞬間に最大 17px 飛ぶ）。浮かぶ紙は 1000 から 100 ずつ（触った紙が上）。並べる場所は `isolation: isolate` なので、メニューや左の一覧はその上に出る
  - 並べる場所の幅が 718px（読める幅 2 つと仕切りと札。2026-12-27 までは 560px）より狭いときは、並べ方を使わず、どの紙もその場所いっぱいに開き、最後に触った紙が上。紙を開くことがブラウザの履歴の 1 歩になり、「戻る」で上の紙から閉じる。浮かせる・仕切り・札は出さない。上の行と、スマホの下の並びは隠れないので、いつでもほかへ移れる
  - ページが紙を開けるのは、読む人がそのページで操作したとき（ブラウザのユーザーアクティベーション。枠の中のクリックやキーで、外枠にも付く）だけ。運び始め・触った知らせも同じ。開いている紙は 30 枚・8 段まで。触った知らせは、1 つの紙から 0.3 秒に 1 回まで。自分のページへのリンク（`/a/<自分の id>#見出し`）は、中に写しを開かず、そのページを見出しへ動かす（`artifact:hash`）。開いている紙はページごとにブラウザが覚え、また開くと同じ紙が開く
  - 1 つの部屋に、同じページ（同じ版）や同じ PDF の紙は 1 枚だけ（2026-12-27）。もう開いているものの別の場所へのリンク（`/a/<id>#見出し`、`sails.pdf#page=3`）は、2 枚目を開かず、開いている紙をその場所へ動かして、縁を光らせる。ブラウザのタブが、開いている文書の別の見出しへ移るのと同じ。紙はそれからその場所を覚える（帯の「ページへ」の行き先と、次に開いたときの場所）。場所の無いリンクは、紙を見せるだけで、読んでいる所は動かさない。枠には `artifact:hash` で伝える（PDF の画面は `#page=N` を聞いて、読み直さずにそのページへ行く）。枠は、今と同じ `#` を言われても、もう一度そこへ動く（読み進めた後で、同じリンクを押したとき）
  - ドラッグ（帯・仕切り・浮かぶ紙の角）は、離す・取り消し・ポインタを失う・Esc・その紙が閉じる、のどれでも終わる。Esc は、開いているメニュー、ドラッグ、運ぶ、最後に触った紙の順にやめる・閉じる
  - paper-in-paper が自分で閉じる紙の中に浮かぶ紙があれば、その紙の親へ移す（一緒に閉じない）。ページと PDF の画面は、ポインタを離したときに「触った」を送る。外枠で紙を押したときも、離すまで並べ直さない（押している所が動かないように）
- 版の比較（`/a/:id/diff?from=&to=`）: 2 つの版の本文を Worker が行ごとに比べて描く（`core/merge.ts` の、Myers の差分。`ui/changes.ts`）。足した行はプロジェクトの色と ＋、消した行は灰色と −。変わった行の前後 2 行だけ見せ、残りは畳む。どちらの版も選び直せる。ほかに変わったファイルは名前を出す。本文の無い版（0009 より前、古い CLI）はそう伝える

### 最近の動き・ウォッチ・通知

2026-11-19 に足した。Confluence に近づける 2 回目の 1 段目。

- ページの作成・変更、コメント・返信・解決を、1 件ずつ `activity` に記録する（誰が、どのページで、どの版・どのコメント）。`/activity`（見られるページの分だけ）、エージェントの `activity`（`GET /api/v1/activity`）で見る。180 日で消す
- ウォッチ（`watches`）: ページか、プロジェクト全体。ページの「詳細」と、プロジェクトの「最近の動き」で切り替える。人がページを作る・保存する・コメントすると、そのページを自動でウォッチする
- 通知（`notifications`）: 動きを、それにかかわる人に 1 件ずつ届ける。理由は強い順に「mentioned」（コメントで名前を出された）、「thread」（自分が書いたスレッドへの返信と解決）、「watching」。やった本人と、そのページを見られない人（Members only のプロジェクトのメンバーでない人）には届けない。90 日で消す
  - 左端のベルに未読の印を出す。`/notifications` で一覧、「すべて既読にする」で全部既読。そのページを開くと、そのページの変更についての通知は読んだことになり、コメントを開くと、コメントについての通知も読んだことになる
  - 課題のコメントは通知にならない（2026-12-27 に、何も無いときの文をそのとおりに直した）。足すには記録する場所が要る: `activity.artifact_id` は `not null` で、通知は `activity_id` を指すので、課題のコメントを指す列を `notifications` に足すか、ページの無い `activity` を許すマイグレーションと、通知の問い合わせ・行の行き先（`/issues/<番号>#c-<id>`）・既読にする所・ベルの数の変更が要る
  - 届けるのはアプリの中だけ。メールやブラウザのプッシュ通知はしない。携帯やパソコンを鳴らすのは[緊急](#緊急alarms)だけ（2026-12-31）
- メンション: コメント欄で「@」を打つと、そのページを見られる人の名前を出す。選ぶと本文に「@名前」が入り、その人の id がフォームと一緒に送られる。本文に「@名前」が残っている人だけに届ける（名前の文字から推測はしない）。表示では「@名前」を強調する（DOM で組み立て、HTML として読まない）

### 設定と共有: 続けて使うフォーム、開く行、作ったリンク

2026-12-27 に決めた。設定を実際に触ると、マイルストーンを 1 つ足した後、キーがフォームを離れていて、次の名前を打っても何も起きなかった。

- **一覧に 1 つ足すフォームは、足した後も次の 1 つのためにそこにある**。足したものが一覧に出たとき、フォームは空に戻り、最初の欄にキーがある。Enter で送っても、ボタンを押しても同じ。プロジェクトの設定のマイルストーンとメンバー、ページの「見る人」に入れる人
  - 送ってから答えが来るまでに、同じフォームの続きやほかの欄を書き始めた人のキーは取らない
  - 仕組み: `form()`（`ui/parts.ts`）の `again` が `data-again` を付け、`ui/frame/writing.browser.ts` が、送ったものが届いた後の画面で、同じ宛先のフォームを空にして最初の欄へ移す。一覧が空から 1 行になるときは、フォームが描き直されて別の要素になるので、要素ではなく宛先で探す。スクリプトが無いときは、いつもどおり画面を読み直す

- **小さな行（`details.fold`）を開くと、開いたものが見える所に来て、書く欄があればそこにキーがある**。ページの「詳細」の「移す」の中の「新しいプロジェクトに移す」は、窓の下の端より下に欄が開き、キーは行に残っていた。人がプロジェクトを作る道はここだけなので、開いたらすぐ名前を打てるようにした
  - 開いたもの全体が入るだけ、その場所（面やペイン）を送る。端にぴったり付かないよう 16px 空ける。入りきらない長いもの（変更のない行、済んだコメント）は、始まりがもう見えているので動かさない。ページの「詳細」の、その場で開く行の中（「新しいプロジェクトに移す」）でも同じで、動かすのはここだけ
  - 仕組み: `ui/frame/folds.browser.ts`。押したその場で開いて欄へ移す（ブラウザに任せると開くのが後になり、スマホでキーボードが出ない）。Enter でもう一度押すと閉じ、キーは行に残る

- **1 回だけ使えるリンクを見せる画面は、自分の住所を持つ**。新しい招待リンクと、スマホでログインする QR コード（とその下のリンク）は、フォームの答えそのものだったので、読み込み直すか、戻って進むと「ここには何もありません」になり、招待リンクは二度と見られなかった。スマホは、リンクを貼りに別のアプリへ行って戻るだけで、タブを自分で読み込み直す
  - フォームは `/settings/invites/〈封〉`、`/account/phone-link/〈封〉` へ送る（303）。〈封〉は、リンクのトークンを、作ったセッションのために暗号化したもの（`accounts/shown.ts`、`core/sealed.ts`: `SESSION_SECRET` とセッションの id から HKDF で作った鍵の AES-256-GCM）。サーバーに置くものは増えない（これまでどおりトークンの sha256 だけ）
  - 同じブラウザは、そのリンクが**まだ使える間**、同じ画面をもう一度見られる。招待は使われるか、無効にされるか、7 日たつまで。QR コードは読み取られるか、2 分たつまで。3 つとも同じにしたのは、見せる相手が「いま作れる人」だけだから: そのセッションを持つ人は、いつでも新しいリンクを作れる
  - 住所だけでは何も出ない。別の人、同じ人の別のブラウザ、ログアウトした後のセッション、`SESSION_SECRET` を替えた後は、封が開かない。履歴や共有した画面に住所が残っても、リンクは漏れない
  - 見せられないとき（使われた、無効にした、期限が切れた、封が開かない、古い住所 `/settings/invites`・`/account/phone-link`）は、同じ場所に、もう見せられない理由と、新しく作るボタンと、戻る道が出る。「何もありません」にはしない
  - QR コードの画面は、開いたままでも、コードが終わると自分でそう言う（2026-12-27）。前は、スマホが読み取った後も 2 分たった後も、読み込み直すまで使えないコードを出したままだった。ほかの画面と同じ仕組み（`ui/frame/fresh.browser.ts`）で、30 秒ごとと、画面に戻ったときに `/account/phone-link/〈封〉/pulse` へ「まだ使えるか」の 1 語（`works`・`over`）を聞き、変わったら画面を読み直す。ほかのセッションには、いつでも `over` と答える。このために `/account/phone-link/〈封〉` も、枠のスクリプトが読み込まずに描き替える画面に入れた
  - まだ使われていない招待は、「人」の一覧に 1 件ずつ並び、それぞれに期限（日と時刻）と「無効にする」がある（2026-12-27）。前は「招待リンク 2 件」の 1 行で、ボタンは全部をまとめて無効にし、1 件だけは止められず、どれがどれかも分からなかった。リンクそのものは、作った画面にしか出さない（サーバーにあるのは sha256 だけ）。フォームの宛先は `POST /settings/invites/〈トークンの sha256〉/revoke`。開いたままの古い画面から、もう使われたか無効になったものを押すと、409 でそう言う。まとめて無効にする `POST /settings/invites/revoke` は無くした。記録は 1 件ごとに `invite.revoke`（前の `invite.revoke_open` は、古い記録を読むために言葉だけ残す）
  - 招待の画面の言葉は「表示されるのは、いまだけです」から「使われるまで、このブラウザのこの画面でもう一度見られます」に変えた
  - cookie に入れる案は取らなかった: すべてのリクエストに付いて回り、消す時を決めるものが要る。D1 にトークンを置く案も取らなかった: 「sha256 だけを置く」を崩す

- **リンクを作ったら、次にすることはコピー**。ページの公開リンクを「リンクを作る」「新しいリンク」で作った直後と、招待リンクの画面では、「コピー」にキーがあり、Enter でコピーできる。前は、キーがパネルや中央の面にあり、ボタンまで Tab で探す必要があった
  - 仕組み: `copyLine()`（`ui/forms.ts`）の `isNew` が、ボタンに `autofocus` を、行にリンクそのものを鍵（`data-key`）として付ける。鍵があるので、「新しいリンク」を続けて押しても、毎回別の行として描かれ、まだ誰も押していないボタンにキーが移る。公開リンクは、画面が「作った」と言うとき（`did=shared`・`reset`）だけ。期限を延ばしたときや読み込み直したときは、キーを動かさない
- **開いていた行は、読み込み直しても開いている**。ページの「詳細」の「見る人」「公開リンク」「移す」の中のフォームは、その行を開いた住所（`?access=1`・`?share=1`・`?move=1`）へ戻る。前は `?about=1` へ戻り、画面の上では開いたままなのに、読み込み直すと閉じていた（`back()` と `besideWords()`、`pages/screens/page-about.ts`・`page-shown.ts`）

- **「すべて既読にする」は、何件を既読にしたかを言い、元に戻せる**。ヘッダーの 1 回の押し間違いで、まだ見ていないものの印が全部消え、何も言わず、戻す道もなかった。下の端の行に「27件を既読にしました」と「元に戻す」が出る（スレッドを解決したときと同じ形）
  - 列もテーブルも足していない。1 回の「すべて既読」は、全部に同じ時刻（ミリ秒）の `read_at` を書くので、その時刻が「この 1 回で既読にしたもの」の印になる。行の住所は `did=〈印〉.read.〈件数〉.〈時刻〉`、「元に戻す」は `POST /notifications/unread`（`at=〈時刻〉`）で、本人の、その時刻に既読になったものだけを未読に戻す（`markAllRead()`・`markUnread()`、`pages/notifications.ts`）
  - 件数は、ベルの数と同じ数え方（一覧に出るもの）。ゴミ箱のページや、もう見られないページのお知らせも既読になり、元に戻すと一緒に戻るが、数には入れない
  - 既読にするものが 1 つもなければ、何も言わない。戻した後は「未読に戻しました」

### ラベル

2026-11-19 に足した。2 段目。

- ラベルは、プロジェクトや木をまたいでページをまとめる言葉（「decision」「draft」「template」）。1 語（文字・数字・`-`・`_`、30 字まで）で、小文字にそろえ、空白は `-` にする。1 ページ 20 個まで（`labels` 表、0013）
- 付け方: 公開のとき（manifest の `labels`。更新で省くと今のまま、渡すと置き換え）、`POST /api/v1/artifacts/:id/labels`（`set`・`add`・`remove`）、ページの「詳細」（そのページを直せる人だけ）。ラベルを変えても新しい版にはしない
- 見方: ページの一覧の行に出る。一覧の上のラベルを選ぶと、そのラベルのページだけになる（`?pages.label=…`）
- 検索: 語の中の `label:名前` は、そのラベルを持つページだけに絞る。`label:` だけなら、そのラベルのページを新しい順に並べる
- ゴミ箱から消えたページは、ラベル・最近の動き・その通知・ウォッチも消す

### テンプレートとマクロ

2026-11-19 に足した。3 段目。

- テンプレート: ブラウザで新しいページを書くとき、何から始めるかを選ぶ。組み込みは Blank page・Meeting notes・Decision record・How-to・Overview of a section（`src/pages/templates.ts`）。決めたラベル（decision など）も付く。同じプロジェクトの Markdown ページに「template」ラベルを付けると、それもテンプレートとして選べる。本文の最初の見出しを新しい題に替え、「template」以外のラベルを引き継ぐ
- マクロ: Markdown のページで、1 行に 1 つだけ書いた `{{…}}`。コードブロックの中と、文の途中のものは展開しない
  - `{{toc}}` 見出し（h2・h3）の目次。見出しには id を振る
  - `{{children}}` このページの下のページ
  - `{{recent}}` このプロジェクトで最近変わったページ（10 件）
  - `{{label 名前}}` そのラベルのページ（見られるものだけ、50 件）
  - `{{include URL}}` 同じプロジェクトの Markdown ページを、その場に埋め込む（1 ページに 5 つまで、200 KB まで。埋め込んだ先のマクロは展開しない）
- データの渡し方: 描画はサンドボックスの中（`doc.js`、marked の拡張）。目次以外は `/c/<token>/!artifact/macros.json` に問い合わせる。サーバーはそのときページの Markdown を読んでマクロを拾い、トークンを発行した人（viewer トークンに `u` として入れる）が見られるページだけを返す。公開リンクのトークンには何も返さない（`{"public":true}`）ので、公開ページから他のページの題名は漏れない
- 編集画面の「入れる」で、目次・子ページ・最近・ラベル・埋め込みを 1 行として入れられる。編集中は、中身の代わりに名前の付いた札で見える

### デザイン指示

2026-12-23 に足した。CLI と一緒に配る skill（`codesk-design`）は、更新のたびに上書きされる。持ち主が自分の好みを残す場所を、サイトの中に作った。

- 指示は、「design-instructions」ラベルの付いた Markdown のページ。プロジェクトの無いページは全ページ向け、プロジェクトにあるページはそのプロジェクトのページ向け（`src/pages/design.ts`）。新しい表や画面は作らず、エディタも版の履歴もいまのものを使う。ラベルを「design」にしなかったのは、設計のページにもう使われているため
- 書き始めるのは、`/settings/design` か、プロジェクトの設定から（`POST /new` の `template=design`）。設定には、どのページがどこに効いているかを並べる
- 渡し方: エージェントは、ページを書く前に `design`（`GET /api/v1/design`）を呼ぶ。返すのは、全ページ向け、プロジェクト向けの順で、違うところはプロジェクト向けが先。1 ページ 10,000 字まで（それより長いと、続きを `read` で読むように返す）
- 効く順: 持ち主の指示が、配った skill より先。ただし、サンドボックスの決まり、読み込めるホスト、「秘密を書かない」は変えられない（破ると動かないか、漏れるため）
- 読み忘れへの備え: MCP サーバーの `instructions` と `publish` の説明と skill の手順の 1 番に、先に `design` を呼ぶと書く。それでも読まずに公開したら、`publish` の結果で 1 回だけ伝える
- だれの指示か: エージェントが従う文なので、持ち主のものだけを使う。このラベルを付けられるのも、付いたページを直せるのも、持ち主（と、持ち主の代わりのエージェント）だけ。最後に保存したのが招いた人のページは渡さず、設定とページの上に「従わない」と出す
- エージェントが指示を書き換えるのは、頼まれたときだけ（ツールの説明と skill に書く）

### ページごとの権限

2026-11-19 に足した。4 段目。

- ページは 3 通り: プロジェクトの決まりどおり、編集できる人を絞る（見られる人は変わらず、挙げた人だけが直せる）、見られる人を絞る（挙げた人だけが見られる。「編集」の人は直せる）。`artifacts.restriction` と `page_access`（0014）
- 下のページにも効く。ページが見えるのは、そのページと上のページのすべての制限が、その人を通すときだけ。直せるのも同じ。プロジェクトの決まり（Members only、editor）が先にかかり、制限はそれを狭めるだけ。持ち主（root）はいつでも全部見て直せる。エージェントは持ち主の代わりなので、API は全部見える
- 設定するのは、そのページを直せる人（ページの「詳細」。絞ってあるページは、上の行に「限定」と出る）。制限をかけた人は自動で「編集」に入り、自分を外すことはできない。挙げられるのは、そのプロジェクトを見られる人だけ
- 効く場所: ページ（見えなければ 404）、トークン、版の比較、コメント、ウォッチ、一覧・木・プロジェクトのページ数、検索、リンク、ラベル、最近の動き、通知（作るときも出すときも）、@ の候補、マクロ、エディタのメニュー、テンプレート、新しいページの親（直せるページの下にだけ）。数え方は再帰の CTE で、制限のあるページが 1 つも無ければ 1 回の問い合わせで終わる
- 制限のあるページをゴミ箱に入れると、下のページは上に移るので、そのページの制限を引き継ぐ（強いほうの制限と、各人について 2 つのうち弱いほうの権限）。だれも、それで見られるようにはならない
- ゴミ箱から戻したページも同じ（2026-12-25）。上にあったページのうち、もう上に無いもの（後からゴミ箱に入った、別のプロジェクトへ移った、ビルドが別の所に置いた）の制限を引き継ぐ。どれも `takeOver`（`src/access/access.ts`）が、木を変えるのと同じ 1 回のトランザクションで行う
- 戻したページの下へ戻るページ（2026-12-27）は、上がったときに引き継いだ制限を持ったまま戻る。戻したページの制限がまた上に来るので、見られる人は増えない（狭いままのことはある。広げるのは持ち主が自分で）
- 初めから持ち主だけのページを作れる（2026-12-31、`POST /api/v1/artifacts/closed`、`codesk publish --only-me`）。公開してから絞ると、その間は招かれた人に見え、通知も出る。manifest の項目にしなかったのは、知らない項目を古いサイトが黙って落とし、だれでも見られるページにしてしまうため。住所が別なら、古いサイトは 404 を返し、何も公開されない。もうあるページに `--only-me` を付けたときは、見る人を絞ってあればそのまま新しい版にし、絞っていなければ断る
- 開いているページの iframe の URL は、制限をかけても最長 10 分は使える。リースの次の延長で断られる

### 同時編集

2026-11-19 に足した。5 段目。打った文字がその場で互いに見える共同編集ではなく、「誰が編集中か」を見せ、保存がぶつかったら 3-way マージする形。

- 編集画面は開いている間、20 秒ごとに `POST /a/:id/presence` を送る（`presence` 表、0015。1 分より古い行は数えず、毎日の掃除で消す）。答えで、ほかに編集中の人と、その間に保存された版を知らせる。閉じるときと保存したときに行を消す
- ページを見ている人には、1 分に 2 回の `GET /a/:id/pulse` で、新しい版と編集中の人を出す。新しい版は 1 行で勧めるだけで、押すまで、読んでいるページは変えない
- 保存は `merge: true` を付けて送る。始めた版より新しい版があれば、サーバーが行ごとの 3-way マージ（`src/core/merge.ts`、Myers の差分で両方が残した行を軸にする）をする
  - 別々の行の変更なら、合わせたものを新しい版として保存する（`merged: true`）
  - 同じ所を違うように変えていたら保存せず、両方の文を並べて見せる。所ごとに、自分の・相手の・両方のどれを残すかを選ぶ。選ぶまで、どちらの文も失わない。スクリプトの無いときは、git と同じ印（`<<<<<<< your text` / `=======` / `>>>>>>> v6 by Sam`）を付けた本文を返す。この印が残ったままの保存は断る（本文に元からある印は、git の説明などの文として扱う）
  - 相手の版が、自分で保存したもののとき（同じ人の別のタブや端末）は、自分の名前を相手として出さない（2026-12-27）。「第2版で、あなたが別のタブか端末から、同じ所を変えています。」と言い、選ぶのは「このタブ・第2版・両方」。前は「Mika が同じ所を変えています」「自分・Mika・両方」と出て、ほかの人が入ったように読めた。409 の答えの `yours: true`（`pages/store.ts` の `savedByWhom`。ブラウザで保存した版の `created_by` が、送った人のものかどうか）で見分ける
  - 編集画面をもう一度見たとき（タブに戻ったとき）は、20 秒を待たずにすぐ `presence` を聞く。別のタブで自分が保存した版も、戻ってすぐ「第2版が保存されました。」と出る
  - タイトルは、その人が変えたときだけ送る。変えていなければ、間に付け直された名前のまま。記入の自動保存では変わらない（2026-12-25 に直した。それまでは、開いたときの名前に戻していた）
  - 変わったものが無い保存は版を作らず、今の版を返す（デザインの指示のページは別。ほかの人が書いた文も、持ち主が保存すればエージェントが従うので、版を作る）。Markdown のページが間に HTML に（またはその逆に）変わっていたら、書いたものを入れる所が無いので 409 にする
  - `merge` を付けない保存（以前の動き）は、これまでどおり 409

### HTML のページをブラウザで直す

2026-11-19 に足した。2026-12-26 に作り直した（それまでは、CodeMirror 5 を CDN から読み、ページのサンドボックスの中で動かしていた）。

- エージェントが書いた HTML のページも、直せる人（持ち主・プロジェクトの editor・ページの制限で通る人）は「編集」で直せる
- 編集するのは CodeMirror 6。CDN からではなく、ほかのスクリプトと同じように束ねて `/assets/code.js` で配り、この画面だけが読む。読めなければ普通の入力欄になり、それでも保存できる
- 直せるのはテキストのファイル（html・css・js・json・svg・txt・md・csv・xml・yaml、1 MB まで）。1 つずつ `GET /a/:id/files` で読む。UTF-8 でないファイルは断る（保存すると壊れるため）。セットで公開したページでは、ほかのページの入口のファイルは出さない
- 幅があれば、コードとプレビューを並べる。狭ければ、どちらかを見る。プレビューは `/c/<token>/!artifact/preview.html` で、公開したページと同じ sandbox と CSP の中で動く。`srcdoc` にしないのは、こちらの画面の CSP を引き継いで、ページのスクリプトが動かないため
  - 打つ手が 0.4 秒止まって、文が変わっていれば描き直す。読んでいた位置は変わらない。リンクは働かず、ページのスクリプトがフォーカスを取ることもない
  - プレビューの言葉を押すと、コードのその場所へ移る。ページのスクリプトも同じ知らせを送れるので、人が本当に押したとき（ユーザーアクティベーション）だけ受ける
- 保存は、変えたファイルだけを送る（`files`）。サーバーが HTML から本文とリンクを取り出し直す（CLI と同じ `pageText` / `pageLinks`）。セットのページでは入口のファイルだけを読む。ほかの HTML は別のページで、その人には閉じているかもしれない。間に保存されていれば、ファイルごとに 3-way マージする（同時編集と同じ）。1 つのファイルの衝突を直してもらった後も、ほかのファイルの元は開いたときの版のままにする。直したファイルの元だけを、`file_bases`（`{パス: 版}`）で送る。全部の元を新しい版にすると、ほかの人が 2 つめのファイルにした変更を、だまって上書きしてしまう（2026-12-25 に直した）
  - 同じ瞬間の保存に追い越されて送り直すとき（409 で `by` が無い答え。2 回まで）は、元の版（`base_version`）もそのたびに読み直す（2026-12-27）。1 回目に決めた版のまま送ると、その間に書き始めた別のファイル（元がもっと古い版）が、新しい版から書いたものとして扱われ、ほかの人がそのファイルにした変更が消えた

### 意味で探す

2026-11-19 に足した。スペースの 4 段目。言葉が違っても、同じことを書いたページが見つかるようにする（「パスキーの登録」で「ログインの鍵を足す」の段落）。

- ページのタイトルと本文を 800 字ほどの段落に分け（1 ページ 16 段落まで）、Workers AI の `@cf/baai/bge-m3`（多言語、1,024 次元）でベクトルにして、Vectorize の索引 `artifacts-pages`（cosine）に `<id>:<n>` で入れる。どの版のベクトルを持っているかは D1 の `page_vectors`、段落の文字は `page_chunks` に置く
- 公開・保存のたびに、応答を返した後（`waitUntil`）で埋め込む。版の変わっていないページはやり直さない。短くなったページの余った段落は消す。ゴミ箱を本当に空にするときに、ベクトルも消す
- 前からあるページは、`/settings/search` のボタンで 10 件ずつ埋め込む（ボタンは残りが無くなるまで繰り返す）。毎日の後片付けでも 10 件ずつ進める。1 回のリクエストで呼べる数に収めるため
  - 0009 より前のページは本文が D1 に無いので、先に `codesk reindex` で、CLI が今の版のファイルから本文とリンクを読み直して送る（`PUT /api/v1/artifacts/:id/text`。版は作らない）
- 検索は、言葉の検索（FTS5）と、言葉をベクトルにして近い段落を 100 個（中身を付けずに引ける上限。長いページは近い段落をいくつも持ち、少ないとほかのページの席が無くなる）引いたもの（cosine 0.5 未満は捨てる）を、順位の逆数（RRF、k = 60）で 1 つに並べる。意味だけで見つかったページには「by meaning」を付け、合った段落を抜粋にする。Members only の扱いとゴミ箱は言葉の検索と同じ。ただし 100 個には、その人に見えないページの段落も入る。見えないページに近い段落がとても多いと、見えるページが漏れることがある（索引には続きを引く方法がなく、だれが見られるかも入っていない）。言葉の検索では漏れない
- Workers AI と Vectorize の binding はデプロイの設定（`scripts/config.mjs` が書く `wrangler.local.toml`）にだけある。テストと `wrangler dev` は言葉だけで探し、意味の部分は偽物の AI と索引を渡して確かめる。binding が無いとき、Workers AI が断ったとき（無料プランで 1 日分を使い切ったなど）は、言葉の検索だけで答える
- 費用: 埋め込みは 100 万トークンで 1,075 Neurons。無料の 1 日 10,000 Neurons で、毎日 900 万トークンほど埋め込める。保存は 1 段落 1,024 次元なので、無料プランの 500 万次元で約 4,900 段落。検索は 1 回 1,024 次元で、月 約 29,000 回
- 索引は `scripts/deploy.mjs` が無ければ作る（`wrangler vectorize create artifacts-pages --dimensions=1024 --metric=cosine`）

### ブラウザで書くページ

2026-11-19 に足した。スペースの 3 段目。エージェントの HTML のページとは別に、人がブラウザで書くページ。

- 中身は Markdown（入口は `index.md`）。持ち主と、プロジェクトの editor が書ける。`/new` で、置く場所とひな形を選んで書き始め、ページの「編集」（`/a/:id/edit`）で直す
- 表示は、ほかのページと同じ sandbox の中で動く。`/c/:token/!artifact/doc.html` を出す。`!` は公開できるファイル名に使えないので、ページのファイルとは重ならない。marked と DOMPurify（jsDelivr。版を固定し、integrity を付ける）で描く。読み込めなかったときは、Markdown をそのまま見せる
- 編集画面（`src/pages/editor/text/`）は、見えるとおりに書く形。ProseMirror を束ねたこちらのスクリプト（`/assets/edit.js`）で、CDN は使わない。2026-12-26 に作り直した。それまでの Toast UI Editor は、保存すると、触っていない所まで自分の書き方に直し、`{{…}}` を逃がし、画像を base64 で本文に入れていた
  - **触っていない所は、1 文字も変えない**。書いた所だけを Markdown に直し、それをもう一度読んで、書いたものと同じに見えることを確かめる
  - こちらに見せ方の無いもの（生の HTML など）は、その場に元の文のまま見せる。いつでも Markdown のまま書く形に切り替えられ、位置は変わらない
  - 打った印は、その意味になる（`- ` で箇条書き、`**太字**`）。直後の Backspace で、打った文字に戻る。貼り付けた文は Markdown として読む（Shift を押しながらなら、そのまま）
  - 画像は、選ぶか貼り付けると本文に出て、保存するときに初めて送る。本文から消えた画像は、次の版に入れない
  - リンクの欄は、サイトのページを探して選べる。何も書かずに Enter を押しても、選んでいないページは入らない（どの行にも印を付けない）。探している間は「探しています…」、サイトにつながらないときはその理由を、候補の場所に出す
  - **キーは、書いている所にある**（2026-12-27）
    - Tab は文章の中にとどまる。箇条書きの中では字下げ、表の中では次のマス、動かすものが無い所では何もしない（タブの字は入れない。行の頭に入ると、その行がコードになる）。そのとき下の行で、Esc に続けて Tab を押せば外へ出られると知らせる。項目の四角は Tab の順に入れない
    - 表の中の上下の矢印は、上下の行の同じ列へ進む（いた所の横の位置で列を選ぶ）。表の端からは表の外へ、表の上下の行からは表の中へ。マスとマスの間に、字を打てる場所は作らない（`table_row` の `allowGapCursor: false`）
    - やり直すものが無いときの Ctrl+Shift+Z と Ctrl+Y は、何もしない（取り消しに落ちない）
    - **日本語の変換を確定する Enter は、確定するだけ**。Safari は、確定の Enter を `compositionend` の後に `keyCode 229` で送る（`isComposing` は偽）。Enter や Esc で何かをする欄は、どれも `isConverting`（`src/ui/dom.browser.ts`）で両方を見る。題、リンクの欄、検索と置換、コメント、課題、記入欄も同じ
    - **全角の印も、半角と同じ意味になる**。`ー`・`－`・`＋`・`＊` と全角の空白で箇条書き、`１。`・`１．`・`１）` で番号、`［　］`・`［ｘ］`・`「　」` で項目の四角、`＃` で見出し、`＞` で引用。変換を確定した後にだけ見る（変換の途中では何も変えない）。かぎ括弧は、中が空白のときだけ四角にする（「x」と書いた文は文のまま）
    - 下の行のボタン（「捨てる」「取り消す」など）を押して、その行が消えたり入れ替わったりしたら、キーは書いていた所へ戻る（ページでは枠の中の、前にいた所へ。`artifact:keys`）。指で使う画面では、キーボードが出ないよう、代わりに出たボタンへ移す
    - タブレットを回したり、窓を低くしたりしたら、カーソルのある行を見える所へ戻す（Markdown の欄でも）
  - **Ctrl+S（⌘S）は、保存して、そのまま書き続ける**（2026-12-27）。カーソルも位置も動かさず、下の行に「17:13に保存しました。」と出す。変えた所が無ければ送らず、「保存する変更はありません。」。上の「保存」ボタンは、書き終えた人のもので、保存してページへ戻る（ボタンの説明に両方を書く）。毎日書く人は、手癖で何度も Ctrl+S を押す。そのたびに読む画面へ出されると、書く流れが切れる。書き終えたときは、出来上がりを見に戻るのが自然なので、ボタンは今のまま
    - どちらも、押したらすぐボタンを薄くし、長引けば「保存中…」と出す。**保存の間に打った字は捨てない**。サイトへは押したときの文を送り、その後に書いたものは、保存した文の上に、まだ保存していない続きとして残る（題も同じ）。ボタンで保存している間に書き足したときは、ページへ戻らず編集画面に残る
    - **保存の間にもう一度押したら、その保存の後に、押したとおりにする**（2026-12-27）。遅い回線で、A を書いて Ctrl+S、B を書いてまた Ctrl+S（手癖）と押すと、2 回目は捨てられ、1 回目の答えで「17:13に保存しました。」と出た。B はこの端末の書きかけにあるだけなのに、保存されたように読めた。2 回目の押しは覚えておき（`#next`）、1 回目が保存できた後、書き足した分があれば続けて保存する（下の行は「保存中…」のまま）。Ctrl+S の後に「保存」ボタンを押した人は、書き終えた人なので、残りを保存してページへ戻る（書き足していなければ、そのまま戻る）。覚えるのは 1 つで、ボタンが Ctrl+S に勝つ。1 回目が保存できなかったら、覚えた押しは捨てる（下の行が理由と次にすることを言う）
      - もう一度押さなかった人には、「17:13に保存しました。その後に書いた分は未保存です。」と言う。**保存していない言葉があるのに、「保存しました」だけを出すことはない**
    - その間にほかの人も保存していたら、返ってきた文に、後から書いたものを行ごとに合わせる（`src/pages/editor/later.ts`）。同じ行だったら、文と元の版をそのままにして、次の保存で選んでもらう
    - **並べて見せる両側は、いつも今の文のもの**（2026-12-27）。サイトが「同じ所をほかの人も変えています」と断る答えは、送った時の文から作られる。押した後に書き足していると、選んだ側の文が画面の文と入れ替わり、後から書いた分が黙って消えた（Markdown の欄では、取り消しでも戻らなかった）。答えが来たとき、画面の文が送った文と違っていたら（`hasGoneOn`）、両側を見せずに、打つ手が 0.4 秒止まるのを待って、今の文でもう一度送る。その答えで両側を見せる。見せている間は文を書けないので、選んだものは、いつも画面の文の全部を持っている。HTML のページのファイルも同じ
    - **保存の途中でよそへ行った人には、行った先で結果を言う**（2026-12-27）。離れるときに「「船」を保存しています…」、届いたら「「船」を保存しました。」。編集画面の中身は、答えが来るまで捨てない。保存できた文の書きかけはそこで消すので、ページのボタンが「続きを書く」のまま残ることも、保存済みの文を「まだ保存していない変更」として出すことも無い。そのページに戻っていたら、保存した版をそのまま見せる
      - 届かなかったときは「「船」を保存できませんでした。書いたものはこの端末に残っています。」と「続きを書く」。書きかけは残る
      - 答えの前に窓ごと読み直したときは、書きかけが残る。次に編集画面を開いたとき、サイトの文と同じなら、何も言わずに消す
  - **作ったばかりのページの「やめる」は、ページをゴミ箱に入れる**（2026-12-27）。「新しいページ」は題を決めた時点で第 1 版を作るので、やめた人の一覧に空のページが残っていた。第 1 版のままで、その人がブラウザで 1 分以内に作ったページの編集画面は、「やめる」に印を付ける（`wasJustBegun`、`src/pages/screens/edit.ts`。その窓の `sessionStorage` にも覚える）。押すと、第 1 版のままなら（`if_version`。間に保存されていたら 409 で残す）ゴミ箱に入れ、ページの一覧へ「戻る」に 1 歩を足さずに移り、「「月曜の打ち合わせ」は一度も保存しなかったので、ゴミ箱に入れました。」と「元に戻す」を出す。書いていたものも一緒に戻る
    - ゴミ箱に入れられるのは持ち主だけなので、持ち主でない人の「やめる」と、リンクや「戻る」で離れた人には、消さずに「「…」は、作ったときのまま残っています。」と言う。持ち主には「ゴミ箱に入れる」ボタンも付ける
    - 一度でも保存したら、ふつうのページ
    - **「作ったばかり」には終わりがある**（2026-12-27）。窓の `sessionStorage` の覚えには時刻が無く、タブが開いている限り残った。ひな形から作って何も書かずに離れ、数時間後に同じタブで「編集」を開いて「やめる」を押すと、「作ったときのまま残っています」と言われた後なのに、ページがゴミ箱に入った（下のページは 1 段上がる）。覚えは、編集画面が開いていた最後の時から 1 分だけ持つ（`until`。開いている間は 20 秒ごとと、離れるときに延ばす。読み込み直しや、少しよそを見て戻るには足りる）。「作ったときのまま残っています」と言ったら、その場で忘れる。その後の「やめる」は、ふつうの「やめる」（書きかけを捨てて、ページへ戻る）。サーバーが印を付ける最初の 1 分は、今までどおり
    - 保存は「取り消し」の 1 歩にしない。文は保存された版を元にしたままなので、取り消してから保存すれば、そのときの文が保存される。HTML のページでは、ほかの人が間に保存していなければ、変えていないファイルの元も新しい版へ進める
  - **場所は、読む画面と書く画面の間でも保つ**（2026-12-27、`src/pages/script/places.browser.ts`）。ページと編集画面は、同じ言葉を違う高さに見せる 2 つの画面なので、場所は言葉で渡す（見えている最初の言葉か、カーソルのある所の言葉。何文字目か、同じ言葉の何回目か、上の端からの距離）
    - 「編集」を押すと、読んでいた行が同じ高さに出て、カーソルはそこにある。ページは、止まってから場所を知らせる（250 ミリ秒）ので、「編集」を押した瞬間にも聞く（`artifact:where`）。いちばん上にいるときは場所を渡さず、編集画面は今までどおりに始まる
    - 保存・「やめる」・「戻る」でページへ戻ると、書いていた行が同じ高さに出る。まだ保存していない言葉はページに無いので、そのうちページにある、いちばん長い部分を探す
    - 書きかけは、最後に書いていた場所も覚えている。「続きを書く」は、最後の字の後ろから続く
    - HTML のページでも同じ。コードの中の場所は、プレビューを押したときと同じ方法で探し、逆に、カーソルのある所がページでどの言葉になるかを出す
    - 場所は、その窓の `sessionStorage` に置く。ページ（枠の中）は何でも送れるので、受け取る側が形と長さを確かめる。できるのは、編集画面を違う行で開かせることだけ
    - **アドレスが場所を頼んでいるときは、そちらが勝つ**（2026-12-27）。見出しへのリンク（`#…`）、通知からのスレッド（`?thread=`）、検索で見つけた言葉（`?find=`）で、その歩に初めて来たとき。書いていた場所は 1 時間残るので、編集画面から窓ごと離れた人（別のアドレスを打つ、外のリンクから戻る）が、後でリンクからページを開くと、頼んだ所ではなく、前に書いていた所に出ていた。場所を頼まないアドレスで来たときは、今までどおり書いていた所。「戻る」で前の歩に帰ったときも、今までどおり（`pages/script/place.browser.ts`）
  - **ひな形から始めたページ**は、最初の言葉を書く所にカーソルがある（空の行か、「出席者：」のようにコロンで終わる行の後ろ。無ければ題の下の行）。題の前には置かない。言葉の無い項目（`- [ ]`）は、「[ ]」という字ではなく、後ろに書ける四角として見せる
- **書きかけは失わない**。保存していない文は、書いた人の名前でブラウザに残り（30 日）、ページのボタンが「続きを書く」になる。スクリプトが無ければ、普通の入力欄で書いて保存できる
- 外枠と枠の中をつなぐ線（2026-12-25、`src/render/frame/line.browser.ts`）: ページへの記入は、読む人の名前で保存される。枠の中には、リンクやブラウザの「戻る」でほかの人のページも入るので、送り主が枠の窓だというだけでは信じない。枠の中の文書が、リンクを押せるようになる前に `MessageChannel` を作り、片方の端を自分のアドレスのトークンと一緒に外枠へ送る（`artifact:line`）。トークンはほかのページには分からない。外枠は、自分が開いたトークンの最初の 1 本だけを受け、保存に関わるやりとりはその線だけで行う。同じページのほかのファイルはトークンを知っているので、線を受けるのは、枠を最初のファイルで開いたときだけ（「ページのファイルが画面に言えること、言えないこと」）
- 「戻る」や読み直しでは、ブラウザが枠を最後に見せていた所（前の版や、リンクの先のページ）で開くことがある。前の版に記入すると、間に保存された文を消してしまう。そこで、枠はスクリプトが毎回新しく作る。枠の中のページは、読み込みが済むと自分のアドレスのトークンを外枠に知らせ（`artifact:ready`）、外枠は `POST /a/:id/lease` の答えで、それが自分のページのどの版かを知る。違うものなら、枠を自分が渡したアドレスに戻す。アドレスの期限が切れていれば、枠の中の 403 のページがそう知らせ（`artifact:ran-out`）、外枠は 1 回だけ枠を戻す
- 保存は新しい版になる。`base_version` が今の版と違い、合わせられなければ 409 で、今の版の番号を返す（上書きしない）。本文（Markdown）は検索と版の比較に、`[文字](/a/<id>)` はリンクに入る。1 MB まで
- 版の `created_by` は端末を指すので、ブラウザでの編集は人ごとの「ブラウザ用の端末」（`web-<user id>`、公開鍵なし、最初から失効）で記録する。署名には使えず、設定の端末の一覧にも出ない
- エージェントも、`.md` のファイルを `publish`（`url` 付き）すれば、そのページを直せる。CLI は `.md` のとき、本文に Markdown を、リンクに Markdown のリンクを送る

### Markdown の中の図

2026-12-30 に足した。決まった名前のコードを、それが表す図にして見せる。Markdown のページ（公開リンクと `{{include}}` も）、課題の説明・問い・コメントとそのプレビュー、ページへのコメントの、どこでも同じ。HTML のページは今までどおり、自分でライブラリを読んで描く（codesk-design の `diagrams.md` と `charts.md`）。

| 名前 | 何のためか | 何が描くか |
|---|---|---|
| `mermaid` | 流れ・やりとり・状態・予定・マインドマップなど。何があるかを書けば、並べるのはライブラリ | Mermaid 13.0.0（2.7 MB、届くのは 0.92 MB） |
| `vega-lite` | データのグラフ。何を何で見せるかを JSON で書く | Vega 6.4.6 と Vega-Lite 6.5.0（合わせて届くのは 0.26 MB） |
| `sketch` | 箱と矢印、比べるもの、画面の案、印を付けたスクリーンショット。1 行 1 部品と字下げで書く、自前の短い書き方 | 自前（`render/diagrams/sketch.browser.ts`）。読むライブラリは無い |
| `svg` | 自由に描く絵。間取り、装置、画像への書き込みなど、上の 3 つに種類の無いもの | ブラウザ。読むライブラリは無い |

動かして使うもの（スライダー、計算、地図）は、HTML のページで作る。よそで決まった書き方があるものは、それを使う。エージェントがもう知っていて、説明が要らないため。自前の書き方は、それでは手間がかかるものにだけ足した（下の「`sketch`」）。

- **図は 1 枚の絵**（`ui/diagrams.browser.ts`）。描いた SVG を `data:` の `<img>` にして、コードの場所に置く。絵の中ではスクリプトもリンクも動かず、外のものも読めない。だれがどんな図を書いても、変わるのは見た目だけになる。自由に描いた SVG から何かを取り除く処理も要らない。代わりに、図の中の言葉は選べず、コメントも付けられない。コードは隠して残し、編集画面と `read` で読むものは変わらない
- **サイトの画面は、今までどおり外から何も読まない。** どれも、だれが書いたか分からない文を読む大きなライブラリなので、ログインしている窓では動かさない。画面に最初の図が出たときに、見えない枠を作る（`/c/!diagrams/frame.html`。sandbox と応答ヘッダーはページと同じ。だれにも同じもので、トークンも要らない）。図の文を `postMessage` で渡し、絵を受け取る（`ui/frame/diagrams.browser.ts`、`render/diagrams.ts`）
  - 枠は言葉ごとに 1 つで、窓が開いている間使い回す。1 つのライブラリが届かなくても、ほかの図は待たずに出る。図ごとに枠を置く案は採らなかった。Chrome は origin の無い枠のキャッシュを枠ごとに分けるので、図の数だけ読み直すことになる
  - 受け取ったものも信用しない。形と大きさを確かめ、絵としてだけ使う。1 つの図が枠の中のライブラリを壊せたとしても、届くのは、その窓の同じ言葉の図（文と絵）まで
  - 何かが届かなかった枠は捨てる。次に出てきた図は、新しい枠で描く
- **Markdown のページは、自分の sandbox の中で描く**（`doc.js`）。marked と同じく jsDelivr から、版を固定し、integrity を付けて読む。その図の無いページは読まない
- **グラフのデータは、文の中か、ページと一緒に出したファイルから**（`"url": "sales.csv"`）。ほかの場所からは読まない。課題とコメントにはファイルが無いので、文の中だけ
- **Worker では描かない。** CPU 時間が足りず（「Worker の CPU 時間を使わない」）、文字の幅も測れない
- **昼と夜の 2 枚を一度に描き**、どちらを見せるかはブラウザが決める（`<picture>`）。開いている間に夜になっても、描き直さない。色はサイトのもので（`render/diagrams/colours.ts`。`tokens.css` と同じことを試験が確かめる）、図の文が選んだテーマや `config` は効かない
  - 色だけで見分けるもの（折れ線、円、棒の組）には、別に 8 色ある。昼も夜も、隣り合う色が色覚の違いによらず見分けられ、地の色からも見分けられることを確かめて選んだ（2026-12-30、OKLab の差で隣どうし 9.7 以上）。明るさと鮮やかさをそろえて色相だけ変えた 8 色では、足りなかった
  - 文は、色を名前で呼べる（`var(--text)`、`var(--series-1)`）。HTML のページの `theming.md` と同じ名前にした。自分の色だけで描いた SVG は、夜は白い紙の上に置く。黒い線が見えなくなるため
- **字は読める大きさを保つ。** 図の字は 12〜14 px。場所が狭ければ 11 px（サイトで一番小さい字）まで縮め、それでも入らない図は、自分の箱の中で横に動く。あと 1 割で入るものは、端を切らずに、もう少しだけ縮める。流れ図は、狭い所では Mermaid が縦に並べ直す。グラフは場所の幅で描く。スマホを横にするなどして場所の幅が変われば、描き直す
- **左端は、文の左端にそろう。** Mermaid は種類ごとに違う余白を付ける（0〜50 px）。種類ごとの設定ではなく、描かれたものを測って余白を切る
- **図にできない文は、コードのまま見せる。** 下の 1 行が、何行目の何が違うかを言う（理由はライブラリの言葉なので英語。Safari は JSON の行を言わない）。無い項目を指したグラフは、空の絵ではなく、この 1 行になる。ライブラリが届かないときは、コードだけを見せて何も言わない。書いた人に直せるものが無いため。`<svg>` の無い `svg` は、書き方を見せているコードとみて、そのまま見せる。図を待つ間、1 秒まではコードも出さない（すぐに図と入れ替わり、ちらつく）
- **`sketch` は、箱の中に箱や言葉が並ぶ図のためのもの**（`render/diagrams/sketch.ts`。書き方の一覧は [pages.md](pages.md#sketches)）。Mermaid は箱の中に表や入力欄を置けない。SVG は、どこに何を置くかを書く人が 1 つずつ計算することになり、狭い所で組み直せない。画面の案、構成、比べるもの、数字の並びは、どれも「何の中に何があるか」なので、行と字下げだけで書けるようにした
  - **間違いで止まることが、ほとんど無い。** 中に何かある行は、それだけで題の付いた箱になる。どの決まりにも合わない行は、ただの言葉として出る。図にできないのは、何も書いていないときと、2 万字を超えたときだけ
  - 記号は Markdown に寄せた（見出し、箇条書き、表、`[x]`、`![…]`）。図にならない所（編集画面、`read`、GitHub）でも、そのまま読めるように
  - **並べるのはブラウザ。** 見えない所に HTML として組み（`sketch.css`）、箱の場所と、文字が折り返した行ごとの位置を測って、図形と文字だけの SVG に写す（`trace.browser.ts`）。HTML をそのまま SVG に入れる方法（`foreignObject`）も、Chromium 158 と WebKit 27.2 では同じに見えた（2026-12-30）。採らなかったのは、絵の中でもう一度組むので、そこでずれても気づけないため。図形と文字だけなら、ほかの図と同じものしか使わない
  - **狭い所では組み直す。** 横に並べる余地の無い `row` は縦に積み、矢印は下を向く。`grid` は列を減らす。外側から順に決めるので、中のものは広くなった場所で横に並んだままでいられる。1 行の言葉に 130 px、表のセルに 64 px までは残す
  - 矢印は隣へしか引けない。離れた箱を結ぶ線は、置き場所を探すのが仕事の Mermaid で書く
- **図の中に画像を置ける**（`sketch` の `![…](list.png)` と、`svg` の `<image href="list.png">`）。スクリーンショットに番号や枠を付けて説明する、画面から画面への流れを実物で見せる、写真に線を引く、のため
  - 絵の中の `<image>` は、外のものを読めない。そこで、文が名前で呼ぶ画像を**読む人の窓が取り、描き終わった SVG に `data:` で入れる**（`ui/diagram-pictures.browser.ts`）。Markdown のページでは、その sandbox の中でページのファイルを読む。課題とコメントでは、その人のセッションで `/issues/files/…` を読む。見られない人には 404 で、図にならない
  - **描く側には、画像の大きさだけを渡す。** 見えない枠にも、よそのライブラリにも、画像そのものは届かない。`<image>` は作るだけで住所を読みに行くので、`sketch` は住所の代わりに名前（`data-picture`）を写し、後で入れ替える
  - よその住所の画像は、読みに行かない。`sketch` では、名前だけの `![…]` と同じく、言葉の入った場所になる。あるはずのファイルが無いときは、何行目の何が無いかを言う
  - 昼と夜の 2 枚に 1 つずつ入るので、1 つ 5 MB まで。覚えておく図も、枚数ではなく量で決める（合わせて 3,000 万字）
  - 画像の高さは 560 px まで。スマホの画面を等倍で置くと、1 枚で画面が埋まるため。横に並べるときは 160 px まで縮み、足りなければ縦に積む
  - **印**（`@620,80 言葉`、`@40,200,300,90 言葉`）は、しずくの形で、とがった先がその場所を指す。丸だと、指しているボタンを隠してしまう。端では、向きを変えて画像の中に収まる。色は昼も夜も同じ赤で、白い縁を付ける。画像の色は夜になっても変わらないため。言葉は、同じ番号で画像の下（縦長の画像は、余地があれば横）に並ぶ。場所は画像の画素か割合で書く。画面を撮ったエージェントは、部品の場所を数で知っているため
  - Mermaid とグラフには入れない。Mermaid の画像の部品は、ライブラリが自分で住所を読みに行く
- **足りない種類は、サイトを作り直さずに足せる**（`pages/diagram-kinds.ts`。書き方は [pages.md](pages.md#kinds-of-your-own)）。ラベル `diagram-kind` の付いた Markdown のページが書き方を説明し、隣の `<名前>.js` が図を描く。使う側は ` ```<名前> ` と書くだけ
  - **スクリプトが返すのは絵ではなく、上の 4 つのどれか**（`{ sketch: "…" }` など）。昼と夜の色、読める字の大きさ、画像、間違いの 1 行が、そのまま付いてくる。スクリプトは、その言葉を短く書けるようにするだけで済む
  - **ページにした**のは、版・ゴミ箱・コメント・検索・公開のしかたが、もうあるから。書き方の説明と見本がスクリプトと一緒に動き、見本はそのページ自身が描いて見せる。置き場所をほかに作る案は採らなかった
  - **動く場所は sandbox の中の、図ごとに新しい Web Worker**（`render/diagrams/kind.browser.ts`）。`doc.js` と同じ場所で動かすと、記入を保存する「線」に触れられる。Worker なら渡した文と幅しか見えず、終わらないものを 10 秒で止められる。Chromium 158 と WebKit 27.2 の両方で動いたのは、`blob:` の古い形の Worker が、中でスクリプトを `import()` する形だけだった（モジュールの Worker は、Chromium の sandbox では始まらない。2026-12-30）
  - **足して変えられるのは持ち主だけ**（`pages/owners.ts`。エージェントへの指示と同じ決まり）。見る人全員の窓で動くため。別の人が最後に保存した版は、持ち主が保存し直すまで使わない。同じ名前は先に作ったページのもので、上の 4 つの名前は取れない
  - 名前はサイト全体で 1 つ。プロジェクトごとに分けると、同じ文が場所によって違う図になる。だから、ページが会員だけのプロジェクトにあっても、スクリプトはログインした人なら受け取れる
  - 窓は、知らない名前のコードを見つけたときに、まとめて 1 度だけ聞く（`GET /diagrams?kinds=…`、ページでは `!artifact/diagrams.json`）。ふつうのコード（`ts` など）も聞くことになるが、返るのは空の答えで、読む行も種類の数だけ。1 分たったら聞き直すので、開いたままの窓でも、直した図に替わる
  - 行の番号は `new Error("…", { cause: { line } })` で受け取る。`error.line` にしなかったのは、Safari がどのエラーにもスクリプトの行を付けるため
  - 問いの中では、この図はコードとして数えるので、長いと畳まれる。サーバーは、文を見ただけでは種類の名前を知らない
- **読んでいた所は動かない。** 本文は図を待たずに出る。上の図が後から伸びても、ブラウザが読んでいる行を留める（Chromium 158 と WebKit 27.2 で確かめた）。描いた図は覚えていて、戻った画面には初めからある。ほかの人が課題を変えても、文の変わらない図はそのまま残る（`morph`）
- **図のある問いは、畳まない**（`issues/asked.ts`）。長い問いは初めの数行だけを見せるが、絵が途中で切れては決められない
- 読み上げる名前は、Mermaid は `accTitle` と `accDescr`、グラフは題、SVG は `<title>`。無いものと `sketch` は、図の中の言葉

### 記入欄

2026-12-03 に足した。ブラウザで書くページ（Markdown）を、人に記入してもらう書式にする。記入する人は編集画面を開かず、読んでいるその場で書いて保存する。

- 書き方: 値を書いてほしい所に `{{field}}`（文の途中でも、表のセルでもよい）。記入されると `{{field: 値}}` になる。値は 1 行で、`\`・`}`・`|`・`` ` `` は `\` で逃がす（`|` は表のセルに置けるように。`` ` `` は、1 行に 2 つあるとコードスパンになって記入欄が消えるので）。**記入欄の名前（読み上げと、同じ項目の問いに出る）は、周りの言葉だけから作る**（2026-12-27。表なら行の最初のセル、ほかは同じ段落・項目の言葉。前は、その欄や隣の欄に書いてある値も入り、段落に欄しか無いと値そのものが名前になって「Mika も同じ時に、「晴れ」に…」と聞いた）。周りに言葉が無い欄は、読み上げでは「記入」、問いでは「同じ項目」。問いの 2 つの答えは、問い（「どちらを残しますか。」）と同じ言葉で答える：「自分のを残す」「Mika のを残す」（前は「Mika のにする」）。相手の名前をサイトが言えないときは、問いと同じ「ほかの人」（前は「相手」）。選んだ後は「Mika が書き込んだものを残しました。」チェックの枠は GFM のタスクリスト（`- [ ]` / `- [x]`）。**言葉がまだ無いタスク（行が `- [ ]` で終わる）も枠にする**（2026-12-27。GFM では枠にならず、`[ ]` の文字のままだった。編集画面は、これから書くタスクを `- [ ]` と書き戻し、議事録のひな形もそれで終わるので、読む画面で文字が見えていた。課題の説明とコメントも同じ：`render/doc/fields.ts` の `TASK` と `withMarks`、`shared/src/issues/boxes.ts`、`render/markdown/blocks.ts`）。コードブロックとコードスパンの中のものは記入欄にしない
- 記入できるのは、そのページを直せる人（持ち主、プロジェクトの editor、ページの制限で通る人）が、最新の版を開いているときだけ。外枠がページに `artifact:fill-on` を送ると、`doc.js` が記入欄を入力欄に、チェックの枠を押せるものに変える。ほかの人、古い版、公開リンク、埋め込んだページでは、値を文字で見せるだけ。記入のやりとり（`artifact:fill-…`）は、上の「線」だけを通る
- 入力欄は書いた文字に合わせて広がる（`textarea`、2026-12-04 から）。表の中ではセルの幅いっぱいで、収まらない分は行を足す。表の外では文字の幅まで広がり、行の幅を超えたら折り返す。値は 1 行なので、Enter は次の欄へ移り、貼り付けた改行は空白にする。ページの幅が変わったとき（スマホを回した、横のメニューを開いた）と、文字の書体が読み込まれたときに測り直す
- 記入は自動で保存する（2026-12-04 から。それまでは帯の「Save」で保存していた）。書き換えるたびに、ページの中の `doc.js` が、元の Markdown の変えた所だけを書き直した全文を、どの版に対する文かを付けて外枠に送る（`artifact:fill-change`）。外枠は、書く手が 1.5 秒止まったら、編集画面と同じ `POST /a/:id/edit`（`merge: true`、`autosave: true`）に送る。新しい版になる
- **間に保存された版とは、欄ごとに合わせる**（2026-12-27、`filledInto` と `mergeFilled`）。それまでは行ごとにマージしていて、表の隣の行に 2 人が書くと「同じ行を変えています」で止まり、後の人の記入は何も保存されなかった。欄は 1 つずつ別のものなので、今の版の文に、この保存で変えた欄の値だけを入れる。隣の行でも、同じ行の別の欄でも、ぶつからない。2 人が同じ値を書いたときも、チェックの枠も、ぶつからない
  - 同じ欄に 2 人が違う値を書いたときだけ、409 で断る。答えに、今の版の文（`markdown`）と、ぶつかった欄の番号（`fields`）、だれが保存したか（`by`）を入れる。外枠はその文をページに渡し、ページはほかの人の記入を見せ、ぶつかった欄には自分が書いた値を残して朱色の枠を付ける。下の 1 行が「まだ保存していません。Mika も同じ時に、「パン」に「…」と書き込みました。どちらを残しますか。」と聞き、「自分のを残す」「Mika のにする」で決める（`artifact:fill-choose`）
  - 決めるまで、その欄の値は送る文に入れない（`artifact:fill-change` の `held`）。相手の値を黙って上書きしないため。ほかの欄は今までどおり保存する。相手と同じ値を自分で書けば、それで決まる
  - **自分が保存した値は、相手のものにしない**（2026-12-27）。遅い回線では、「ab」の保存の答えが来る前に「c」を打つ（日本語なら、変換を選んでいる間がちょうどそれ）。返ってきた版の「ab」は自分が書いたものなのに、ページは「元とも今とも違う値」と見て、1 人で書いている人に「どちらを残しますか」と聞いていた。外枠は、保存した版と一緒に、その保存で送った文も返す（`artifact:fill-saved` の `sent`）。ページは、欄の今の値が送った文の値と同じなら聞かず、続き（「abc」）を次の保存にする
    - 保存の途中でページを離れた人（か、枠の中で開き直した人）の続きも同じ。ほかの人の保存と合わせた答えが来たら、外枠が、続きで変えた欄だけをその文に入れて、新しい版に対して送る（`filledInto`）。古い版に対して送ると、サイトは自分の「ab」を相手の値と見て断り、行った先で「保存できませんでした」になっていた
  - 決めずに離れたら、行った先で、保存していない欄があることを言い、書いた値を写せるボタンを付ける
  - 聞いている間に、枠の中でリンクをたどって戻ってきたとき（欄の無いページが開き直される）も、質問は残る。書いた値は外枠が覚えているので、「自分のを残す」は、外枠が今の版の文にその値を入れて保存する（その後は、いつもの「開き直してください」）
  - 記入の保存が値のほかも変えているとき、今の版で欄の並びが変わっているときは、今までどおり行ごとにマージする
- ページを離れるときや隠れたとき（タブを切り替えた、スマホでほかのアプリに移った）は、待たずに送る。`keepalive` なので、離れても届く。64 KB を超える文は `keepalive` で送れないので、離れる前に確かめる
- **ログインが切れていても、記入したものは失わない**（2026-12-27）。保存の答えがログインの画面だったら、外枠は止まらずに、送るはずだった文と元の版をこの端末に残す（`localStorage` の `fill:<人>:<ページ>`、名前は画面の `data-fill-kept`。編集画面の書きかけと同じ `keepDraft`、30 日まで）。その後に書いた欄も、書くたびに残す。帯は「ログインが切れていて、保存できていません。書き込んだものはこの端末に残してあり、ログインすると保存します。」と「ログイン」「もう一度」
  - 「ログイン」は同じタブでログインへ行く。戻ってページが開くと、外枠が残しておいた文を、その元の版に対する保存として先に送る（`merge: true`）。保存できたら、いつもの `artifact:fill-saved` で欄に出て、残しておいた分は消す
  - 別のタブでログインした人は、「もう一度」か、続きを書くか、タブに戻る（`visibilitychange`）だけで保存される
  - 戻ってきたときに、ほかの人が同じ欄を変えていたら（409）、欄は今の版のものなので聞けない。保存できなかったことを言い、書いた文を写せるボタンを付ける。端末に何も残せないブラウザでは、前と同じ「書いたものを写しておき、開き直してログインしてください」
  - 前は、ここで止まり、手で写すように言っていた。2 つ目の欄に書いたものは送られず、何も言われなかった。ログインして戻ると、欄は空だった
- 保存は 1 回ずつ。保存できたら、外枠は保存した版と、保存した文（マージしたときは応答の `markdown`）をページに返す（`artifact:fill-saved`）。ページはその文を新しい元にして、保存の間に書いた分を新しい元に対して書き直し、送り直す。古い元に対する文は、外枠が版の番号で見分けて捨てる。古い元のまま送ると、間にマージしたほかの人の変更を元に戻してしまうため
- マージで記入欄の数や並びが変わったら、そこで止めて読み直しを頼む（それまでの記入は保存済み）。欄は番号で対応させるので、ほかの人が項目を 1 つ足して 1 つ消すと、数が同じでも別の項目を指してしまう。そこで、欄ごとに、その行から記入した値を除いた文と、すぐ上の見出しも比べる（`haveSameFields`。2026-12-25 に直した。それまでは「卵」に付けたチェックが「牛乳」にも付いた）。欄ごとに合わせられず（上の最後の場合）、行ごとのマージでも同じ行が変わっていたら保存せず、写してから読み直すよう帯で知らせる
- 帯に答えが 2 つあるとき（同じ欄の質問、ログインが切れたとき）、スマホでは 2 つとも言葉の下に並べる（`page.css`）。前は、1 つだけが言葉の横に残り、もう 1 つが下に落ちた
- ページの下の端の 1 行に、保存の様子と、つながらないときの「もう一度」、止めたときの「読み直す」、同じ欄のときの 2 つの答えだけを出す。「ほかの人の変更と合わせて保存しました」は、次に何か言うまで残る（2026-12-27。それまでは、すぐ「保存しました」に変わっていた）。保存できなかった文はブラウザに残り、またページを開くと、入れ直すかを聞く
- 保存のたびに新しい版になる。アクティビティと通知は、同じ人がブラウザで自動保存したものを 30 分の間 1 行にまとめ、その行の版と時刻を新しくする（`src/pages/activity.ts` の `refreshUpdate`）。まだ読んでいない通知は上に戻る。監査ログには毎回残る
- 描画: `fieldsIn`（`src/render/doc/fields.ts`）が、Markdown の中の記入欄とチェックの枠を、文字の位置つきで順に拾う。記入欄は私用領域の文字（U+E000〜）の印に置き換えてから marked に渡し、描いたあとで印を値の入った span に戻す。チェックの枠は、直後に置いた印で何番目かを知る。印には開くたびに作る乱数を入れ、記入する場所は要素そのもので覚える。ページや埋め込んだページの文が書いた印・HTML の入力欄・`data-fill` は、記入欄にならない（2026-12-25 に直した。それまでは属性で探していて、埋め込んだページがほかの枠にチェックを付けられた）。拾うのも書き戻すのも同じ位置を使うので、marked の解釈に関係なく、正しい所に書き戻せる
- 前のエディタで保存した `\{\{field\}\}` のような、逃がされた形も記入欄として読む
- 編集画面の「入れる」の「記入欄」で、カーソルの位置に `{{field}}` を入れられる
- エージェントは `read` で Markdown を読めば、記入された値が分かる

### コメント

2026-11-19 に足した。スペースの 3 段目。

- ページ全体へのコメントと、本文の一部（選んだ文字）へのコメント。どちらもスレッドになり、返信できる。スレッドは解決（Resolve）にでき、戻せる
- ページの「コメント」（`?comments=1`）で、全部のスレッドが右に開く。書く欄がいちばん上（ページ全体へのコメント）、その下に新しいスレッドから並ぶ。解決したものもここにある。スレッドの引用を押すと、ページがその箇所まで動く
- 本文の一部へのコメントは、その箇所で読み書きする（2026-12-27）。
  - **印**: コメントの付いた箇所は黄色くなり、最後の文字の後ろに小さな印が付く（2 件からは数も）。印は `::after` と `data-says` で描くので、選択にもコピーにも入らず、行も高くならない。色は自前で、明るいページでも暗いページでも読める（開いているカードの箇所は文字も印の色 `#2b2200` にする。数の印には細い縁があり、同じ黄色の地の上でも見える）。数の印は行の真ん中にそろえる（大きな見出しでも下がらない）。箇所のすぐ後ろが句読点（`。` `、` `.` `,` や閉じかっこ）なら、それも印に入れ、数の印はその後ろに立つ。右から読む文では、丸い端と数の印は文の終わりの側に付く。箇所は、太字やリンクや行の終わりをまたいでも見つかる（空白をまとめて 1 行にして探し、文字のノードごとに `mark` で包む。script・style・textarea・隠れた要素は見ない）。印を外すと、文字のノードは元どおり 1 つに戻る。ページが自分の script で文を後から描く・描き直すとき（データを取ってから描く表、数字に合わせて描き直すボード）も、印は付いていく（2026-12-27。前は、読み込みが終わったときに 1 回探すだけで、後から来た文には印もカードも無かった）。枠の script が `MutationObserver` でページの変化を見て、次のコマの前に確かめる: 付けた印が消えたか中の文字が変わったとき、または印の無かった箇所の文字がいま見つかるときだけ、付け直す。それ以外の変化（ページの中の時計など）では何も触らないので、選んでいる途中の文字は外れない。自分の付け外しは数えない。変わり続けるページでは、付け直しにかかった時間の 10 倍は間を空ける。アドレスがスレッドを名指ししていて、箇所がまだ見つからないとき、自分の script を持つ HTML のページに限って 2.5 秒は待つ（文がこれから来るかもしれない）。来なければ、今までどおり右の一覧へ行く。サイトが描くページ（Markdown）と script の無いページは待たない。同じ文字に 2 つのスレッドがあれば印は 1 つで、数は合計になる。キーボードでも届く（`tabindex=0`、`role=button`、読み上げの言葉は外枠が読む人の言語で送る。Enter か Space）。リンクの中の印を押すと、リンクも今までどおり働く
  - **カード**: 印を押すと、その箇所の最後の行のすぐ下に、スレッドがカードで浮く（左は行の左、すき間 8px。下に場所が無ければ上。ページの端から 12px。幅 360px、高さは 480px かページの 7 割まで。それより長いスレッドは中で動き、返信の欄は残る。暗い画面では、続きのある端に線が出る）。「情報」や「版」が横に開いていても同じ所に出る。出るのは、箇所が止まってから（2 コマ続けて同じ場所。ページが箇所まで滑っている間は出さない）。ページを動かすとカードも付いていく（`requestAnimationFrame` ごとに、変わったときだけ `nav.js` が場所を知らせる。タイマーは使わない）。箇所が見えなくなれば、カードもページの外に切れる（`.desk` は `overflow: clip`。見えないカードの中で字を打っても画面は動かず、ページが箇所まで戻る）。ページが自分の箱の中で動く作りなら、その箱を動かす。カードは枠の外（`.desk` の中）にあり、紙の下になる。中身は、件数、「済みにする」、閉じるボタン、スレッド、開いたままの返信の欄（右の一覧と同じ下書き）。同じ文字に 2 つのスレッドがあれば、1 枚のカードに両方出る。開くカードは 1 枚だけ。スレッドを始めたのが自分なら、欄は「続きを書く」。`@` の候補は、欄の上にカードの一部として並ぶ（3 人ぶんの高さ。スレッドと箇所は隠れない。低い窓でカードに場所が無ければ、先にスレッドが、次に候補が縮み、欄はカードの中に残る）。カードより長いスレッドは、開いたとき、終わり（いちばん新しいコメント）が欄のすぐ上に見える。スレッドをもう一度開くのは、たいてい新しい返事を読むため。最初のコメントは上へ送れば読め、続きのある端には影（暗い画面では線）が出る。印を押したときも、アドレスで開いたときも同じで、通知の指す返信（`answer`）があればそちらを見せる。開いた後は、ほかの人の返事が届いても、読んでいる所は動かない（自分が送ったときだけ終わりへ動く）。終わりを見ている間にスレッドの高さが変わったとき（スマホのキーボード、`@` の候補、シートを引く）は、終わりを見せたままにする。新しい版を見せたら、カードはその版の箇所へ移る（文字が無くなっていれば右の一覧へ）。文字を選んだだけの操作（なぞる、ダブルクリックの 2 回目）は、押したことにしない。開いているカードの箇所の中を選んでも「ここにコメント」は出ない。閉じるのは、閉じるボタン、Escape（ページの中からも）、ページのほかの所を押す、解決、削除。指で叩いても同じ（Safari は、押すための作りでない文や余白を指で叩いても `click` を作らない。枠は、指を置いた所で離したとき（`pointerup`。動いたのが 10px 未満で、選択が変わっていない）にも `artifact:elsewhere` を言う。ページを送った指はブラウザが取り上げる（`pointercancel`）ので、数えない）。閉じるとフォーカスは印に戻る。返事を送ったときにスレッドがもう無ければ、理由を下に出し、書いた文は右の一覧のいちばん上の欄（ページ全体へのコメント）へ移る
  - **アドレス**: `/a/<id>?thread=<コメントの id>`（`?comments=1` と一緒にも書ける）。サーバーがカードの中身をページの横に描き、スクリプトが箇所へ運ぶ。押したときは、件数と閉じるボタンだけのカードをすぐ出してから中身を待つ（高さは短いスレッドと同じにして、届いたときに動かない。サーバーに頼むのは 1 コマに 1 回、最後に押したものだけ。その 1 コマの間に前のカードの返事が届いても、出るのは最後に押したカード）。届かなければカードは消え、理由が下に出る。スマホでは履歴に 1 つ積み（戻るで閉じる）、それより広い画面では置き換える。箇所の無いスレッド（ページ全体、解決済み、文字がもうページに無い）は、右の一覧のそのコメントへ行く（`?comments=1#c-<id>`）。通知、最近の動き、コメントの時刻のリンクは、箇所のあるスレッドならカードへ行く。スマホでは、コメントの一覧はページを覆うシートなので、その中の時刻のリンクは、一覧の無いアドレス（`data-alone`、`?thread=<id>` だけ）へ行く: シートが下がり、カードが箇所に立つ。前は `?comments=1&thread=<id>` へ行き、カードがシートの下に出て、何も起きないように見えた。一覧の 1 歩を置き換えるので、戻るは 1 回でページへ出る。カードを開くと、そのスレッドの通知は読んだことになる
  - **新しいコメント**: 本文の文字を選ぶと、選んだ所のそばに「ここにコメント」のボタンが出る（最初の行の上。場所が無ければ最後の行の下。指で選ぶ画面では下が先）。押すと同じカードが欄だけで開き、選んだ箇所はすぐ印になる。送ると、そのスレッドのカード（`?thread=<新しい id>`）になる。書きかけは残る。箇所は文字で覚えるので、同じ文字がページのもっと前にもあるときは、選んだ所が最初になるまで箇所を前か後ろへ広げる（語の途中では切らない。500 字まで。枠が `artifact:passage {text}` で知らせ、それが引用になる）。書いている間は、開いていたカードの代わりに立ち（アドレスの `thread` は消える）、送るか閉じるまで、ほかのカードに替わらない
  - **スマホ**（700px まで）: カードは下からのシートになる（つまみ、高さは 6 割まで、下のバーの上）。長いスレッドは、つまみか上の行（件数と「済みにする」の行）を上へ引くと 88% まで伸び、指に付いて伸びる（40px より引けば伸びたまま、足りなければ戻る）。そこから下へ引くと元の高さへ戻り（40px から）、高さの半分より引けば一度で閉じる。元の高さからは、つまみでも上の行でも、80px 引けば閉じる。スレッドが全部見えているカードは伸びない。返事を送っても、伸ばした高さは変わらない。引いている間は、ページを動かさない（離したときの高さで、箇所を見える所へ送る）。課題のシートと同じ仕組み（`ui/frame/pulled.browser.ts` を、つまみの `sheets.browser.ts` と上の行の `sheet-head.browser.ts` が使う。カードは `.lifts` の付いたシート）。上の行を引けるのは、シートになっている所だけ: タブレットで浮いているカードと、一覧の横に並ぶ課題は、指で下へなぞっても動かない（2026-12-27 まで、タブレットで課題の題を下へなぞると、横の課題が閉じていた）。ページは、箇所がシートの上に見える所まで動く。下に引くか、戻るで閉じる（サーバーの返事の前でも、すぐ閉じる。書きかけのカードは、読み込み直した後も 1 歩で戻る）。別の印を押したときは、シートは下から出直さず、その場で替わる。キーボードが出ている間は、欄がキーボードの上に残り、下のバーと前後のページの行は隠れ（`visualViewport`）、箇所は残った所の真ん中へ動き直す（その間、シートは 7 割まで。`@` の候補が出ても欄はキーボードの上に残る。返事を送って画面が描き直されても同じ: `keyboard.browser.ts` は `turned` のたびに測り直す。iPhone では、ボタンを叩いてもキーボードは下がらない）。指で押す所は 44px ある。タブレットは浮くカード
  - **返信を指すアドレス**（2026-12-27）: 返信についての通知と「最近の動き」の行、返信の時刻のリンクは、その返信へ行く。箇所のあるスレッドなら `/a/<id>?thread=<スレッド>&answer=<返信>`、無ければ `?comments=1#c-<返信>`（スレッドの最初ではなく返信そのもの）。カードの中では、サーバーがその返信に `meant` を付け、スクリプトがスレッドの中だけを動かして返信を見える所に出す（カードもページも動かさない）。印は、カードが箇所に立ったとき（`.placed`）から 2.6 秒で消える。動きを減らす設定では薄れずに、同じ時間だけ出て消える（`base.css` がアニメーションを一瞬で終わらせるので、ここだけ長さを指定し直している）。カードを閉じるか別のカードへ移ると、アドレスから `answer` も消える
  - **書きかけの箇所**: 箇所へのコメントを書きかけたままページを読み込み直すか、ほかのページへ行って戻ると、カードは同じ箇所にもう一度立つ。箇所の文字と「切った」印は、下書きと同じ名前の横に置く（`<下書きの名前>:passage`、`:cut`。`ui/drafts.browser.ts` の `keepWith`）。外枠が `artifact:card {words}` で文字を渡し、枠がその文字の箇所を印にする。何も書いていなければ戻さない。閉じれば忘れる
  - **長い選択**: 500 字より長く選ぶと、印は 500 字までで、カードの欄の上に「選んだ範囲のうち、印が付くのは最初の500文字だけです」と出る（枠が `artifact:passage {text, cut}` で知らせる）。右の一覧の引用は 3 行までで、続きは「…」になる（全部はページの印で読める）
  - **読んでいる間に済みになったスレッド**: 右の一覧で開いていたスレッドを、ほかの人やエージェントが済みにしても、次にそのページへ来るまでは元の場所に残り、上に「この間に済みになりました」と出る（`pages/script/settled.browser.ts`。サーバーは済んだものを終わりの折りたたみに描くので、スクリプトが外へ出す。覚えているのは id だけ）。自分が書きかけの返信を持っている済みのスレッドも、同じように外に出す。自分で済みにしたものは、今までどおり折りたたみへ行く。済んだものが全部外に出ているときは、折りたたみを出さない。カードで読んでいたスレッドが済みになると、カードは消え、「このやりとりは、この間に済みになりました」と下に出て、右の一覧のそのスレッドが開く。人の返信で済みのスレッドを開き直すことはしていない（決めるのは持ち主）。だれが済みにしたかは `comments` に無いので、言えない
  - **枠は信用しない**: 枠から来る知らせは項目ごとに確かめる（場所は有限の数だけを受け、範囲に収める。スレッドの id は、外枠が送った引用の中にあるものだけ）。枠の中へ送るのは、引用の文字と件数と読み上げの言葉だけで、コメントの本文は送らない。ページの script は、知らされていないスレッドのカードを開けない。`artifact:comment` と `artifact:elsewhere` を聞くのは、読む人が何かを押した直後だけ（`navigator.userActivation`。押していないのにカードが開いて通知が既読になることはない）。数でない場所は無視する（項目が全部無いときだけ「箇所が無い」）。画面の欄で書いている間は、カードが開いてもキーを取らない
  - 知らせ: 外枠 → 枠は `artifact:highlight {quotes: [{id, text, count, label}]}`、`artifact:focus {id}`、`artifact:card {id?, room?, below?, keys?}`。枠 → 外枠は `artifact:selection {text, first?, last?}`、`artifact:comment {id}`、`artifact:place {id, x?, y?, width?, height?, top?}`、`artifact:passage {text}`、`artifact:elsewhere`。頼むのは、枠の中がそのページのときだけ（`artifact:ready` に付くトークンで見分ける）。Markdown のページは本文を描き終えてからもう一度 `artifact:ready` を送るので、それまでは「箇所が無い」と言わない
- コメントを送る・返信する・済みにする・開き直す・消すとき、枠の中のページは開き直さない。読んでいた場所も、ページの中の状態も残る（0.10.1 では、フォームの答えでページごと開き直し、枠の中のページが一番上に戻っていた。`browser/comments.test.ts` が、HTML と Markdown、机とスマホで測る）
- 書けるのは、そのページを見られる人（パスキーのセッション）。解決にできるのは、持ち主、プロジェクトの editor、スレッドを始めた人。消せるのは持ち主と書いた人（スレッドの最初を消すと、スレッドごと消える）
- ページの上の行に、開いているスレッドの数を出す
- **書きかけは、この端末に 1 つ**（2026-12-27）。同じ欄（同じ `data-draft`）を 2 つのタブで開いているとき、片方で書いた続きも、送って空になったことも、もう片方の欄にすぐ出る。前は、片方で送った後も、もう片方の欄に送る前の文が残り、そこで Ctrl+Enter を押すと同じ返事が 2 つになった。いま書いている欄（フォーカスがあり、その窓が前に出ている）は書き換えない。`localStorage` の `storage` の知らせで合わせる（`ui/drafts.browser.ts` の `followDrafts`）。課題のコメント、説明、プロジェクトへの頼みごとなど、下書きを持つ欄はどれも同じ
- 書く欄の決まり（ページの横、カード、課題で同じ。`ui/comment.browser.ts`、2026-12-27）:
  - 「返信」を押すと、すぐ欄にキャレットが入り、長いスレッドの下でも欄が見える所に来る。空の欄で Escape を押すと閉じ、フォーカスは「返信」に戻る
  - 送っている間に打った文字は、次のコメントになる。届いたら、送った分だけを欄から除き、続きを残す（`ui/frame/writing.browser.ts` の `arrived`。送った文の途中を書き換えていたら、何も消さない）。下書きを覚える欄はどれも同じ（プロジェクトへの希望の欄も）。送っている間の 2 回目の送信は、今までどおり何も送らない
    - **文を直す欄は別**（2026-12-27）。課題の説明と題、自分のコメントの編集は、文が入った状態で開く欄で、送った後に書き足したものは「次の 1 つ」ではなく、同じ文の続き。ここでも送った分を除いていたので、遅い回線で保存を押して書き続けると、下書きが「説明の最後の 1 文だけ」になり、次に「編集」を開くとそれだけが欄に出て、保存すると説明がその 1 文に入れ替わった。文が入って開いた欄（`defaultValue` がある）では、欄の文を全部、下書きに残す。説明の下書きの元（`base`）は、いま届いた文にする: サイトにあるのはその文なので、次の保存が自分の保存とぶつからない
  - キーボードで「済みにする」「もう一度開く」「削除」をすると、フォーカスは、消えたスレッドの場所に来たコメントの同じボタンへ行く（次、無ければ前、返信なら元のコメント）。カードの中、課題のコメントでも同じ
  - `@` の候補はキャレットに付いていく（`selectionchange`）。言葉から離れると消え、Escape で閉じた候補は、次に文字を打つまで出ない。自分の名前は出さない。同じ名前の人を見分ける手がかり（メールなど）は、ほかの人に新しいことを見せるので足していない
  - 空白だけのコメントは「何か書いてから送ってください。」（`nothing_written`）、長すぎるものは今までどおり `bad_comment`。サイトが 500 番台で失敗したとき、`x-refused` の無い答えの文字（途中の機械のもの）は出さず、決まった言葉を出す
  - 課題の自分のコメントを直すときは、キャレットが最後の文字の後ろに入る。何も変えていなければ Escape でやめられ、フォーカスはそのコメントのメニューに戻る
- エージェントは `comments` で読み、`comment` で返信して、頼まれたことをしたら `resolve` で解決にする。名前は端末の名前で、「(agent)」と付く
- D1: `comments`（id、artifact_id、version、reply_to、author_user か author_device、author_name、body、quote、resolved_at、created_at）。ページを本当に消すときに一緒に消す
- 本文は、課題のコメントと同じ自前の Markdown（生の HTML は通さない）で描く。引用は文字のまま、エスケープして出す

### 公開リンク（`/s/:id/:key`）

ログインしていない人にも見せたいとき（応募書類に載せる URL など）のための、リンクを知っている人なら誰でも開ける URL。2026-11-02 に追加。

- 持ち主がページの「詳細」の「公開リンク」から作る。既定で30日有効。同じ URL のまま30日延ばす、新しいリンクにする（古い URL は即座に無効）、止める、の3つができる。公開しているページには、上の行に「公開中」と出る
- 鍵は `HMAC(CONTENT_TOKEN_SECRET, "share-link" ‖ id ‖ share_nonce)`（256 bit）。D1 には nonce だけを置くので、D1 の中身だけでは使える URL を作れない。nonce を消せば止まり、新しくすれば作り直しになる
- 見せるのは常に最新版だけ。一覧・版の履歴・持ち主の操作は出さない。中身は `/a/:id` と同じ `/c/:token/` の sandbox で表示する
- 公開リンクから出した `/c/:token/` には nonce を入れ、配信のたびに今の nonce と期限を確かめる。止めたり期限が切れたりすると、表示中のページもその場で読めなくなる（通常のトークンのように10分待たない）
- 期限切れのリンクを延長すると新しい URL になる。一度死んだ URL は生き返らない
- ゴミ箱に入れると止まり、戻しても止まったまま
- 切り替えられるのは root のパスキーのセッションだけ。`codesk open` の閲覧専用セッション、viewer、エージェント（端末の署名）からは操作できない。エージェントが勝手に公開することを防ぐため
- 公開リンクの応答には `X-Robots-Tag: noindex` を付ける。作成・延長・作り直し・停止は `audit_events` に記録する（鍵は記録しない）
- セットで公開したページの公開リンクは、一緒に公開した画像やデータも開ける。作るときにそう言う
- 公開ページの中の、サイトのほかのページ（`/a/<id>`）へのリンクは、新しいタブで開く。読んでいる人にはアカウントが無いことが多いので、ただのログイン画面ではなく、「このリンクの先は、公開されていません」と、どうすればよいか（ページを送ってくれた人に頼む）を出す。アカウントのある人のために、その下にパスキーのボタンがある。文は、リンクの先にページが有っても無くても同じで、有るかどうかは分からない。ログインしている人は、そのままページへ進む（閲覧専用のセッションも）
  - ページの中のスクリプト（`render/nav/links.browser.ts`）が、押したときにリンクを `/auth/from-public?next=…` に書き換える（`ui/sign-in-address.ts`）。sandbox から出るので cookie が付かず、ここは「開いています…」だけを返して `/auth/login?next=…&from=public` へ進む。そこで初めて、ログインしているかどうかが分かる。一緒に公開したファイルへのリンクは、今までどおりそのまま開く
  - `/a/<id>` だけでなく、サイトのほかの画面（課題、プロジェクトなど）へのリンクも同じ道を通る（2026-12-27。前は枠が真っ白になった）。だれにでも見せる住所（ほかの公開リンク `/s/…`、秘密のリンク、招待、ログインの画面。`isOpenToAll`）へのリンクは、書き換えずに新しいタブで開く
  - 持ち主には、公開リンクを作る前にも後にも、「詳細」の公開リンクの行で「ここからリンクしている 2 ページは、公開リンクだけの人には開けません。」と数を言う（2026-12-27）。数えるのは `links`（今の版のリンク）のうち、ゴミ箱に無く、同じセットで公開したものでもないページ。同じセットのページは、公開リンクでもファイルとして開けるので数えない。どのページかは、その下の「ここからのリンク」に並んでいる

### ページを読む（`/a/:id`）

- ページは中央いっぱいの iframe。プロジェクトの画面の中で開くので、左の一覧はそのまま残る。木の無いプロジェクトでは、そのページのまわりの枝を左の上に出す
- 上の行は、プロジェクトの名前、上のページ、題。右に「編集」「コメント」。公開しているか、見る人を絞っているときは、その印
- 横に開く面は 3 つ: コメント（`?comments=1`）、詳細（`?about=1`。だれがいつ変えたか、何から作ったか、外部通信、ラベル、見る人、公開リンク、つながり、移す・新しいタブで開く・紙の並べ方・ゴミ箱）、版（`?versions=1`。版ごとに、だれが保存したかと、変更点）。どれもアドレスにあるので、リンクできる。前の `?labels=1`、`?move=1`、`?access=1`、`?share=1` は、詳細のその行を開く
- 詳細の中の、その場で開く行（見る人、公開リンク、移す、紙の並べ方）は、開くと全部が見える所まで面が動く（2026-12-27。前は「移す」が面の下の端からはみ出し、最後のボタンが切れた）。面より長ければ、行の始まりを上に合わせる。アドレスで開いた行（`?share=1`）と、メニューは前からそうしている（`ui/frame.browser.ts` の `toggle`）。行の中でさらに開く小さな行（「新しいプロジェクトへ」、`details.fold`）は、どこにあっても小さな行の決まり 1 つで動く（「小さな行（`details.fold`）を開くと」の項、`ui/frame/folds.browser.ts`）: 全体が入るだけ静かに送り、入りきらない長いものは動かさない。`toggle` はそれを動かさない（前は両方が動かし、静かな動きが始まってすぐ、その先へ飛んでいた。2 つの項も、長いものについて違うことを言っていた）
- 過去の版は同じ画面で、下の端に、どの版かと、最新へ戻るボタンが出る。前の版に戻すと、それが新しい版になる
- 別の版へ移っても、前の版へ戻しても、読んでいた所のまま（同じページの次の画面に、どこまで読んでいたかを渡す。`pages/script/page.browser.ts`）。ブラウザの「戻る」「進む」は、その 1 歩で読んでいた所へ行く
- 版をいくつ見ても、履歴では最新からの 1 歩。「最新を表示」は、その 1 歩を戻る。スマホでは版の一覧が下からの紙で、ページを隠すので、版を選ぶと紙は下がり、その版がすぐ見える（行の `data-alone` が、紙の無いアドレス）
- ゴミ箱にあるページのアドレスは、戻せる人（パスキーで入ったオーナー。設定の「ゴミ箱」と同じ）には、プロジェクトの画面の中で「ゴミ箱にあります」と、消した時刻、残りの日数、「元に戻す」を出す（2026-12-27。`pages/screens/page-trashed.ts`）。消した後に「戻る」を押すとここに来る。戻すと、そのアドレスでページが開く。応答は 404 のまま。ほかの人には、無いページと同じ答え。プロジェクトがもう無ければ、サイトの枠の中に出す。上の行には、そのプロジェクトの名前をリンクなしで出す（前は「プロジェクトなし」。ページは戻すとその名前のプロジェクトに戻るので、合っていなかった）。「プロジェクトなし」は、どのプロジェクトにも入っていなかったページのときだけ。編集画面のアドレス（`/a/<id>/edit`）も同じ答え：始めたばかりのページを「キャンセル」した後に「進む」を押すと、そこに来る（前は、覚えていた編集画面が一瞬出て、「ありません」に替わった）
- 「新しいタブで開く」は `/a/:id/open` が新しいトークンを作って `/c/:token/` を開く。CSP の sandbox で隔離されたまま。今の `#` も付く

## 開発とテスト

- モノレポは pnpm workspaces
- ローカルは `wrangler dev`（D1・R2 はローカル）。パスキーは `localhost` でも動く（ブラウザは localhost を安全なオリジンとして扱う）
  - テストとオフライン開発のために、`DEV_LOGIN` を `"true"` にするとログインを省略できる。`APP_HOST` が `localhost` 以外なら起動時にエラーにして、本番で有効にならないようにする
- テストは Node の test runner で動かす（`scripts/test.mjs`）。Worker の D1 と R2 は代役で、上限とエラーは本物に合わせてある（`packages/worker/test/support`）。代役が本物と同じことは workerd で確かめる（`pnpm test:runtime`）
- サイトを移したあとの画面は、2 つの名前を持つサイトで確かめる（`packages/worker/browser/two-hosts.ts`。https とその場で作る証明書、Chromium だけ）
- 外から見て何も変わらないはずの変更は、`pnpm compare` で確かめる（`scripts/compare.mjs`）。前の版と今の版で同じ操作をして、サイト・CLI・MCP の答えと、最後に残ったデータの違いを全部出す
- 外枠と sandbox の隔離（ページの JS から cookie・親の DOM・`/api` に触れないこと）は Playwright で確かめる
- CLI と MCP は、サイトの代わりに答えるローカルのサーバーに向けて動かし、送ったものと画面に出したものを確かめる（`packages/cli/test/cli-fixture.ts`）

## デプロイ

他の人が自分の Cloudflare に立てるときは:

```bash
git clone https://github.com/Keyhole-Koro/codesk.git
cd codesk && pnpm install
cd packages/worker && npx wrangler login && pnpm run deploy
```

`scripts/deploy.mjs` が対話式で次をまとめて行う: ホスト名の入力、D1 と R2 の作成（あれば再利用）、`wrangler.local.toml` の生成（`DEV_LOGIN` は消し、Custom Domain を足す）、マイグレーション、`wrangler deploy`、まだない secret の生成（`SESSION_SECRET` と `CONTENT_TOKEN_SECRET`）、持ち主がいなければ持ち主の招待リンクの表示。何度実行してもよい。

前と違うホスト名を入れると、引っ越しになる（`scripts/move.mjs`）。前のホストを残すかを聞き（既定は「はい」）、やめるなら、終わるものと、ほかにパスキーのない人の数を言って、もう一度聞く。

- **2 回に分けてデプロイする。** 1 回目は `APP_HOST` を前のまま、新しいホストを `NEXT_HOST` に入れる。だれにも何も変わって見えず、新しい名前の DNS と証明書ができる。`https://<新しいホスト>/health` が前のホストへの 302 を返したら、2 回目で役を入れ替える。1 回で入れ替えると、wrangler は新しい版を先に出し、Custom Domain を後で作るので、その間（失敗すればそのまま）古いアドレスが全部、答えないホストへ進む
- 5 分待っても答えなければ、何も移さずに止まる。同じ答えでもう一度実行すれば、続きから進む。取りやめるなら `--give-up <新しいホスト>`。戻るときは、もう答えるので 1 回で済む
- 新しい名前は、デプロイする前には調べない。「そんな名前はない」という答えが、しばらく途中に残ることがあるため
- 続けて実行しても前のホストは残る。あとでやめるのは `--give-up <ホスト名>`
- GitHub Actions は、サイトのアドレスを変えない。`check-move.mjs` が `/health` と `x-codesk-hosts` を見て、サイトが `APP_HOST` にないとき、`FORMER_HOSTS` が実際と違うとき（引っ越しの途中も）、`APP_HOST` が答えないのに DB に人がいるときは、直し方を言って止まる

当初は npm の CLI に `artifact deploy` として入れる予定だったが、wrangler と Worker のソースを CLI に同梱すると重くなるのでやめた。デプロイする人はリポジトリを clone する。

Cloudflare 側の設定（D1・R2 の binding、Custom Domain、Cron、Rate Limiting）はすべて `wrangler.toml` に書いてあり、これが IaC の代わりになる。Cloudflare 以外に作るものはない。

## 乱用対策

- 認証なしで呼べるのは `POST /api/v1/devices/pair` と `/auth/*` だけ
- `pair` は Cloudflare の Rate Limiting（Workers の binding）で IP ごとに1分5回までにし、承認待ちは同じ IP ごとに同時3件まで。超えたら 429。全体上限は設けず、別IPから待ち行列を埋めても正規の申請を妨害できないようにする
- 承認待ちは10分で期限切れ。承認画面ではコードと端末名と要求元の IP を表示し、身に覚えがなければ拒否できる

## リポジトリ構成

何がどのフォルダーにあるかは [CONTRIBUTING.md](../CONTRIBUTING.md#where-things-are)、コードの分け方と決まりは [code.md](code.md)（どちらも英語）にある。

使う技術: TypeScript、pnpm、Hono、zod、`@modelcontextprotocol/sdk`、wrangler、Web Crypto（Ed25519 の検証は Workers で使える）、esbuild、Playwright。

npm に公開するのは `packages/cli` だけ（`@keyhole-koro/codesk`）。skills はこのパッケージに同梱し、`codesk setup` が配る。

## 決定事項

- 名前（1.0 から。2026-12-30 に決めた）: CoDesk。co（一緒に）と desk（机）で、人とエージェントが一緒に使う机のこと。機能ではなく関係を言うので、役割が増えても外れない。npm パッケージ `@keyhole-koro/codesk`、コマンド `codesk`、MCP サーバー `codesk`、skill `codesk-design`・`codesk-publish`
  - 12-27 から 12-30 までの main では Rolltop だった。サイトだけがその名前で動き、npm には出していないので、コマンドはその名前を読まない
  - GitHub のリポジトリも 2026-12-30 に `SelfHostArtifacts` から `codesk` に改名した。前の URL は GitHub が転送する
  - 0.10 までは SelfHostArtifacts、`@keyhole-koro/artifacts`、`artifact` だった。使っている人が一度に全部を変えなくてよいように、前の名前も読む: コマンド `artifact`、環境変数 `ARTIFACT_*`、`artifact-set.json`。`~/.config/artifact` がある端末は、そこを使い続ける
  - 外と約束した名前と、データの名前は変えない: API のパス（`/api/v1/artifacts`）、ページの中の `!artifact/`、署名のヘッダー、Cookie、暗号に混ぜる文字列（`artifact-secret v1` など。変えると、前に暗号化したものが開かない）、D1 の表、Cloudflare の Worker・D1・R2・Vectorize の名前（変えると、次のデプロイで空のサイトがもう 1 つできる）
- ライセンス: MIT（Keyhole-Koro）
- ホスト: 1つ（example.com では `codesk.example.com`）。パスで振り分ける。ページ本体は opaque origin で隔離する
- 認証: 人はパスキー（招待リンクで登録）、エージェントは端末ごとの Ed25519 鍵
- 配布: npm。`codesk setup` が各エージェントの公式コマンドで MCP を登録し、skills を配る
- 言語: UI は日本語と英語（2026-12-25 に変えた）、README・skills・コードは英語
- 外部通信: 既定で禁止、`allow_connect` でページごとに許可
- 入口は HTML か Markdown（`.md`）。Markdown のページは、人がブラウザで書くページ（2026-11-19 に、HTML だけという決定を変えた。エージェントは今までどおり HTML のページを作る）
- 削除は論理削除で30日後に本当に消す。版は既定で全部残す
