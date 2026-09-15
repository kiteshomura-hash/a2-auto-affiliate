import { NextResponse } from "next/server";
import { setSlot, clearSlot } from "@/lib/vault";
import { verifyOpenAIKey } from "@/lib/generate";

/** APIキー1項目を受け取り、models 取得で疎通確認してから暗号化保存する */
export async function POST(req: Request) {
  try {
    const { apiKey } = await req.json();
    if (!apiKey || typeof apiKey !== "string") {
      return NextResponse.json({ error: "APIキーを入力してください" }, { status: 400 });
    }
    await verifyOpenAIKey(apiKey.trim());
    await setSlot("openai", { apiKey: apiKey.trim() });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE() {
  await clearSlot("openai");
  return NextResponse.json({ ok: true });
}
