import { NextResponse } from "next/server";
import { isAffiliateLink, parseItemUrl } from "@/lib/itemImport";

export const maxDuration = 26;

/**
 * リンクを解決して商品ページのHTMLを返す。
 *
 * 時間切れ(502)を防ぐため、試行は2回だけ・各3秒で打ち切る。
 * Twitterbot は楽天が共有カード配信のために通す必要があるので最優先。
 */
export async function POST(req: Request) {
  const started = Date.now();
  try {
    const { url } = (await req.json()) as { url?: string };
    const input = (url ?? "").trim();
    if (!input) return NextResponse.json({ error: "URLがありません" }, { status: 400 });

    // --- 1) 商品ページURLを特定 ---
    let shopCode = "";
    let itemId = "";

    const direct = parseItemUrl(input);
    if (direct) {
      shopCode = direct.shopCode;
      itemId = direct.itemId;
    } else if (isAffiliateLink(input)) {
      let cur = input;
      for (let hop = 0; hop < 4; hop++) {
        if (Date.now() - started > 10000) break;
        const r = await fetch(cur, {
          method: "HEAD",
          redirect: "manual",
          headers: { "User-Agent": "Twitterbot/1.0" },
          signal: AbortSignal.timeout(3000),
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
          { error: `商品ページに到達できませんでした（${cur.slice(0, 45)}）` },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json({ error: "楽天のリンクを貼ってください" }, { status: 400 });
    }

    const pageUrl = `https://item.rakuten.co.jp/${shopCode}/${itemId}/`;

    // --- 2) HTMLを取得（2回だけ試す）---
    const tries = [
      { ua: "Twitterbot/1.0", label: "twitterbot" },
      {
        ua: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        label: "facebook",
      },
    ];

    let html = "";
    let via = "";
    let lastStatus = 0;
    let lastLen = 0;

    for (const t of tries) {
      if (Date.now() - started > 18000) break;

      const res = await fetch(pageUrl, {
        cache: "no-store",
        redirect: "follow",
        headers: {
          "User-Agent": t.ua,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "ja",
        },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);

      if (!res) continue;
      lastStatus = res.status;
      if (!res.ok) continue;

      const buf = Buffer.from(await res.arrayBuffer());
      lastLen = buf.length;
      if (buf.length < 1000) continue;

      const head = buf.subarray(0, 2000).toString("latin1");
      let cs = (
        /charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1] ??
        /charset=["']?([\w-]+)/i.exec(head)?.[1] ??
        "utf-8"
      ).toLowerCase();
      if (cs === "shift_jis" || cs === "sjis") cs = "shift-jis";
      if (cs === "euc_jp") cs = "euc-jp";

      try {
        html = new TextDecoder(cs).decode(buf);
      } catch {
        html = buf.toString("utf8");
      }
      via = t.label;
      break;
    }

    if (!html) {
      return NextResponse.json(
        {
          error: `楽天が情報を返しませんでした（HTTP ${lastStatus} / ${lastLen}バイト）`,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      pageUrl,
      postUrl: input,
      html: html.slice(0, 200000),
      via,
      ms: Date.now() - started,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
