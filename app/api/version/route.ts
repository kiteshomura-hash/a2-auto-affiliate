import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * デプロイされているコードのバージョンを返す。
 * ブラウザのキャッシュか、未反映かを切り分けるために使う。
 */
export async function GET() {
  return NextResponse.json({
    build: "2026-09-16-rakuten-fix-4",
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ?? "local",
    message: process.env.VERCEL_GIT_COMMIT_MESSAGE?.slice(0, 80) ?? "-",
    deployedAt: process.env.VERCEL_DEPLOYMENT_ID ? "vercel" : "local",
  });
}
