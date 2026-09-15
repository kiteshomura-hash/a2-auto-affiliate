import { NextResponse } from "next/server";
import { getVault } from "@/lib/vault";
import { validAccessToken as xToken } from "@/lib/x";
import { validAccessToken as thToken } from "@/lib/threads";

export const dynamic = "force-dynamic";

/**
 * トークンを期限前に更新する。投稿がない日も失効させないため、
 * launchd / cron から毎日1回叩く想定。
 *   0 4 * * * curl -fsS http://localhost:3000/api/cron/refresh
 */
export async function GET() {
  const v = await getVault();
  const out: Record<string, string> = {};

  if (v.x) {
    try {
      await xToken();
      out.x = "ok";
    } catch (e) {
      out.x = `failed: ${(e as Error).message}`;
    }
  } else out.x = "skipped";

  if (v.threads) {
    try {
      await thToken();
      out.threads = "ok";
    } catch (e) {
      out.threads = `failed: ${(e as Error).message}`;
    }
  } else out.threads = "skipped";

  return NextResponse.json({ refreshed: out, at: new Date().toISOString() });
}
