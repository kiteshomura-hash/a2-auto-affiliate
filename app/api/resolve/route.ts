import { NextResponse } from "next/server";
import { isAffiliateLink, parseItemUrl } from "@/lib/itemImport";

export const maxDuration = 26;

/**
 * アフィリエイト短縮リンクから、商品ページのURLだけを返す。
 * （サーバーからのリダイレクト追跡は成功するため、ここはサーバーで行う）
 * 商品情報の取得はブラウザ側で行う。
 */
export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    const input = (url ?? "").trim();
    if (!input) return NextResponse.json({ error: "URLがありません" }, { status: 400 });

    // 素の商品URLならそのまま返す
    const direct = parseItemUrl(input);
    if (direct) {
      return NextResponse.json({
        pageUrl: `https://item.rakuten.co.jp/${direct.shopCode}/${direct.itemId}/`,
        postUrl: input,
      });
    }

    if (!isAffiliateLink(input)) {
      return NextResponse.json(
        { error: "楽天アフィリエイトのリンクを貼ってください" },
        { status: 400 }
      );
    }

    // リダイレクトを辿って商品ページを特定する
    let cur = input;
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(cur, {
        method: "HEAD",
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
        },
        signal: AbortSignal.timeout(6000),
      }).catch(() => null);

      const loc = r?.headers.get("location");
      if (loc) {
        cur = loc.startsWith("http") ? loc : new URL(loc, cur).toString();
        const hit = parseItemUrl(cur);
        if (hit) {
          return NextResponse.json({
            pageUrl: `https://item.rakuten.co.jp/${hit.shopCode}/${hit.itemId}/`,
            postUrl: input, // 投稿には元のアフィリエイトリンクを使う
          });
        }
        continue;
      }
      break;
    }

    return NextResponse.json(
      { error: `商品ページに到達できませんでした（${cur.slice(0, 60)}）` },
      { status: 400 }
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
