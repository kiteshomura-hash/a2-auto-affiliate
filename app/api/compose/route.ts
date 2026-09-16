import { NextResponse } from "next/server";
import { generatePost } from "@/lib/generate";
import type { Product } from "@/lib/rakuten";

export const maxDuration = 26;

/**
 * 取得済みの商品データから投稿文を生成する（取得処理は含まない）。
 * /api/fetch-item と分けることで、1リクエストを短く保つ。
 */
export async function POST(req: Request) {
  try {
    const { product, hookIndex } = (await req.json()) as {
      product?: Product;
      hookIndex?: number;
    };
    if (!product?.name) {
      return NextResponse.json({ error: "商品データがありません" }, { status: 400 });
    }
    const g = await generatePost(product, hookIndex ?? 0);
    return NextResponse.json({ ...g });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
