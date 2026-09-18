import { getVault } from "./vault";
import type { Product } from "./rakuten";
import { pickHashtags } from "./hashtags";

export type Scores = { hook: number; clarity: number; trust: number; click: number; spam: number };
export type Generated = { x: string; threads: string; scores: Scores };

/**
 * 文章生成は Gemini（無料枠あり）と OpenAI の両対応。
 * Gemini が連携済みならそちらを優先する。
 */

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
// 実際に生成成功を確認済みのモデルを先頭に。
// 404（提供終了・新規非対応）になったら次の候補へ自動で切り替える。
const GEMINI_MODELS = [
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
  "gemini-2.5-flash",
];

type Msg = { role: string; content: string };

async function provider(): Promise<"gemini" | "openai"> {
  const v = await getVault();
  if (v.gemini?.apiKey) return "gemini";
  if (v.openai?.apiKey) return "openai";
  throw new Error("Gemini または ChatGPT が未連携です");
}

async function chat(messages: Msg[]): Promise<string> {
  const p = await provider();
  return p === "gemini" ? geminiChat(messages) : openaiChat(messages);
}

/* ---------- Gemini ---------- */

async function geminiChat(messages: Msg[]): Promise<string> {
  const v = await getVault();
  const key = v.gemini!.apiKey;

  // system 指示は systemInstruction に分離する
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  const body = JSON.stringify({
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: {
      temperature: 0.9,
      responseMimeType: "application/json",
      // 出力を切らないよう十分な上限にする（900では途中で切れてJSONが壊れた）
      maxOutputTokens: 4096,
    },
  });

  // モデルを順に試す。404（提供終了）なら次の候補へ自動で切り替える。
  // 全体で26秒に収めるため、経過時間を見ながら進める。
  const started = Date.now();
  let lastErr = "";

  for (const model of GEMINI_MODELS) {
    if (Date.now() - started > 19000) break;

    const res = await fetch(`${GEMINI_BASE}/models/${model}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(18000),
    }).catch((e) => {
      lastErr =
        e.name === "TimeoutError"
          ? "生成に時間がかかりすぎました。もう一度お試しください"
          : `接続エラー: ${e.message}`;
      return null;
    });
    if (!res) continue;

    if (res.ok) {
      const j = await res.json();
      const text = j.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastErr = "Geminiから応答がありません";
        continue;
      }
      return text;
    }

    const detail = await res.text().catch(() => "");

    // モデルが使えない場合は次の候補へ
    if (res.status === 404) {
      lastErr = `モデル ${model} は利用できません`;
      continue;
    }

    // キーの問題は候補を変えても直らないので即座に知らせる
    if (/API key|API_KEY_INVALID|PERMISSION_DENIED/i.test(detail)) {
      throw new Error("Gemini APIキーが正しくありません");
    }

    if (res.status === 400 || res.status === 403) {
      lastErr = `Geminiが拒否 (${res.status}): ${detail.replace(/\s+/g, " ").slice(0, 100)}`;
      continue;
    }
    if (res.status === 503 || res.status === 429 || res.status >= 500) {
      lastErr = res.status === 503 ? "Geminiが混雑しています" : `Geminiエラー (${res.status})`;
      continue;
    }
    lastErr = `Geminiエラー (${res.status}): ${detail.replace(/\s+/g, " ").slice(0, 100)}`;
  }
  throw new Error(`${lastErr}。しばらく待ってから再試行してください`);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function verifyGeminiKey(k: string): Promise<void> {
  const res = await fetch(`${GEMINI_BASE}/models?key=${k}`).catch((e) => {
    throw new Error(`Geminiに接続できません: ${e.message}`);
  });
  if (res.status === 400 || res.status === 403) throw new Error("APIキーが正しくありません");
  if (!res.ok) throw new Error(`キーの確認に失敗しました (${res.status})`);
}

/* ---------- OpenAI ---------- */

async function openaiChat(messages: Msg[]): Promise<string> {
  const v = await getVault();
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${v.openai!.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o",
      temperature: 0.85,
      messages,
      response_format: { type: "json_object" },
    }),
  });
  if (res.status === 429) throw new Error("OpenAIのクレジット残高が不足しています");
  if (!res.ok) throw new Error(`OpenAIエラー (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return j.choices?.[0]?.message?.content ?? "";
}

export async function verifyOpenAIKey(k: string): Promise<void> {
  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: `Bearer ${k}` },
  }).catch((e) => {
    throw new Error(`OpenAIに接続できません: ${e.message}`);
  });
  if (res.status === 401) throw new Error("APIキーが正しくありません");
  if (!res.ok) throw new Error(`APIキーの確認に失敗しました (${res.status})`);
}

/* ---------- プロンプト ---------- */

/** 5商品それぞれに別のフック型を割り当て、書き出しの重複を防ぐ */
const HOOK_TYPES = [
  "驚き（手間や常識がひっくり返る点を、短く言い切る）",
  "価格（金額や量あたりの安さを起点に、素直に驚く）",
  "時短（かかる時間や工程が減る点を、実感として言う）",
  "コスパ（内容量と価格の釣り合いを、ひとこと添える）",
  "季節（いまの時期との相性を、自然に切り出す）",
] as const;

const SYSTEM = `あなたはSNSで食品を紹介する人です。楽天市場の商品を、友達に教えるような感覚で紹介します。

【絶対に守る禁止事項】
- あなたは商品を食べていません。「食べてみた」「実食した」「美味しかった」など、体験したかのような表現は一切禁止です。
- 与えられた商品データに書かれていない事実（産地、原材料、味、食感など）を創作してはいけません。
- 「絶対」「必ず」「最安」「日本一」などの断定的な誇張表現は使いません。

【文体】
- 敬語を使わない。「です・ます」ではなく、友達に話すような口調にする。
  ✗ 「骨取り済みなので調理が簡単です」
  ○ 「骨取り済みだから、焼くだけでいい」
- 説明っぽくしない。言い切る。体言止めや短い文を混ぜてリズムを作る。
- 「気になる」「これは便利」のような、実感のこもった一言を混ぜる。
- ただし馴れ馴れしすぎる若者言葉（〜すぎる！ヤバい等）は使わない。

【投稿の型】
1. 冒頭は指定されたフック型から入る一言。順位からの書き出しは禁止。
2. 特徴を ✓ で2〜3点、簡潔に（X版のみ）。各行は10文字前後。
3. 絵文字は合計2個まで。フックの直後と、商品を指す箇所のみ。箇条書きの行には置かない。
4. 末尾は必ずこの順序：ハッシュタグ2個 → アフィリエイトリンク → 開示文「※アフィリエイトリンクを含みます」

【分量】短く。読む負担がないこと。
【X版】本文（リンクと開示文を除く）は120文字以内。箇条書きを含めてこの範囲に収める。
【Threads版】箇条書きを使わず、地の文で2〜3行。本文は150文字以内。

【自己採点】作った投稿を自分で採点し、scores に含めること。
- hook: 冒頭の一文で読者の手が止まるか（0〜100）
- clarity: 商品の内容と価格が誤解なく伝わるか（0〜100）
- trust: 誇張や未確認の事実がなく、開示が適切か（0〜100）
- click: リンクを押したくなる動機が作れているか（0〜100）
- spam: スパムらしさ。絵文字過多・煽りは高くなる（低いほど良い・0〜100）

出力は次のJSON形式のみ:
{"x":"...","threads":"...","scores":{"hook":85,"clarity":90,"trust":95,"click":80,"spam":10}}`;

function userPrompt(p: Product, hookType: string): string {
  return `【商品データ】
商品名: ${p.name}
価格: ${p.price}
ショップ: ${p.shop}
レビュー: ${p.review}
確認できる特徴: ${p.features}
アフィリエイトリンク: ${p.affiliateUrl}

【この投稿で使うフック型】
${hookType}

上記のフック型から書き出してください。商品データに無い事実は書かないでください。`;
}

const EXEMPLAR_Q: Msg = {
  role: "user",
  content: "（例）骨取り塩さば 1kg、¥2,480、★4.4（1,203件）、骨取り済み／小分け／冷凍便。フック型: 驚き",
};

const EXEMPLAR: Msg = {
  role: "assistant",
  content: JSON.stringify({
    x: "骨を取る手間、まるごと消せる⚡\n\n骨取り済みの塩さば1kg。焼くだけで主菜が決まる🐟\n\n✓骨なし\n✓小分け冷凍\n✓約20切れ\n\n¥2,480\n\n#時短ごはん #楽天\nhttps://a.r10.to/example\n※アフィリエイトリンクを含みます",
    threads:
      "骨取り済みの塩さばが1kgで¥2,480🐟\n\n小分け冷凍だから、使う分だけ出して焼くだけ。骨を取る作業がないのは想像以上に楽。\n\n平日の主菜に迷ったとき、これがあると助かる。\n\nhttps://a.r10.to/example\n※アフィリエイトリンクを含みます",
    scores: { hook: 88, clarity: 92, trust: 95, click: 82, spam: 8 },
  }),
};

export async function generatePost(p: Product, hookIndex: number): Promise<Generated> {
  const hookType = HOOK_TYPES[hookIndex % HOOK_TYPES.length];
  // ハッシュタグは商品カテゴリから機械的に選ぶ（AIに任せると毎回ぶれる）
  const tags = pickHashtags(p.name, p.features, p.priceValue);
  // 文体を確実に伝えるため正解例を1組だけ添える
  const raw = await chat([
    { role: "system", content: SYSTEM },
    EXEMPLAR_Q,
    EXEMPLAR,
    { role: "user", content: userPrompt(p, hookType) },
  ]);

  let parsed: { x?: string; threads?: string; scores?: Partial<Scores> };
  try {
    parsed = JSON.parse(stripFence(raw));
  } catch {
    // JSONが途中で切れた場合でも、x と threads を救い出す
    const salvaged = salvage(raw);
    if (!salvaged.x && !salvaged.threads) {
      throw new Error(`生成結果を読み取れませんでした: ${raw.replace(/\s+/g, " ").slice(0, 80)}`);
    }
    parsed = salvaged;
  }
  const x = enforceTail(
    replaceHashtags(capEmoji(parsed.x ?? "", 3), tags),
    p.affiliateUrl
  );
  const threads = enforceTail(
    replaceHashtags(capEmoji(parsed.threads ?? "", 3), tags),
    p.affiliateUrl
  );

  // スコアは同じ応答に含めてもらう（別呼び出しにすると時間が倍かかる）
  const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const s = parsed.scores ?? {};
  const scores: Scores = {
    hook: clamp(s.hook),
    clarity: clamp(s.clarity),
    trust: clamp(s.trust),
    click: clamp(s.click),
    spam: clamp(s.spam),
  };
  return { x, threads, scores };
}

/** 絵文字が上限を超えたら、後ろから削って規則に合わせる（生成の揺れに対する保険） */
function capEmoji(text: string, max: number): string {
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{1F000}-\u{1F2FF}]/gu;
  const found = [...text.matchAll(EMOJI)];
  if (found.length <= max) return text;

  // 先頭 max 個だけ残し、それ以降は除去する
  const keep = new Set(found.slice(0, max).map((m) => m.index));
  let out = "";
  let i = 0;
  for (const m of found) {
    out += text.slice(i, m.index);
    if (keep.has(m.index)) out += m[0];
    i = (m.index ?? 0) + m[0].length;
  }
  out += text.slice(i);
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}

/** ```json ... ``` で包まれて返ることがあるので剥がす */
function stripFence(s: string): string {
  return s.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

/**
 * JSONが途中で切れた応答から x / threads を取り出す。
 * "x": "....." の形を正規表現で拾い、エスケープを戻す。
 */
function salvage(raw: string): { x?: string; threads?: string; scores?: Partial<Scores> } {
  const s = stripFence(raw);
  const grab = (key: string): string | undefined => {
    // "key": "本文" を、エスケープされた引用符を考慮して取る
    const re = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`, "s");
    const m = s.match(re);
    if (!m) return undefined;
    return m[1]
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\")
      .trim();
  };

  const scores: Partial<Scores> = {};
  for (const k of ["hook", "clarity", "trust", "click", "spam"] as const) {
    const m = s.match(new RegExp(`"${k}"\\s*:\\s*(\\d+)`));
    if (m) scores[k] = Number(m[1]);
  }

  return { x: grab("x"), threads: grab("threads"), scores };
}

/** AIが付けたハッシュタグを、選定したものに差し替える */
function replaceHashtags(text: string, tags: string[]): string {
  // ハッシュタグ行を取り除く
  const kept = text
    .split("\n")
    .filter((l) => !/^\s*#\S/.test(l.trim()))
    .map((l) => l.replace(/#[^\s#]+/g, "").replace(/[ \t]+$/, ""));

  const lines = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim().split("\n");

  // 末尾のリンク行・開示文を分離する
  const tail: string[] = [];
  while (lines.length) {
    const last = lines[lines.length - 1].trim();
    if (/^https?:\/\//.test(last) || /^※/.test(last)) {
      tail.unshift(lines.pop()!);
    } else if (last === "") {
      lines.pop();
    } else break;
  }

  return [...lines, "", tags.join(" "), ...tail].join("\n");
}

/** リンクと開示文の欠落を機械的に補正する（生成の揺れに対する保険） */
function enforceTail(text: string, url: string): string {
  let t = text.trim();
  if (url && !t.includes(url)) t += `\n${url}`;
  if (!t.includes("※アフィリエイトリンクを含みます")) t += "\n※アフィリエイトリンクを含みます";
  return t;
}

const SCORE_SYSTEM = `あなたはSNS投稿の品質評価者です。X版とThreads版の投稿文を読み、5指標を0〜100で採点します。

- hook: 冒頭の一文で読者の手が止まるか
- clarity: 商品の内容と価格が誤解なく伝わるか
- trust: 誇張や未確認の事実がなく、開示が適切か
- click: リンクを押したくなる動機が作れているか
- spam: スパムらしさ。絵文字過多・煽り・記号過多は高くなる（低いほど良い）

出力は {"hook":n,"clarity":n,"trust":n,"click":n,"spam":n} のJSONのみ。`;

export async function scorePost(x: string, threads: string): Promise<Scores> {
  const raw = await chat([
    { role: "system", content: SCORE_SYSTEM },
    { role: "user", content: `【X版】\n${x}\n\n【Threads版】\n${threads}` },
  ]);
  try {
    const j = JSON.parse(stripFence(raw));
    const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
    return {
      hook: clamp(j.hook),
      clarity: clamp(j.clarity),
      trust: clamp(j.trust),
      click: clamp(j.click),
      spam: clamp(j.spam),
    };
  } catch {
    return { hook: 0, clarity: 0, trust: 0, click: 0, spam: 0 };
  }
}
