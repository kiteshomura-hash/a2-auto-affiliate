import { NextResponse } from "next/server";
import { setSlot, clearSlot } from "@/lib/vault";
import { rankingWith } from "@/lib/rakuten";

/**
 * 楽天は OAuth によるユーザーログインが存在しないため、
 * Affiliate ID（必須）と Application ID（任意）を受け取る。
 *
 * Affiliate ID だけならリンク生成に使えるため、その場合は疎通確認なしで保存する。
 * Application ID がある場合のみ Ranking API へ疎通確認する。
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // どの型で届いても文字列に正規化する（undefined / null / 数値でも落ちない）
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const appId = str(body.applicationId);
    const affId = str(body.affiliateId);

    if (!appId && !affId) {
      return NextResponse.json(
        { error: "AFFILIATE ID を入力してください" },
        { status: 400 }
      );
    }

    // Affiliate ID のみ：リンク生成専用として保存（楽天APIは使わない）
    if (!appId) {
      await setSlot("rakuten", { applicationId: "", affiliateId: affId });
      return NextResponse.json({ ok: true, mode: "affiliate-only" });
    }

    // Application ID があるなら疎通確認する
    await rankingWith(appId, "", 1);

    if (affId) {
      try {
        await rankingWith(appId, affId, 1);
      } catch {
        return NextResponse.json(
          {
            error:
              "Application ID は有効ですが、Affiliate ID が正しくありません。Affiliate ID だけで保存すればリンク生成に使えます",
          },
          { status: 400 }
        );
      }
    }

    await setSlot("rakuten", { applicationId: appId, affiliateId: affId });
    return NextResponse.json({ ok: true });
  } catch (e) {
    // どこで落ちたか分かるように出所を添える
    const err = e as Error;
    console.error("[rakuten connect]", err.stack ?? err.message);
    return NextResponse.json(
      { error: `${err.message}（保存処理で発生）` },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  await clearSlot("rakuten");
  return NextResponse.json({ ok: true });
}
