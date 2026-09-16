import { NextResponse } from "next/server";
import { fetchItemByUrl } from "@/lib/itemImport";

// Netlify の関数は既定10秒で打ち切られる。取得だけに絞って短時間で返す。
export const maxDuration = 26;

/**
 * 商品情報の取得のみ（AI生成はしない）。
 * 生成は /api/compose に分けることで、1リクエストの時間を短く保つ。
 */
export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    if (!url?.trim()) {
      return NextResponse.json({ error: "URLを指定してください" }, { status: 400 });
    }
    const product = await fetchItemByUrl(url.trim());
    return NextResponse.json({ product });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
