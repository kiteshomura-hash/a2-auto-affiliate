import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { baseUrl, isSecure } from "@/lib/appUrl";
import { pkce, authorizeUrl } from "@/lib/x";

/** 「連携する」→ Xの公式認可画面へリダイレクト。verifier/state は HttpOnly Cookie に退避 */
export async function GET() {
  if (!process.env.X_CLIENT_ID) {
    return NextResponse.redirect(
      `${baseUrl()}/connect?error=${encodeURIComponent("X_CLIENT_ID が未設定です")}`
    );
  }
  const { verifier, challenge, state } = pkce();
  const jar = await cookies();
  const opts = { httpOnly: true, secure: isSecure(), sameSite: "lax" as const, maxAge: 600, path: "/" };
  jar.set("x_verifier", verifier, opts);
  jar.set("x_state", state, opts);
  return NextResponse.redirect(authorizeUrl(challenge, state));
}
