import { NextResponse } from "next/server";
import { clearSlot } from "@/lib/vault";

/** X / Threads の連携解除。保存済みトークンを削除する */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (id !== "x" && id !== "threads") {
    return NextResponse.json({ error: "不正なサービスIDです" }, { status: 400 });
  }
  await clearSlot(id);
  return NextResponse.json({ ok: true });
}
