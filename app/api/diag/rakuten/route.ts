import { NextResponse } from "next/server";

export const maxDuration = 26;

/**
 * 楽天APIの疎通を確認する（診断用）。
 * pk_ キーが有効化されているかを本番環境から検証する。
 */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!key) return NextResponse.json({ error: "?key= を付けてください" }, { status: 400 });

  const out: Array<{ how: string; status: number; body: string }> = [];
  const ITEM = "kouragumi:210069";

  async function go(how: string, url: string, headers: Record<string, string> = {}) {
    try {
      const r = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      out.push({ how, status: r.status, body: (await r.text()).slice(0, 160) });
    } catch (e) {
      out.push({ how, status: 0, body: `fail: ${(e as Error).message}` });
    }
  }

  const B = "https://app.rakuten.co.jp/services/api/IchibaItem/Search/20220601";
  await go("applicationId", `${B}?applicationId=${encodeURIComponent(key)}&itemCode=${ITEM}&format=json`);
  await go("accessKey", `${B}?accessKey=${encodeURIComponent(key)}&itemCode=${ITEM}&format=json`);
  await go("Bearer", `${B}?itemCode=${ITEM}&format=json`, { Authorization: `Bearer ${key}` });

  return NextResponse.json({ results: out });
}
