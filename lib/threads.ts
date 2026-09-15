import crypto from "node:crypto";
import { getVault, setSlot, type ThreadsToken } from "./vault";
import { baseUrl } from "./appUrl";

const AUTH = "https://threads.net/oauth/authorize";
const TOKEN = "https://graph.threads.net/oauth/access_token";
const LONG = "https://graph.threads.net/access_token";
const REFRESH = "https://graph.threads.net/refresh_access_token";
const GRAPH = "https://graph.threads.net/v1.0";
const SCOPES = "threads_basic,threads_content_publish";

function redirectUri(): string {
  return `${baseUrl()}/api/oauth/threads/callback`;
}

export function newState(): string {
  return crypto.randomBytes(16).toString("base64url");
}

export function authorizeUrl(state: string): string {
  const u = new URL(AUTH);
  u.searchParams.set("client_id", process.env.THREADS_APP_ID ?? "");
  u.searchParams.set("redirect_uri", redirectUri());
  u.searchParams.set("scope", SCOPES);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  return u.toString();
}

/** 認可コード → 短期トークン → 60日の長期トークンへ交換 */
export async function exchangeCode(code: string) {
  const short = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.THREADS_APP_ID ?? "",
      client_secret: process.env.THREADS_APP_SECRET ?? "",
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
      code,
    }),
  });
  if (!short.ok) throw new Error(`トークン取得に失敗 (${short.status}): ${(await short.text()).slice(0, 200)}`);
  const s = (await short.json()) as { access_token: string; user_id: string };

  const longUrl = new URL(LONG);
  longUrl.searchParams.set("grant_type", "th_exchange_token");
  longUrl.searchParams.set("client_secret", process.env.THREADS_APP_SECRET ?? "");
  longUrl.searchParams.set("access_token", s.access_token);
  const long = await fetch(longUrl);
  if (!long.ok) throw new Error(`長期トークンへの交換に失敗 (${long.status})`);
  const l = (await long.json()) as { access_token: string; expires_in: number };

  return { accessToken: l.access_token, expiresAt: Date.now() + l.expires_in * 1000, userId: s.user_id };
}

export async function whoami(accessToken: string, userId: string): Promise<string> {
  const u = new URL(`${GRAPH}/${userId}`);
  u.searchParams.set("fields", "username");
  u.searchParams.set("access_token", accessToken);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`ユーザー情報の取得に失敗 (${res.status})`);
  return (await res.json()).username ?? "";
}

/** 長期トークンは期限内なら何度でも更新できる。24日以内に入ったら延長 */
export async function validAccessToken(): Promise<{ token: string; userId: string }> {
  const v = await getVault();
  if (!v.threads) throw new Error("Threadsが未連携です");
  const marginMs = 24 * 24 * 60 * 60 * 1000;
  if (v.threads.expiresAt - Date.now() > marginMs) {
    return { token: v.threads.accessToken, userId: v.threads.userId };
  }
  const u = new URL(REFRESH);
  u.searchParams.set("grant_type", "th_refresh_token");
  u.searchParams.set("access_token", v.threads.accessToken);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`トークン更新に失敗 (${res.status})。再連携が必要です`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  const next: ThreadsToken = {
    accessToken: j.access_token,
    expiresAt: Date.now() + j.expires_in * 1000,
    userId: v.threads.userId,
    username: v.threads.username,
  };
  await setSlot("threads", next);
  return { token: next.accessToken, userId: next.userId };
}

/** Threads は「コンテナ作成 → 公開」の2段階 */
export async function postThread(text: string): Promise<string> {
  const { token, userId } = await validAccessToken();

  const create = new URL(`${GRAPH}/${userId}/threads`);
  create.searchParams.set("media_type", "TEXT");
  create.searchParams.set("text", text);
  create.searchParams.set("access_token", token);
  const c = await fetch(create, { method: "POST" });
  if (!c.ok) throw new Error(`Threadsコンテナ作成に失敗 (${c.status}): ${(await c.text()).slice(0, 200)}`);
  const containerId = (await c.json()).id as string;

  // 公開前の待機はMeta推奨（コンテナの処理完了を待つ）
  await new Promise((r) => setTimeout(r, 3000));

  const pub = new URL(`${GRAPH}/${userId}/threads_publish`);
  pub.searchParams.set("creation_id", containerId);
  pub.searchParams.set("access_token", token);
  const p = await fetch(pub, { method: "POST" });
  if (!p.ok) throw new Error(`Threads公開に失敗 (${p.status}): ${(await p.text()).slice(0, 200)}`);
  return (await p.json()).id ?? "";
}
