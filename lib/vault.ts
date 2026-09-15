import crypto from "node:crypto";
import { storeGet, storeSet } from "./store";

/**
 * 資格情報を AES-256-GCM で暗号化して保存する。
 * ローカルではファイル、Vercel では KV に保存（lib/store.ts が切り替える）。
 * 平文は一切保存せず、クライアントへは has***() の真偽値しか返さない。
 */

const VAULT_KEY = "vault";

function key(): Buffer {
  const raw = process.env.SHUNJOU_SECRET_KEY;
  if (!raw) throw new Error("SHUNJOU_SECRET_KEY が未設定です (.env.local を確認)");
  // 任意長の文字列を 32 バイト鍵へ正規化
  return crypto.createHash("sha256").update(raw).digest();
}

function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

function open(sealed: string): string {
  const [iv, tag, body] = sealed.split(".");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
}

export type XToken = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  username: string;
};
export type ThreadsToken = {
  accessToken: string;
  expiresAt: number;
  userId: string;
  username: string;
};
export type Vault = {
  rakuten?: { applicationId: string; affiliateId: string };
  openai?: { apiKey: string };
  gemini?: { apiKey: string };
  buffer?: { apiKey: string };
  x?: XToken;
  threads?: ThreadsToken;
};

async function readAll(): Promise<Vault> {
  try {
    const sealed = await storeGet(VAULT_KEY);
    if (!sealed) return {};
    return JSON.parse(open(sealed)) as Vault;
  } catch {
    return {};
  }
}

async function writeAll(v: Vault): Promise<void> {
  await storeSet(VAULT_KEY, seal(JSON.stringify(v)));
}

export async function getVault(): Promise<Vault> {
  return readAll();
}

export async function setSlot<K extends keyof Vault>(k: K, v: Vault[K]): Promise<void> {
  const all = await readAll();
  all[k] = v;
  await writeAll(all);
}

export async function clearSlot(k: keyof Vault): Promise<void> {
  const all = await readAll();
  delete all[k];
  await writeAll(all);
}

/** 画面表示用。値そのものは絶対に含めない */
export async function connectionStatus() {
  const v = await readAll();
  return {
    rakuten: Boolean(v.rakuten?.applicationId || v.rakuten?.affiliateId),
    openai: Boolean(v.openai?.apiKey),
    gemini: Boolean(v.gemini?.apiKey),
    buffer: Boolean(v.buffer?.apiKey),
    x: Boolean(v.x?.accessToken),
    threads: Boolean(v.threads?.accessToken),
    xUsername: v.x?.username ?? null,
    threadsUsername: v.threads?.username ?? null,
  };
}
