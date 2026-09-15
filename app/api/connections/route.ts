import { NextResponse } from "next/server";
import { connectionStatus } from "@/lib/vault";

export const dynamic = "force-dynamic";

/** 4サービスの接続状態のみを返す。資格情報の値は絶対に返さない */
export async function GET() {
  try {
    return NextResponse.json(await connectionStatus());
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
