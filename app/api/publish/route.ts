import { NextResponse } from "next/server";
import { getVault } from "@/lib/vault";
import { postTweet } from "@/lib/x";
import { postThread } from "@/lib/threads";
import { resolveChannel, createPost } from "@/lib/buffer";
import { append, findByKey, idempotencyKey, stamp } from "@/lib/history";

export const maxDuration = 120;

type Req = {
  itemCode: string;
  rank: number;
  name: string;
  platforms: Array<"x" | "threads">;
  texts: { x?: string; threads?: string };
};

/**
 * 投稿経路は自動で選ぶ:
 *   1. Buffer が連携済みなら Buffer 経由（Xの有料プラン不要）
 *   2. なければ X / Threads の直接API
 * 同一商品×同一プラットフォーム×同日 は idempotency キーで二重投稿を防ぐ。
 */
export async function POST(req: Request) {
  let body: Req;
  try {
    body = (await req.json()) as Req;
  } catch {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }

  const vault = await getVault();
  const useBuffer = Boolean(vault.buffer?.apiKey);

  const results: Array<{
    platform: "x" | "threads";
    status: "posted" | "duplicate" | "error";
    via?: "buffer" | "direct";
    url?: string;
    message?: string;
  }> = [];

  for (const platform of body.platforms) {
    const key = idempotencyKey(body.itemCode, platform);
    const existing = await findByKey(key);
    if (existing) {
      results.push({ platform, status: "duplicate", url: existing.url, message: "本日すでに投稿済みです" });
      continue;
    }

    const text = body.texts[platform];
    if (!text?.trim()) {
      results.push({ platform, status: "error", message: "投稿文が空です" });
      continue;
    }

    try {
      let remoteId = "";
      let url = "";
      let via: "buffer" | "direct";

      if (useBuffer) {
        via = "buffer";
        const ch = await resolveChannel(platform);
        remoteId = await createPost(ch.id, text);
        url = `https://publish.buffer.com/`;
      } else {
        via = "direct";
        if (platform === "x") {
          remoteId = await postTweet(text);
          url = `https://x.com/i/web/status/${remoteId}`;
        } else {
          remoteId = await postThread(text);
          url = `https://www.threads.net/t/${remoteId}`;
        }
      }

      await append({
        idempotencyKey: key,
        time: stamp(),
        rank: body.rank,
        name: body.name,
        platform,
        remoteId,
        url,
      });
      results.push({ platform, status: "posted", via, url });
    } catch (e) {
      results.push({ platform, status: "error", message: (e as Error).message });
    }
  }

  return NextResponse.json({ results, via: useBuffer ? "buffer" : "direct" });
}
