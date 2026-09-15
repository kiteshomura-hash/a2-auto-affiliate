import { NextResponse } from "next/server";
import { getChannels } from "@/lib/buffer";

export const dynamic = "force-dynamic";

/** Bufferに接続済みのチャンネル一覧（連携画面での表示用） */
export async function GET() {
  try {
    const channels = await getChannels();
    return NextResponse.json({
      channels: channels.map((c) => ({
        id: c.id,
        service: c.service,
        name: c.displayName || c.name,
        paused: c.isQueuePaused,
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
