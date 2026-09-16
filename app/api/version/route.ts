import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * デプロイされているコードのバージョンを返す。
 * ブラウザのキャッシュか、未反映かを切り分けるために使う。
 */
export async function GET() {
  const host = process.env.NETLIFY
    ? "netlify"
    : process.env.VERCEL
      ? "vercel"
      : "local";

  return NextResponse.json(
    {
      build: "2026-09-16-v9-manual-fallback",
      host,
      commit:
        process.env.COMMIT_REF?.slice(0, 8) ??
        process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ??
        "local",
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
