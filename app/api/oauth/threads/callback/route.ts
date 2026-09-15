import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { baseUrl, isSecure } from "@/lib/appUrl";
import { exchangeCode, whoami } from "@/lib/threads";
import { setSlot } from "@/lib/vault";

const base = baseUrl;
const fail = (m: string) => NextResponse.redirect(`${base()}/connect?error=${encodeURIComponent(m)}`);

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return fail("Threadsの認可がキャンセルされました");
  if (!code || !state) return fail("認可コードが取得できませんでした");

  const jar = await cookies();
  if (state !== jar.get("th_state")?.value) return fail("state が一致しません（CSRF検証失敗）");

  try {
    const t = await exchangeCode(code);
    const username = await whoami(t.accessToken, t.userId);

    const allowed = process.env.THREADS_ALLOWED_USERNAME;
    if (allowed && username && username.toLowerCase() !== allowed.toLowerCase()) {
      return fail(`@${username} では連携できません。@${allowed} でログインしてください`);
    }

    await setSlot("threads", { ...t, username });
    jar.delete("th_state");
    return NextResponse.redirect(`${base()}/connect?connected=threads`);
  } catch (e) {
    return fail((e as Error).message);
  }
}
