import { NextResponse } from "next/server";
import { fetchRanking } from "@/lib/rakuten";
import { generatePost } from "@/lib/generate";

export const maxDuration = 300;

/**
 * STEP 01-06 を実行し、5商品分の投稿文とスコアを返す。
 * 5件それぞれに別のフック型を割り当てるため、書き出しが毎回重複しない。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const only: number | undefined = body?.only; // 単品再生成用（rank指定）

    const products = await fetchRanking(5);
    const targets = typeof only === "number" ? products.filter((p) => p.rank === only) : products;

    const items = [];
    for (const p of targets) {
      const hookIndex = products.findIndex((q) => q.itemCode === p.itemCode);
      const g = await generatePost(p, hookIndex < 0 ? 0 : hookIndex);
      items.push({ product: p, ...g });
    }
    return NextResponse.json({ items, updatedAt: Date.now() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
