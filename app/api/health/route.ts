import { NextResponse } from "next/server";
import { usingKV, storeSet, storeGet } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * 保存先が正しく繋がっているかを確認する。
 * デプロイ後に /api/health を開けば、設定漏れがすぐ分かる。
 */
export async function GET() {
  const out: Record<string, unknown> = {
    storage: usingKV ? "redis" : "file",
    hasSecretKey: Boolean(process.env.SHUNJOU_SECRET_KEY),
    // どの変数名で繋がっているか（値は出さない）
    detected: {
      KV_REST_API_URL: Boolean(process.env.KV_REST_API_URL),
      UPSTASH_REDIS_REST_URL: Boolean(process.env.UPSTASH_REDIS_REST_URL),
    },
  };

  // 実際に書き込み・読み出しができるか試す
  try {
    const probe = `health-${Date.now()}`;
    await storeSet("__health", probe);
    const got = await storeGet("__health");
    out.writable = got === probe;
  } catch (e) {
    out.writable = false;
    out.error = (e as Error).message;
  }

  const ok = out.hasSecretKey && out.writable;
  return NextResponse.json({ ok, ...out }, { status: ok ? 200 : 503 });
}
