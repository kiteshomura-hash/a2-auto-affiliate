import crypto from "node:crypto";
import { storeGet, storeSet } from "./store";

/**
 * 投稿履歴と idempotency キーを保持する。
 * ローカルではファイル、Vercel では KV（lib/store.ts が切り替える）。
 * 同一商品×同一プラットフォーム×同日 は二重投稿しない。
 */

const HISTORY_KEY = "history";

export type Entry = {
  id: string;
  idempotencyKey: string;
  time: string; // YYYY.MM.DD HH:mm
  rank: number;
  name: string;
  platform: "x" | "threads";
  remoteId: string;
  url: string;
};

export function idempotencyKey(itemCode: string, platform: string, day = today()): string {
  return crypto.createHash("sha256").update(`${day}|${itemCode}|${platform}`).digest("hex").slice(0, 32);
}

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export async function readHistory(): Promise<Entry[]> {
  try {
    const raw = await storeGet(HISTORY_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Entry[];
  } catch {
    return [];
  }
}

export async function findByKey(key: string): Promise<Entry | undefined> {
  return (await readHistory()).find((e) => e.idempotencyKey === key);
}

export async function append(e: Omit<Entry, "id">): Promise<Entry> {
  const all = await readHistory();
  const entry: Entry = { ...e, id: crypto.randomUUID() };
  all.unshift(entry);
  await storeSet(HISTORY_KEY, JSON.stringify(all.slice(0, 500)));
  return entry;
}
