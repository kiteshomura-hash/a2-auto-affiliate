import { NextResponse } from "next/server";
import { setSlot, clearSlot } from "@/lib/vault";
import { verifyGeminiKey } from "@/lib/generate";

/** Gemini（無料枠あり）のAPIキー。保存前にモデル一覧取得で疎通確認する */
export async function POST(req: Request) {
  try {
    const { apiKey } = await req.json();
    if (!apiKey || typeof apiKey !== "string") {
      return NextResponse.json({ error: "APIキーを入力してください" }, { status: 400 });
    }
    await verifyGeminiKey(apiKey.trim());
    await setSlot("gemini", { apiKey: apiKey.trim() });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE() {
  await clearSlot("gemini");
  return NextResponse.json({ ok: true });
}
