# A² — AUTO AFFILIATE

商品ランキングから SNS 投稿文を生成し、X / Threads へ投稿する Next.js アプリ。

## 起動

**`START.command`**（このフォルダの1つ上）をダブルクリック。

```
【Mac】     http://localhost:3000
【iPhone】  http://192.168.11.23:3000
```

iPhone は Mac と同じ Wi-Fi に繋いで Safari で開き、**共有ボタン →「ホーム画面に追加」**でアプリとして使えます（PWA・全画面表示）。

> IPアドレスは環境で変わります。`START.command` の起動時に正しい値が表示されます。

## 連携（CONNECT タブ）

| サービス | 用途 | 費用 |
|---|---|---|
| 楽天 | アフィリエイトリンク生成 | 無料 |
| **Gemini** | 投稿文生成・品質採点 | **無料枠**（1日1,500回） |
| ChatGPT | Gemini 未設定時の代替 | 従量課金 |
| **Buffer** | X / Threads へ投稿 | **無料**（3チャンネルまで） |
| X / Threads | 直接投稿（任意） | X は Basic プラン必須 |

Gemini と Buffer があれば**費用ゼロで運用できます**。X の有料プラン（月$200）と Meta のアプリ審査は不要です。

キーは AES-256-GCM で `.data/vault.json` に暗号化保存され、再入力は不要です。

## 使い方

1. **`＋ URLを貼る`** に楽天の商品ページURL（`item.rakuten.co.jp/...`）を1行1つ、最大5件
2. **`▶ 5件を取り込んで生成`** → STEP 01〜06 が `›→…→✓` と進行
3. 商品ごとに X / Threads の投稿文とスコアが表示される
4. 必要なら編集、`↻ 再生成` で作り直し
5. **`⚡ まとめて投稿`** → 確認モーダル → Buffer 経由で投稿
6. 履歴に反映

`↗ ランキングを開く` で楽天の食品ランキングが別タブで開きます。商品を選んでURLをコピーしてください。

## 投稿文のトーン規則

`lib/generate.ts` で強制。実測で検証済みです。

- 体験表現の禁止（「実食した」「美味しかった」等）
- 商品データに無い事実の創作を禁止
- 5商品に別々のフック型（驚き／価格／時短／コスパ／季節）
- **絵文字は3個まで**（超過分はコード側で自動削除）
- 箇条書きは `✓` を使用
- 末尾は ハッシュタグ2個 → リンク → 開示文 の順（欠落時は自動補完）
- X版は箇条書き・280字以内 / Threads版は箇条書きなしの地の文

## 二重投稿の防止

`SHA256(日付 | 商品コード | プラットフォーム)` を idempotency キーとして `.data/history.json` に照合。同日・同商品・同プラットフォームへの再投稿を拒否します。

## 楽天 API について

Ranking API による自動取得は**現在使えません**。楽天が新方式（`pk_` アクセスキー）へ移行中で、Ranking API 側は旧来の17桁 `applicationId` を要求しており、両者が噛み合っていません。

45通り以上のリクエスト形式を実測しましたが、いずれも 400 / 401 でした。楽天のテストフォームでは同じキーで成功するため、**キー自体は有効**です。外部サーバーからの正しい渡し方が公開情報から追えない状態です。

そのため商品URL貼り付け方式を実装しました。楽天が解決したら `▶ 今日の5商品を生成` が自動取得に切り替わります（`lib/rakuten.ts` は残してあります）。

## トークン自動更新（X / Threads を直接使う場合）

```bash
crontab -e
# 0 4 * * * curl -fsS http://localhost:3000/api/cron/refresh
```

Buffer 経由なら不要です。

## ファイル構成

```
app/
  page.tsx              ダッシュボード
  connect/page.tsx      連携画面
  globals.css           デザイントークン + iPhone対応
  api/
    import/             商品URL取り込み + 生成
    generate/           楽天ランキングから生成
    publish/            投稿（Buffer優先・直接APIへ自動fallback）
    history/            履歴
    connections/        各サービスのキー保存
    buffer/channels/    接続チャンネル確認
    oauth/x|threads/    OAuth
    cron/refresh/       トークン更新
components/             AppHeader / ImportPanel / PipelineLog / ProductCard / ConfirmModal
lib/
  vault.ts              AES-256-GCM 暗号化ストア
  itemImport.ts         商品ページ解析（EUC-JP対応）+ アフィリエイトリンク生成
  generate.ts           Gemini / OpenAI 切替・トーン規則・品質採点
  buffer.ts             Buffer GraphQL API
  x.ts / threads.ts     直接投稿API
  history.ts            履歴 + idempotency
public/
  manifest.webmanifest  PWA
  icon.svg              アイコン
```
