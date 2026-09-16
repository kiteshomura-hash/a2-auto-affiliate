import { NextResponse } from "next/server";
import { generatePost } from "@/lib/generate";
import type { Product } from "@/lib/rakuten";

export const maxDuration = 26;

/**
 * 手入力した商品情報から投稿文を生成する。
 *
 * 楽天はクラウドからのページ取得を拒否するため、自動取得が失敗した場合の
 * 確実な経路として用意する。商品名と価格だけあれば投稿文が作れる。
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      name?: string;
      price?: string;
      shop?: string;
      features?: string;
      url?: string;
      hookIndex?: number;
    };

    const name = (body.name ?? "").trim();
    const url = (body.url ?? "").trim();
    if (!name) return NextResponse.json({ error: "商品名を入力してください" }, { status: 400 });
    if (!url) return NextResponse.json({ error: "リンクを入力してください" }, { status: 400 });

    const priceRaw = (body.price ?? "").replace(/[^\d]/g, "");
    const product: Product = {
      rank: 0,
      name,
      price: priceRaw ? `¥${Number(priceRaw).toLocaleString("ja-JP")}` : "価格情報なし",
      priceValue: priceRaw ? Number(priceRaw) : 0,
      shop: (body.shop ?? "").trim(),
      review: "レビューなし",
      features: (body.features ?? "").trim() || "詳細は商品ページを参照",
      affiliateUrl: url,
      imageUrl: null,
      itemCode: `manual:${Buffer.from(url).toString("base64").slice(0, 16)}`,
    };

    const g = await generatePost(product, body.hookIndex ?? 0);
    return NextResponse.json({ product, ...g });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
