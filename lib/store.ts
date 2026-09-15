/**
 * ストレージ層。ローカルではファイル、Vercel では Redis を使う。
 *
 * Vercel はファイルシステムへの書き込みができない（読み取り専用）ため、
 * Upstash Redis の REST API を使う。環境変数名は接続方法によって
 * 2通りあるので両方に対応する:
 *   - Vercel KV 統合      : KV_REST_API_URL / KV_REST_API_TOKEN
 *   - Upstash 直接統合    : UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 *
 * SDK（@upstash/redis）は使わない。REST を直接叩くため依存を増やさない。
 */

const KV_URL = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

export const usingKV = Boolean(KV_URL && KV_TOKEN);

/* ---------- Vercel KV (Upstash REST) ---------- */

async function kvCommand<T>(cmd: unknown[]): Promise<T> {
  const res = await fetch(KV_URL!, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`ストレージエラー (${res.status}): ${(await res.text()).slice(0, 160)}`);
  }
  const j = (await res.json()) as { result?: T; error?: string };
  if (j.error) throw new Error(`ストレージエラー: ${j.error}`);
  return j.result as T;
}

/* ---------- ローカルファイル ---------- */

async function fileRead(key: string): Promise<string | null> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  try {
    return await readFile(join(process.cwd(), ".data", `${key}.json`), "utf8");
  } catch {
    return null;
  }
}

async function fileWrite(key: string, value: string): Promise<void> {
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const dir = join(process.cwd(), ".data");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${key}.json`), value, { mode: 0o600 });
}

async function fileDelete(key: string): Promise<void> {
  const { unlink } = await import("node:fs/promises");
  const { join } = await import("node:path");
  try {
    await unlink(join(process.cwd(), ".data", `${key}.json`));
  } catch {
    /* 無ければ何もしない */
  }
}

/* ---------- 公開インターフェース ---------- */

export async function storeGet(key: string): Promise<string | null> {
  if (usingKV) return (await kvCommand<string | null>(["GET", key])) ?? null;
  return fileRead(key);
}

export async function storeSet(key: string, value: string): Promise<void> {
  if (usingKV) {
    await kvCommand(["SET", key, value]);
    return;
  }
  try {
    await fileWrite(key, value);
  } catch (e) {
    // Vercel などファイルシステムが読み取り専用の環境で KV 未接続だとここに来る
    const msg = (e as Error).message;
    if (/EROFS|EACCES|read-only/i.test(msg)) {
      throw new Error(
        "保存先が未設定です。Vercel の Storage タブで Upstash for Redis を作成し、プロジェクトに接続してください"
      );
    }
    throw e;
  }
}

export async function storeDel(key: string): Promise<void> {
  if (usingKV) {
    await kvCommand(["DEL", key]);
    return;
  }
  await fileDelete(key);
}
