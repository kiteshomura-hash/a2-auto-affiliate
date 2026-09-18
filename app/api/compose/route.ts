import { NextResponse } from "next/server";
import { generatePost } from "@/lib/generate";
import type { Product } from "@/lib/rakuten";

export const maxDuration = 26;

/**
 * 商品情報から投稿文を生成する。
 * 取得はブラウザ側で行うため、ここでは受け取ったデータを使うだけ。
 * リンクは貼り付けられたアフィリエイトリンクをそのまま使う。
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      product?: Partial<Product>;
      url?: string;
      hookIndex?: number;
    };

    const url = (body.url ?? body.product?.affiliateUrl ?? "").trim();
    if (!url) return NextResponse.json({ error: "リンクがありません" }, { status: 400 });

    const p = body.product ?? {};
    if (!p.name) {
      return NextResponse.json({ error: "商品情報が空です" }, { status: 400 });
    }

    const product: Product = {
      rank: p.rank ?? 0,
      name: p.name,
      price: p.price || "価格情報なし",
      priceValue: p.priceValue ?? 0,
      shop: p.shop ?? "",
      review: p.review || "レビューなし",
      features: p.features || "詳細は商品ページを参照",
      affiliateUrl: url,
      imageUrl: p.imageUrl ?? null,
      itemCode: p.itemCode ?? `link:${Buffer.from(url).toString("base64").slice(0, 20)}`,
    };

    const g = await generatePost(product, body.hookIndex ?? 0);
    return NextResponse.json({ product, ...g });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
