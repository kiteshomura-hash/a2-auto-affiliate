import { NextResponse } from "next/server";
import { fetchItemByUrl } from "@/lib/itemImport";
import { generatePost } from "@/lib/generate";

export const maxDuration = 300;

/**
 * ユーザーが貼り付けた楽天商品URLから取り込み、投稿文を生成する。
 * URLは複数（改行区切り）受け付ける。
 */
export async function POST(req: Request) {
  try {
    const { urls } = (await req.json()) as { urls: string[] };
    const list = (urls ?? []).map((u) => u.trim()).filter(Boolean).slice(0, 5);
    if (!list.length) return NextResponse.json({ error: "URLを1つ以上入力してください" }, { status: 400 });

    const items = [];
    const errors: string[] = [];

    for (let i = 0; i < list.length; i++) {
      try {
        const product = await fetchItemByUrl(list[i]);
        product.rank = i + 1; // 貼った順を順位として扱う
        const g = await generatePost(product, i); // i ごとに別のフック型が割り当たる
        items.push({ product, ...g });
      } catch (e) {
        errors.push(`${i + 1}件目: ${(e as Error).message}`);
      }
    }

    if (!items.length) {
      return NextResponse.json({ error: errors.join(" / ") || "取り込めませんでした" }, { status: 400 });
    }
    return NextResponse.json({ items, errors, updatedAt: Date.now() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
