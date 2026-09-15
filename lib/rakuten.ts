import { getVault } from "./vault";

export type Product = {
  rank: number;
  name: string;
  price: string;
  priceValue: number;
  shop: string;
  review: string;
  features: string;
  affiliateUrl: string;
  imageUrl: string | null;
  images?: string[];
  itemCode: string;
};

const FOOD_GENRE_ID = "100227"; // 楽天市場「食品」ジャンル

/** ランキング上位5件を取得。疎通確認にも使う */
export async function fetchRanking(limit = 5): Promise<Product[]> {
  const v = await getVault();
  if (!v.rakuten) throw new Error("楽天が未連携です");
  return rankingWith(v.rakuten.applicationId, v.rakuten.affiliateId, limit);
}

export async function rankingWith(
  applicationId: string,
  affiliateId: string,
  limit = 5
): Promise<Product[]> {
  const url = new URL("https://app.rakuten.co.jp/services/api/IchibaItem/Ranking/20220601");
  url.searchParams.set("applicationId", applicationId);
  if (affiliateId) url.searchParams.set("affiliateId", affiliateId);
  url.searchParams.set("genreId", FOOD_GENRE_ID);
  url.searchParams.set("format", "json");

  const res = await fetch(url, { cache: "no-store" }).catch((e) => {
    throw new Error(`楽天APIに接続できません（ネットワークを確認してください）: ${e.message}`);
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 400) {
      // 楽天は原因を error_description に返す。どちらが不正か切り分けて伝える
      let hint = "";
      try {
        const j = JSON.parse(body) as { error?: string; error_description?: string };
        const d = j.error_description ?? "";
        if (/affiliate/i.test(d)) {
          hint = "Affiliate ID の形式が正しくありません（空欄でも保存できます）";
        } else if (/application/i.test(d) || /wrong parameter/i.test(d)) {
          hint = "Application ID が正しくありません";
        }
        if (!hint && d) hint = d;
      } catch {
        /* 本文がJSONでない場合は下の既定文へ */
      }
      throw new Error(hint || "Application ID または Affiliate ID が正しくありません");
    }
    if (res.status === 429) throw new Error("楽天APIの呼び出し上限に達しました。少し待って再試行してください");
    throw new Error(`楽天APIエラー (${res.status}): ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { Items?: Array<{ Item: RakutenItem }> };
  const items = (json.Items ?? []).slice(0, limit);

  return items.map((wrap, i) => {
    const it = wrap.Item;
    const price = it.itemPrice ?? 0;
    return {
      rank: it.rank ?? i + 1,
      name: it.itemName ?? "",
      price: `¥${price.toLocaleString("ja-JP")}`,
      priceValue: price,
      shop: it.shopName ?? "",
      review: it.reviewCount
        ? `★${(it.reviewAverage ?? 0).toFixed(1)}（${it.reviewCount.toLocaleString("ja-JP")}件）`
        : "レビューなし",
      features: deriveFeatures(it.itemName ?? "", it.itemCaption ?? ""),
      affiliateUrl: it.affiliateUrl || it.itemUrl || "",
      imageUrl: it.mediumImageUrls?.[0]?.imageUrl?.replace(/\?_ex=\d+x\d+$/, "") ?? null,
      itemCode: it.itemCode ?? `unknown-${i}`,
    };
  });
}

type RakutenItem = {
  rank?: number;
  itemName?: string;
  itemPrice?: number;
  shopName?: string;
  reviewCount?: number;
  reviewAverage?: number;
  itemCaption?: string;
  affiliateUrl?: string;
  itemUrl?: string;
  itemCode?: string;
  mediumImageUrls?: Array<{ imageUrl: string }>;
};

/** 商品名・説明文から事実ベースの特徴語だけを抽出（推測は混ぜない） */
function deriveFeatures(name: string, caption: string): string {
  const hay = `${name} ${caption}`;
  const dict: Array<[RegExp, string]> = [
    [/骨取り|骨なし/, "骨取り済み"],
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
    [/レンジ|チン/, "レンジ調理可"],
  ];
  const hits = dict.filter(([re]) => re.test(hay)).map(([, label]) => label);
  return hits.length ? hits.slice(0, 3).join(" ／ ") : "詳細は商品ページを参照";
}
