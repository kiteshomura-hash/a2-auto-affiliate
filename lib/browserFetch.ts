/**
 * 商品ページのHTMLから商品情報を抽出する（ブラウザ側で実行）。
 *
 * 楽天はサーバー（Netlify等）からのアクセスを拒否するが、
 * ユーザーのブラウザからのアクセスは通常のアクセスなので通る。
 * そのため取得はブラウザで行い、解析結果だけをサーバーへ渡す。
 */

export type Picked = {
  name: string;
  price: string;
  shop: string;
  features: string;
};

const FEATURE_DICT: Array<[RegExp, string]> = [
  [/骨取り|骨なし|骨とり/, "骨取り済み"],
  [/小分け/, "小分け"],
  [/冷凍/, "冷凍便"],
  [/冷蔵/, "冷蔵便"],
  [/常温/, "常温保存"],
  [/無添加/, "無添加"],
  [/送料無料/, "送料無料"],
  [/訳あり|わけあり/, "訳あり"],
  [/カット済/, "カット済み"],
  [/国産/, "国産"],
  [/産地直送|直送/, "産地直送"],
  [/大容量|業務用/, "大容量"],
  [/ポスト投函|メール便/, "ポスト投函"],
  [/レンジ/, "レンジ調理可"],
  [/セット|詰め合わせ/, "セット商品"],
];

function clean(s: string): string {
  return s
    .replace(/【楽天市場】/g, "")
    .replace(/[:：]\s*[^:：]*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 取得したHTML文字列から必要な項目だけ抜き出す */
export function pickFromHtml(html: string): Picked {
  const doc = new DOMParser().parseFromString(html, "text/html");

  // 商品名
  const name =
    clean(doc.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? "") ||
    clean(doc.querySelector("title")?.textContent ?? "") ||
    clean(doc.querySelector("h1")?.textContent ?? "");

  // 価格
  let price = "";
  const ld = html.match(/"price"\s*:\s*"?(\d[\d,]*)"?/);
  if (ld) price = ld[1].replace(/,/g, "");
  if (!price) {
    const yen = doc.body?.textContent?.match(/(\d{1,3}(?:,\d{3})+)\s*円/);
    if (yen) price = yen[1].replace(/,/g, "");
  }

  // ショップ名（title の「：〜」部分）
  let shop = "";
  const t = doc.querySelector("title")?.textContent ?? "";
  const m = t.match(/[:：]\s*([^:：]+?)\s*$/);
  if (m && !/楽天市場/.test(m[1])) shop = m[1].trim();

  // 特徴（事実として確認できる語のみ）
  const hay = `${name} ${doc.body?.textContent?.slice(0, 30000) ?? ""}`;
  const hits = FEATURE_DICT.filter(([re]) => re.test(hay)).map(([, l]) => l);
  const features = hits.slice(0, 3).join(" ／ ");

  return { name, price, shop, features };
}

/**
 * ブラウザから商品ページを取得して解析する。
 * CORS で直接取れないため、プロキシ経由でHTMLを得る。
 */
export async function fetchProductInBrowser(url: string): Promise<Picked> {
  const proxies = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
    `https://corsproxy.io/?${encodeURIComponent(url)}`,
    `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(url)}`,
  ];

  for (const p of proxies) {
    try {
      const res = await fetch(p, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const html = await res.text();
      if (html.length < 500) continue;
      const picked = pickFromHtml(html);
      if (picked.name.length > 3) return picked;
    } catch {
      /* 次のプロキシへ */
    }
  }
  throw new Error("商品情報を取得できませんでした");
}
