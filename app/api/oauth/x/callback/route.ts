import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { baseUrl, isSecure } from "@/lib/appUrl";
import { exchangeCode, whoami } from "@/lib/x";
import { setSlot } from "@/lib/vault";

const base = baseUrl;
const fail = (m: string) => NextResponse.redirect(`${base()}/connect?error=${encodeURIComponent(m)}`);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return fail("Xの認可がキャンセルされました");
  if (!code || !state) return fail("認可コードが取得できませんでした");

  const jar = await cookies();
  const verifier = jar.get("x_verifier")?.value;
  if (state !== jar.get("x_state")?.value) return fail("state が一致しません（CSRF検証失敗）");
  if (!verifier) return fail("セッションが期限切れです。もう一度お試しください");

  try {
    const t = await exchangeCode(code, verifier);
    const me = await whoami(t.access_token);

    // 指定アカウント以外は保存・投稿をブロックする
    const allowed = process.env.X_ALLOWED_USERNAME;
    if (allowed && me.username.toLowerCase() !== allowed.toLowerCase()) {
      return fail(`@${me.username} では連携できません。@${allowed} でログインしてください`);
    }

    await setSlot("x", {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: Date.now() + t.expires_in * 1000,
      username: me.username,
    });
    jar.delete("x_verifier");
    jar.delete("x_state");
    return NextResponse.redirect(`${base()}/connect?connected=x`);
  } catch (e) {
    return fail((e as Error).message);
  }
}
