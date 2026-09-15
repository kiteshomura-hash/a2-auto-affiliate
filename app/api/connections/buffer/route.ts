import { NextResponse } from "next/server";
import { setSlot, clearSlot } from "@/lib/vault";
import { verifyBufferKey } from "@/lib/buffer";

/**
 * Buffer は API キー1本のみ。
 * 保存前にチャンネル一覧を取得して疎通確認し、
 * どのSNSが接続済みかを返す。
 */
export async function POST(req: Request) {
  try {
    const { apiKey } = await req.json();
    if (!apiKey || typeof apiKey !== "string") {
      return NextResponse.json({ error: "APIキーを入力してください" }, { status: 400 });
    }
    const channels = await verifyBufferKey(apiKey.trim());
    await setSlot("buffer", { apiKey: apiKey.trim() });
    return NextResponse.json({
      ok: true,
      channels: channels.map((c) => ({ service: c.service, name: c.displayName || c.name })),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE() {
  await clearSlot("buffer");
  return NextResponse.json({ ok: true });
}
