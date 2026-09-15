# A² を Vercel に公開する手順

Mac の電源を切っても動き、iPhone からいつでも使えるようにします。**費用は0円**です。

所要時間の目安：30分

---

## 手順1. 暗号化キーを用意する（1分）

ターミナルで次を実行し、出てきた文字列をメモしてください。

```bash
openssl rand -base64 32
```

例）`xK8vP2mQ7nR4tY6wA9zB1cD3eF5gH7jK0lM2nO4pQ6s=`

> 既に `.env.local` に `SHUNJOU_SECRET_KEY` がある場合は、**その値をそのまま使ってください**。新しい値にすると保存済みのキー（Gemini / Buffer など）が読めなくなり、再入力が必要になります。

---

## 手順2. GitHub にコードを置く（10分）

### アカウントを作る

https://github.com/signup （無料）

### リポジトリを作る

1. https://github.com/new を開く
2. Repository name: `a2-auto-affiliate`
3. **Private** を選ぶ（重要：Public にすると誰でもコードを見られます）
4. 「Create repository」

### コードを push する

ターミナルで、このプロジェクトのフォルダに移動して実行します。

```bash
cd "/Users/kaito/Documents/Enchanté/Conversations/FFDA247B-31AE-42B6-B036-11CE464A211C/shunjou"

git init
git add .
git commit -m "A2 Auto Affiliate"
git branch -M main
git remote add origin https://github.com/<あなたのユーザー名>/a2-auto-affiliate.git
git push -u origin main
```

`<あなたのユーザー名>` は自分のものに置き換えてください。
パスワードを聞かれたら、GitHub の画面に出る指示に従ってブラウザで認証します。

> `.gitignore` により `.env.local` と `.data/` は push されません。**APIキーが GitHub に上がることはありません。**

---

## 手順3. Vercel にデプロイする（10分）

1. https://vercel.com/signup を開く
2. **「Continue with GitHub」** でログイン
3. 「Add New...」→ **Project**
4. `a2-auto-affiliate` を選んで **Import**
5. **Environment Variables** に1つだけ追加

   | Name | Value |
   |---|---|
   | `SHUNJOU_SECRET_KEY` | 手順1でメモした文字列 |

6. **Deploy** を押す

2〜3分でビルドが終わり、`https://a2-auto-affiliate.vercel.app` のようなURLが発行されます。

---

## 手順4. データ保存先（KV）を用意する（5分）

Vercel はファイル書き込みができないため、キーと履歴の保存先が必要です。

1. Vercel のプロジェクト画面 → **Storage** タブ
2. **Create Database** → **Upstash for Redis** を選ぶ
3. 名前は何でもよい（例：`a2-store`）→ Create
4. **Connect to Project** で `a2-auto-affiliate` を選ぶ

これで `KV_REST_API_URL` と `KV_REST_API_TOKEN` が自動で設定されます。**手で入力する必要はありません。**

接続後、**Deployments** タブから最新のデプロイを **Redeploy** してください（環境変数を反映させるため）。

---

## 手順5. キーを入れ直す（3分）

公開されたURLの `/connect` を開いて、以下を入力します。ローカルの保存内容は引き継がれないため、一度だけ再入力が必要です。

| サービス | 入れるもの |
|---|---|
| 楽天 | Affiliate ID（`57836f24.8adfc53e...`） |
| Gemini | API キー（`AQ.Ab8RN6...`） |
| Buffer | API キー |

一度入れれば暗号化して保存され、次回以降は不要です。

---

## 手順6. iPhone に入れる（1分）

1. iPhone の Safari で `https://あなたのURL.vercel.app` を開く
2. 下の**共有ボタン**をタップ
3. **「ホーム画面に追加」**

アイコンが追加され、**アドレスバーのない全画面アプリ**として起動します。Mac の電源に関係なく、外出先でも使えます。

---

## 以降の更新方法

コードを変更したら、次を実行するだけで自動的に本番へ反映されます。

```bash
git add .
git commit -m "変更内容"
git push
```

---

## つまずいたら

| 症状 | 対処 |
|---|---|
| デプロイが失敗する | Vercel の **Deployments → 該当ビルド → Logs** を見る。エラー文をそのまま伝えてください |
| 「未連携です」と出る | 手順4の KV 接続と Redeploy が済んでいるか確認 |
| キーを入れても保存されない | KV が接続されていない可能性。Storage タブを確認 |
| `git push` で認証エラー | GitHub の Personal Access Token が必要な場合があります。画面の指示に従ってください |

---

## 費用について

| サービス | 無料枠 | A² の使用量 |
|---|---|---|
| Vercel | 100GB転送/月 | 個人利用なら余裕 |
| Upstash Redis | 1万コマンド/日 | 1日数十回程度 |
| Gemini | 1,500回/日 | 5商品で10回 |
| Buffer | 3チャンネル | X + Threads = 2 |

**すべて無料枠に収まります。** クレジットカードの登録も不要です。
