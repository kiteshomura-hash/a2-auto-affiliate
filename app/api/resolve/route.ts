import { NextResponse } from "next/server";
import { isAffiliateLink, parseItemUrl } from "@/lib/itemImport";

export const maxDuration = 26;

/**
 * リンクを解決して商品ページのHTMLを返す。
 *
 * 実測（/api/probe）の結果、楽天が通すのは LINE のクローラー UA のみ。
 * 他のUA（Twitterbot / Googlebot / ブラウザ）は応答しない。
 */
const UA_LINE = "facebookexternalhit/1.1;line-poker/1.0";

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
        const r = await fetch(cur, {
          method: "HEAD",
          redirect: "manual",
          headers: { "User-Agent": UA_LINE },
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
          { error: `商品ページに到達できませんでした（${cur.slice(0, 45)}）` },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json({ error: "楽天のリンクを貼ってください" }, { status: 400 });
    }

    const pageUrl = `https://item.rakuten.co.jp/${shopCode}/${itemId}/`;

    // --- 2) HTMLを取得（LINE の UA のみ・10秒まで待つ）---
    const res = await fetch(pageUrl, {
      cache: "no-store",
      redirect: "follow",
      headers: {
        "User-Agent": UA_LINE,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "ja",
      },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);

    if (!res || !res.ok) {
      return NextResponse.json(
        { error: `楽天が応答しませんでした（HTTP ${res?.status ?? 0}）` },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) {
      return NextResponse.json(
        { error: `楽天が空の応答を返しました（${buf.length}バイト）` },
        { status: 400 }
      );
    }

    // --- 3) 文字コードを判定してデコード（楽天は EUC-JP が多い）---
    const head = buf.subarray(0, 3000).toString("latin1");
    let cs = (
      /charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1] ??
      /charset=["']?([\w-]+)/i.exec(head)?.[1] ??
      "euc-jp"
    ).toLowerCase();
    if (cs === "shift_jis" || cs === "sjis" || cs === "x-sjis") cs = "shift-jis";
    if (cs === "euc_jp" || cs === "eucjp") cs = "euc-jp";

    let html = "";
    // 宣言された文字コードで試し、文字化けしていたら他も試す
    for (const enc of [cs, "euc-jp", "shift-jis", "utf-8"]) {
      try {
        const t = new TextDecoder(enc, { fatal: false }).decode(buf);
        // 置換文字(U+FFFD)が多すぎる場合は失敗とみなす
        const bad = (t.match(/\uFFFD/g) ?? []).length;
        if (bad < 20) {
          html = t;
          break;
        }
        if (!html) html = t; // 最後の手段として保持
      } catch {
        /* 次の候補へ */
      }
    }

    if (!html) html = buf.toString("utf8");

    return NextResponse.json({
      pageUrl,
      postUrl: input,
      html: html.slice(0, 250000),
      charset: cs,
      ms: Date.now() - started,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
