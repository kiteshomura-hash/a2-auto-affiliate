import crypto from "node:crypto";
import { getVault, setSlot, type XToken } from "./vault";
import { baseUrl } from "./appUrl";

const AUTH = "https://x.com/i/oauth2/authorize";
const TOKEN = "https://api.x.com/2/oauth2/token";
const ME = "https://api.x.com/2/users/me";
const TWEETS = "https://api.x.com/2/tweets";
const SCOPES = "tweet.read tweet.write users.read offline.access";

function basic(): string {
  const id = process.env.X_CLIENT_ID ?? "";
  const sec = process.env.X_CLIENT_SECRET ?? "";
  return Buffer.from(`${id}:${sec}`).toString("base64");
}
function redirectUri(): string {
  return `${baseUrl()}/api/oauth/x/callback`;
}

/** PKCE の verifier / challenge を生成 */
export function pkce() {
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(16).toString("base64url");
  return { verifier, challenge, state };
}

export function authorizeUrl(challenge: string, state: string): string {
  const u = new URL(AUTH);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", process.env.X_CLIENT_ID ?? "");
  u.searchParams.set("redirect_uri", redirectUri());
  u.searchParams.set("scope", SCOPES);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

/** 認可コードをトークンに交換 */
export async function exchangeCode(code: string, verifier: string) {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`トークン取得に失敗 (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}

export async function whoami(accessToken: string): Promise<{ id: string; username: string }> {
  const res = await fetch(ME, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`ユーザー情報の取得に失敗 (${res.status})`);
  const j = await res.json();
  return { id: j.data.id, username: j.data.username };
}

/**
 * 有効なアクセストークンを返す。期限が近ければ自動更新する。
 * 投稿がない日も /api/cron/refresh から呼ばれるため失効しない。
 */
export async function validAccessToken(): Promise<string> {
  const v = await getVault();
  if (!v.x) throw new Error("Xが未連携です");
  const marginMs = 5 * 60 * 1000;
  if (v.x.expiresAt - Date.now() > marginMs) return v.x.accessToken;

  const res = await fetch(TOKEN, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: v.x.refreshToken,
    }),
  });
  if (!res.ok) throw new Error(`トークン更新に失敗 (${res.status})。再連携が必要です`);
  const j = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  const next: XToken = {
    accessToken: j.access_token,
    refreshToken: j.refresh_token ?? v.x.refreshToken,
    expiresAt: Date.now() + j.expires_in * 1000,
    username: v.x.username,
  };
  await setSlot("x", next);
  return next.accessToken;
}

export async function postTweet(text: string): Promise<string> {
  const token = await validAccessToken();
  const res = await fetch(TWEETS, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    if (res.status === 403) {
      throw new Error("Xへの投稿が拒否されました。Basicプラン以上の契約が必要です");
    }
    throw new Error(`X投稿に失敗 (${res.status}): ${t.slice(0, 200)}`);
  }
  const j = await res.json();
  return j.data?.id ?? "";
}
