import { getVault } from "./vault";
import type { Product } from "./rakuten";

/**
 * 楽天の商品ページURLから商品情報を取り出す。
 *
 * 規約上の位置づけ:
 *   ranking.rakuten.co.jp/robots.txt は /ranking/* の収集を禁止しているため、
 *   ランキング一覧の自動巡回は行わない。ここで扱うのは
 *   「ユーザーが自分で選んで貼り付けた単一の公開商品ページ」のみ。
 */

const ITEM_URL = /^https?:\/\/item\.rakuten\.co\.jp\/([^/]+)\/([^/?#]+)/;

/**
 * 楽天アフィリエイトが発行する各種リンク。
 *   a.r10.to / r10.to        : 短縮リンク
 *   hb.afl.rakuten.co.jp     : 通常のアフィリエイトリンク
 *   affiliate.rakuten.co.jp  : 管理画面からのリンク
 */
const AFF_SHORT = /^https?:\/\/(?:(?:a\.)?r10\.to|hb\.afl\.rakuten\.co\.jp|affiliate\.rakuten\.co\.jp)\//;

export function parseItemUrl(url: string): { shopCode: string; itemId: string } | null {
  const m = url.trim().match(ITEM_URL);
  if (!m) return null;
  return { shopCode: m[1], itemId: m[2] };
}

/** アフィリエイトの短縮リンクかどうか */
export function isAffiliateLink(url: string): boolean {
  return AFF_SHORT.test(url.trim());
}

/** 楽天が空レスポンスを返さないよう、ブラウザに近いヘッダーを送る */
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
};

/**
 * 短縮リンクを辿って、実際の商品ページURLを得る。
 * 投稿には元の短縮リンク（＝成果が紐づくリンク）をそのまま使う。
 *
 * HEADリクエストで転送先だけを取る（本文を読まないので速い）。
 * 失敗したらGETで本文から探す。
 */
async function resolveShortLink(shortUrl: string): Promise<string> {
  // 1) manual にして Location ヘッダーだけを追う（最速）
  let url = shortUrl;
  for (let hop = 0; hop < 5; hop++) {
    const r = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(20000),
    }).catch(() => null);
    if (!r) break;

    const loc = r.headers.get("location");
    if (loc) {
      url = loc.startsWith("http") ? loc : new URL(loc, url).toString();
      if (ITEM_URL.test(url)) return url;
      continue;
    }
    // リダイレクトが終わった。本文から商品URLを探す
    const text = await r.text().catch(() => "");
    const decoded = text.replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    const m = decoded.match(/https?:\/\/item\.rakuten\.co\.jp\/[^\s"'<>)\\]+/);
    if (m) return m[0];
    break;
  }

  if (ITEM_URL.test(url)) return url;
  throw new Error(`商品ページに到達できませんでした（${url.slice(0, 60)}）`);
}

/** アフィリエイトIDを付与したリンクを生成する */
export async function toAffiliateUrl(cleanUrl: string): Promise<string> {
  const v = await getVault();
  const aff = v.rakuten?.affiliateId;
  if (!aff) return cleanUrl;
  const u = new URL(cleanUrl);
  u.searchParams.set("rafcid", aff);
  return u.toString();
}

/**
 * 商品ページのHTMLから必要な項目だけ抽出する。
 *
 * 貼り付けられたリンクの扱い:
 *   - a.r10.to / hb.afl.rakuten.co.jp（アフィリエイト短縮リンク）
 *       → そのリンクを投稿にそのまま使う（成果が紐づく）
 *   - item.rakuten.co.jp（素の商品URL）
 *       → 保存済み Affiliate ID を rafcid として付与する
 */
export async function fetchItemByUrl(rawUrl: string): Promise<Product> {
  const input = rawUrl.trim();
  const isAff = isAffiliateLink(input);

  // 情報取得用のURLと、投稿に載せるURLを分ける
  let pageUrl: string;
  let postUrl: string;

  if (isAff) {
    // アフィリエイトリンク：辿って商品ページを特定するが、投稿には元リンクを使う
    pageUrl = await resolveShortLink(input);
    postUrl = input;
    if (!ITEM_URL.test(pageUrl)) {
      throw new Error("このアフィリエイトリンクは楽天市場の商品ページを指していません");
    }
  } else {
    const parsed = parseItemUrl(input);
    if (!parsed) {
      throw new Error(
        "楽天アフィリエイトのリンク（a.r10.to/…）または商品ページURL（item.rakuten.co.jp/…）を貼ってください"
      );
    }
    pageUrl = `https://item.rakuten.co.jp/${parsed.shopCode}/${parsed.itemId}/`;
    postUrl = await toAffiliateUrl(pageUrl);
  }

  const parsedPage = parseItemUrl(pageUrl);
  const clean = parsedPage
    ? `https://item.rakuten.co.jp/${parsedPage.shopCode}/${parsedPage.itemId}/`
    : pageUrl;

  // 楽天はデータセンターからの直接アクセスを弾くことがあるため、
  // 複数の取得経路を順に試す
  let html = "";
  const sc = parsedPage?.shopCode ?? "";
  const ic = parsedPage?.itemId ?? "";

  const attempts: Array<{ url: string; headers: Record<string, string> }> = [
    // 1) 通常のブラウザとして
    { url: clean, headers: BROWSER_HEADERS },
    // 2) スマートフォンのUA（別系統のサーバーに振られることがある）
    {
      url: clean,
      headers: {
        ...BROWSER_HEADERS,
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      },
    },
    // 3) 検索エンジンのクローラーとして（robots.txt で item/ は許可されている）
    {
      url: clean,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "ja",
      },
    },
    // 4) 公開プロキシ経由（Netlify のIPを隠す）
    {
      url: `https://r.jina.ai/${clean}`,
      headers: { Accept: "text/plain", "X-Return-Format": "html" },
    },
  ];

  for (const a of attempts) {
    const res = await fetch(a.url, {
      cache: "no-store",
      redirect: "follow",
      headers: a.headers,
      signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    if (!res || !res.ok) continue;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) continue; // 空・ブロックされた応答は捨てる

    // 楽天の商品ページは EUC-JP のことがある。charset を見て正しくデコードする
    const rawHead = buf.subarray(0, 4000).toString("latin1");
    const ctype = res.headers.get("content-type") ?? "";
    const declared =
      /charset=["']?([\w-]+)/i.exec(ctype)?.[1] ?? /charset=["']?([\w-]+)/i.exec(rawHead)?.[1] ?? "utf-8";
    let charset = declared.toLowerCase();
    if (charset === "shift_jis" || charset === "sjis" || charset === "x-sjis") charset = "shift-jis";
    if (charset === "euc_jp") charset = "euc-jp";

    try {
      html = new TextDecoder(charset).decode(buf);
    } catch {
      html = buf.toString("utf8");
    }
    if (html.length > 500) break;
  }

  if (!html) {
    throw new Error(`商品ページを取得できませんでした（${clean.slice(0, 50)}）`);
  }

  const name = pickName(html);
  const price = pickPrice(html);
  const shop = pickShop(html) || parsedPage?.shopCode || "";
  const { count, average } = pickReview(html);
  const images = pickImages(html);

  if (!name) {
    throw new Error(
      `商品名を読み取れませんでした（取得先: ${clean.slice(0, 50)} / ${html.length}バイト受信）`
    );
  }
  return {
    rank: 0, // 手動取り込みでは順位なし。UI側で連番を振る
    name,
    price: price ? `¥${price.toLocaleString("ja-JP")}` : "価格情報なし",
    priceValue: price ?? 0,
    shop,
    review: count ? `★${average.toFixed(1)}（${count.toLocaleString("ja-JP")}件）` : "レビューなし",
    features: deriveFeatures(name, html),
    affiliateUrl: postUrl,
    imageUrl: images[0] ?? null,
    images,
    itemCode: parsedPage ? `${parsedPage.shopCode}:${parsedPage.itemId}` : clean,
  };
}

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function cleanTitle(s: string): string {
  return decode(s)
    .replace(/^【楽天市場】\s*/, "")
    .replace(/[:：]\s*[^:：]*$/, "") // 末尾の「：ショップ名」を落とす
    .replace(/[｜|]\s*楽天市場.*$/, "")
    .trim();
}

function pickName(html: string): string {
  // 1) og:title（最も安定）
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (og) {
    const n = cleanTitle(og[1]);
    if (n.length > 3) return n;
  }
  // 2) <title>
  const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (t) {
    const n = cleanTitle(t[1]);
    if (n.length > 3) return n;
  }
  // 3) JSON-LD の name
  const ld = html.match(/"name"\s*:\s*"((?:[^"\\]|\\.)+)"/);
  if (ld) {
    const n = decode(ld[1].replace(/\\"/g, '"').replace(/\\\//g, "/"));
    if (n.length > 3 && !/楽天市場$/.test(n)) return n;
  }
  // 4) 商品名の見出し要素
  const h1 = html.match(/<h1[^>]*>([\s\S]{3,300}?)<\/h1>/i);
  if (h1) {
    const n = cleanTitle(h1[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    if (n.length > 3) return n;
  }
  // 5) itemprop="name"
  const ip = html.match(/itemprop=["']name["'][^>]*>([^<]{3,300})</i);
  if (ip) {
    const n = cleanTitle(ip[1]);
    if (n.length > 3) return n;
  }
  // 6) プロキシ経由のプレーンテキスト（Title: 〜 / # 見出し の形で返る）
  const pt = html.match(/^\s*Title:\s*(.+)$/im);
  if (pt) {
    const n = cleanTitle(pt[1]);
    if (n.length > 3) return n;
  }
  const md = html.match(/^\s*#{1,2}\s+(.{3,300})$/m);
  if (md) {
    const n = cleanTitle(md[1]);
    if (n.length > 3) return n;
  }
  return "";
}

function pickPrice(html: string): number | null {
  const ld = html.match(/"price"\s*:\s*"?(\d[\d,]*)"?/);
  if (ld) return Number(ld[1].replace(/,/g, ""));
  const m = html.match(/itemprop=["']price["'][^>]*content=["'](\d+)["']/);
  if (m) return Number(m[1]);
  const yen = html.match(/(\d{1,3}(?:,\d{3})+)\s*円/);
  if (yen) return Number(yen[1].replace(/,/g, ""));
  return null;
}

function pickShop(html: string): string {
  // title の「：ショップ名」部分が最も確実
  const t = html.match(/<title>([^<]+)<\/title>/i);
  if (t) {
    const m = decode(t[1]).match(/[:：]\s*([^:：]+?)\s*$/);
    if (m && !/楽天市場/.test(m[1])) return m[1].trim();
  }
  const ld = html.match(/"seller"\s*:\s*\{[^}]*"name"\s*:\s*"((?:[^"\\]|\\.)+)"/);
  if (ld) return decode(ld[1]);
  const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
  if (og && !/楽天市場/.test(og[1])) return decode(og[1]);
  return "";
}

function pickReview(html: string): { count: number; average: number } {
  let count = 0;
  let average = 0;
  const c =
    html.match(/"reviewCount"\s*:\s*"?(\d+)"?/) ??
    html.match(/(\d[\d,]*)\s*件?\s*のレビュー/) ??
    html.match(/レビュー\s*[（(]?\s*(\d[\d,]*)\s*件/);
  if (c) count = Number(c[1].replace(/,/g, ""));

  const a =
    html.match(/"ratingValue"\s*:\s*"?([\d.]+)"?/) ??
    html.match(/評価\s*([\d.]+)\s*点/) ??
    html.match(/([\d.]+)\s*\/\s*5(?:\.0)?\s*点/);
  if (a) average = Number(a[1]);

  return { count, average };
}

/** 商品画像を最大4枚まで集める（投稿に添付する用） */
function pickImages(html: string): string[] {
  const urls: string[] = [];
  const push = (u: string) => {
    let s = decode(u).replace(/^\/\//, "https://");
    // サムネイル用のサイズ指定を外して大きい画像にする
    s = s.replace(/\?_ex=\d+x\d+$/, "");
    if (!/^https?:\/\//.test(s)) return;
    if (/\.(gif)$/i.test(s)) return; // バナー等を避ける
    if (!urls.includes(s)) urls.push(s);
  };

  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (og) push(og[1]);

  // JSON-LD の image 配列
  const ld = html.match(/"image"\s*:\s*\[([^\]]+)\]/);
  if (ld) for (const m of ld[1].matchAll(/"([^"]+)"/g)) push(m[1]);

  // 商品画像のCDN（thumbnail.image.rakuten.co.jp / shop.r10s.jp）
  for (const m of html.matchAll(
    /https?:\/\/(?:thumbnail\.image\.rakuten\.co\.jp|shop\.r10s\.jp)\/[^\s"'<>)]+\.(?:jpg|jpeg|png|webp)(?:\?_ex=\d+x\d+)?/gi
  )) {
    push(m[0]);
    if (urls.length >= 8) break;
  }

  return urls.slice(0, 4);
}

/** 事実として確認できる特徴語だけを拾う（推測は混ぜない） */
function deriveFeatures(name: string, html: string): string {
  const head = html.slice(0, 60000);
  const hay = `${name} ${head}`;
  const dict: Array<[RegExp, string]> = [
    [/骨取り|骨なし|骨とり/, "骨取り済み"],
    [/小分け/, "小分け"],
    [/冷凍/, "冷凍便"],
    [/冷蔵/, "冷蔵便"],
    [/常温/, "常温保存"],
    [/無添加/, "無添加"],
    [/送料無料/, "送料無料"],
    [/訳あり|わけあり/, "訳あり"],
    [/カット済|カット野菜/, "カット済み"],
    [/国産/, "国産"],
    [/産地直送|直送/, "産地直送"],
    [/大容量|業務用/, "大容量"],
    [/ポスト投函|メール便/, "ポスト投函"],
    [/レンジ/, "レンジ調理可"],
  ];
  const hits = dict.filter(([re]) => re.test(hay)).map(([, l]) => l);
  return hits.length ? hits.slice(0, 3).join(" ／ ") : "詳細は商品ページを参照";
}
