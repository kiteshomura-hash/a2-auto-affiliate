import { NextResponse } from "next/server";

export const maxDuration = 26;

/**
 * 楽天が何を返すかを実測する。
 * UAごとに HTTPステータス・バイト数・商品名が取れたかを記録する。
 * 推測せず、この結果を見て実装を決める。
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const target =
    u.searchParams.get("url") ?? "https://item.rakuten.co.jp/kouragumi/210069/";

  const UAS: Array<[string, string]> = [
    ["twitterbot", "Twitterbot/1.0"],
    ["facebook", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"],
    ["googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["slack", "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"],
    ["line", "facebookexternalhit/1.1;line-poker/1.0"],
    ["discord", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"],
    [
      "iphone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    ],
    ["curl", "curl/8.4.0"],
    ["none", ""],
  ];

  const out: Array<{
    ua: string;
    status: number;
    bytes: number;
    hasTitle: boolean;
    title: string;
  }> = [];

  for (const [label, ua] of UAS) {
    try {
      const res = await fetch(target, {
        cache: "no-store",
        redirect: "follow",
        headers: ua
          ? { "User-Agent": ua, Accept: "text/html", "Accept-Language": "ja" }
          : { Accept: "text/html" },
        signal: AbortSignal.timeout(2500),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      const txt = buf.toString("utf8");
      const m =
        txt.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
        txt.match(/<title[^>]*>([^<]+)<\/title>/i);
      out.push({
        ua: label,
        status: res.status,
        bytes: buf.length,
        hasTitle: Boolean(m),
        title: m ? m[1].slice(0, 45) : "",
      });
    } catch (e) {
      out.push({
        ua: label,
        status: 0,
        bytes: 0,
        hasTitle: false,
        title: `err: ${(e as Error).message.slice(0, 30)}`,
      });
    }
  }

  const winner = out.find((o) => o.hasTitle && o.bytes > 1000);
  return NextResponse.json({ target, winner: winner?.ua ?? null, results: out });
}
