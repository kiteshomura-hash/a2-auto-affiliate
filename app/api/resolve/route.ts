import { NextResponse } from "next/server";
import { isAffiliateLink, parseItemUrl } from "@/lib/itemImport";

export const maxDuration = 26;

/** 楽天のブロックを避けるための取得先候補を作る */
function candidates(shopCode: string, itemId: string) {
  const page = `https://item.rakuten.co.jp/${shopCode}/${itemId}/`;
  return [
    // 1) スマホ向けの軽量ページ（PC版より制限が緩い）
    { url: `https://item.rakuten.co.jp/${shopCode}/${itemId}/?force_site=sp`, kind: "html" },
    // 2) 商品ページの構造化データを返す内部エンドポイント
    { url: `https://item.rakuten.co.jp/${shopCode}/${itemId}/?l-id=json`, kind: "html" },
    // 3) ショップの商品一覧（該当商品だけ含む）
    { url: `https://search.rakuten.co.jp/search/mall/${encodeURIComponent(itemId)}/`, kind: "html" },
    // 4) 商品ページをそのまま
    { url: page, kind: "html" },
  ];
}

const UA_LIST = [
  // スマホ Safari
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  // Googlebot（楽天はSEOのため通す必要がある）
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  // Twitterbot（OGP取得用。楽天はSNS共有のため通す）
  "Twitterbot/1.0",
  // Facebook のクローラー
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
];

/**
 * 商品情報を取得する。
 * 楽天のブロックを避けるため、複数のUA×複数のURLを短時間で試す。
 * SNS のクローラー系UAは、楽天がOGP配信のために通す必要があるため有望。
 */
export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    const input = (url ?? "").trim();
    if (!input) return NextResponse.json({ error: "URLがありません" }, { status: 400 });

    // 1) 商品ページURLを特定する
    let shopCode = "";
    let itemId = "";
    let postUrl = input;

    const direct = parseItemUrl(input);
    if (direct) {
      shopCode = direct.shopCode;
      itemId = direct.itemId;
    } else if (isAffiliateLink(input)) {
      let cur = input;
      for (let hop = 0; hop < 5; hop++) {
        const r = await fetch(cur, {
          method: "HEAD",
          redirect: "manual",
          headers: { "User-Agent": UA_LIST[0] },
          signal: AbortSignal.timeout(5000),
        }).catch(() => null);
        const loc = r?.headers.get("location");
        if (!loc) break;
        cur = loc.startsWith("http") ? loc : new URL(loc, cur).toString();
        const hit = parseItemUrl(cur);
        if (hit) {
          shopCode = hit.shopCode;
          itemId = hit.itemId;
          break;
        }
      }
      if (!shopCode) {
        return NextResponse.json(
          { error: `商品ページに到達できませんでした（${cur.slice(0, 50)}）` },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json({ error: "楽天のリンクを貼ってください" }, { status: 400 });
    }

    // 2) UA × URL の組み合わせを試す
    const tries: Array<{ url: string; ua: string }> = [];
    for (const ua of UA_LIST) {
      for (const c of candidates(shopCode, itemId)) {
        tries.push({ url: c.url, ua });
      }
    }

    let html = "";
    let usedUA = "";
    for (const t of tries.slice(0, 8)) {
      const res = await fetch(t.url, {
        cache: "no-store",
        redirect: "follow",
        headers: {
          "User-Agent": t.ua,
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          "Accept-Language": "ja-JP,ja;q=0.9",
        },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);
      if (!res || !res.ok) continue;

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) continue;

      const head = buf.subarray(0, 3000).toString("latin1");
      const ctype = res.headers.get("content-type") ?? "";
      let cs = (
        /charset=["']?([\w-]+)/i.exec(ctype)?.[1] ??
        /charset=["']?([\w-]+)/i.exec(head)?.[1] ??
        "utf-8"
      ).toLowerCase();
      if (cs === "shift_jis" || cs === "sjis") cs = "shift-jis";
      if (cs === "euc_jp") cs = "euc-jp";

      let text: string;
      try {
        text = new TextDecoder(cs).decode(buf);
      } catch {
        text = buf.toString("utf8");
      }
      // 商品名が取れるかで判定する
      if (/og:title|<title/i.test(text)) {
        html = text;
        usedUA = t.ua.slice(0, 24);
        break;
      }
    }

    if (!html) {
      return NextResponse.json(
        { error: `楽天が情報を返しませんでした（${tries.length}通り試行）` },
        { status: 400 }
      );
    }

    return NextResponse.json({
      pageUrl: `https://item.rakuten.co.jp/${shopCode}/${itemId}/`,
      postUrl,
      html: html.slice(0, 300000),
      via: usedUA,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
