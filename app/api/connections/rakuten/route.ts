import { NextResponse } from "next/server";
import { setSlot, clearSlot } from "@/lib/vault";
import { rankingWith } from "@/lib/rakuten";

/**
 * 楽天は OAuth によるユーザーログインが存在しないため、
 * Application ID / Affiliate ID の2項目を受け取り、
 * その場で Ranking API へ1回だけ疎通確認してから暗号化保存する。
 */
export async function POST(req: Request) {
  try {
    const { applicationId, affiliateId } = await req.json();
    const hasApp = typeof applicationId === "string" && applicationId.trim();
    const hasAff = typeof affiliateId === "string" && affiliateId.trim();
    if (!hasApp && !hasAff) {
      return NextResponse.json(
        { error: "Application ID または Affiliate ID を入力してください" },
        { status: 400 }
      );
    }

    // 疎通確認（保存前に必ず実行）
    // Affiliate ID が不正だと Application ID が正しくても 400 になるため、
    // まず Application ID 単体で確認し、その後 Affiliate ID を検証する。
    // ※ 未入力の項目は undefined で届くので、必ず既定値を挟む
    const appId = (applicationId ?? "").trim();
    const affId = (affiliateId ?? "").trim();

    // Application ID が空でも Affiliate ID だけの保存を許す（商品URL取り込み用）
    if (!appId && affId) {
      await setSlot("rakuten", { applicationId: "", affiliateId: affId });
      return NextResponse.json({ ok: true, mode: "affiliate-only" });
    }

    await rankingWith(appId, "", 1);

    if (affId) {
      try {
        await rankingWith(appId, affId, 1);
      } catch {
        return NextResponse.json(
          {
            error:
              "Application ID は有効ですが、Affiliate ID が正しくありません。空欄のまま保存すればアフィリエイトなしで利用できます",
          },
          { status: 400 }
        );
      }
    }

    await setSlot("rakuten", { applicationId: appId, affiliateId: affId });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE() {
  await clearSlot("rakuten");
  return NextResponse.json({ ok: true });
}
