import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { baseUrl, isSecure } from "@/lib/appUrl";
import { newState, authorizeUrl } from "@/lib/threads";

export async function GET() {
  if (!process.env.THREADS_APP_ID) {
    return NextResponse.redirect(
      `${baseUrl()}/connect?error=${encodeURIComponent("THREADS_APP_ID が未設定です")}`
    );
  }
  const state = newState();
  const jar = await cookies();
  jar.set("th_state", state, { httpOnly: true, secure: isSecure(), sameSite: "lax", maxAge: 600, path: "/" });
  return NextResponse.redirect(authorizeUrl(state));
}
