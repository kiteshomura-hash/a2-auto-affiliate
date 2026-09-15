import { getVault } from "./vault";

/**
 * Buffer GraphQL API 経由の投稿。
 * X の有料プラン（Basic $200/月）と Meta のアプリ審査を回避できる。
 * 認証は Settings → API で発行する API キー1本（buf_...）のみ。
 */

const ENDPOINT = "https://api.buffer.com";

async function gql<T>(query: string, apiKey?: string): Promise<T> {
  const key = apiKey ?? (await getVault()).buffer?.apiKey;
  if (!key) throw new Error("Bufferが未連携です");

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query }),
    cache: "no-store",
  }).catch((e) => {
    throw new Error(`Bufferに接続できません: ${e.message}`);
  });

  if (res.status === 401) throw new Error("APIキーが正しくありません");
  if (!res.ok) throw new Error(`Bufferエラー (${res.status}): ${(await res.text()).slice(0, 200)}`);

  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) throw new Error(`Buffer: ${json.errors[0].message}`);
  if (!json.data) throw new Error("Bufferから応答がありません");
  return json.data;
}

export type Channel = {
  id: string;
  name: string;
  displayName: string;
  service: string; // "twitter" | "threads" | "instagram" ...
  isQueuePaused: boolean;
};

export async function getOrganizationId(apiKey?: string): Promise<string> {
  // organizations は Query 直下ではなく account 配下にある
  const d = await gql<{ account: { organizations: Array<{ id: string; name?: string }> } }>(
    `query { account { organizations { id name } } }`,
    apiKey
  );
  const first = d.account?.organizations?.[0];
  if (!first) throw new Error("Bufferに組織が見つかりません");
  return first.id;
}

export async function getChannels(apiKey?: string): Promise<Channel[]> {
  const orgId = await getOrganizationId(apiKey);
  const d = await gql<{ channels: Channel[] }>(
    `query { channels(input: { organizationId: "${orgId}" }) {
      id name displayName service isQueuePaused
    } }`,
    apiKey
  );
  return d.channels ?? [];
}

/** X / Threads のチャンネルIDを引く。service 名で判定する */
export async function resolveChannel(platform: "x" | "threads"): Promise<Channel> {
  const channels = await getChannels();
  const want = platform === "x" ? ["twitter", "x"] : ["threads"];
  const hit = channels.find((c) => want.includes(c.service.toLowerCase()));
  if (!hit) {
    const have = channels.map((c) => c.service).join(", ") || "なし";
    throw new Error(
      `Bufferに${platform === "x" ? "X" : "Threads"}のチャンネルがありません（接続済み: ${have}）`
    );
  }
  return hit;
}

/** GraphQL 文字列リテラルへの埋め込みを安全にする */
function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "");
}

/**
 * 即時投稿。mode: shareNow で予約キューを介さず送信する。
 * 戻り値は Buffer 上の post id。
 */
export async function createPost(channelId: string, text: string): Promise<string> {
  const d = await gql<{
    createPost: { post?: { id: string }; message?: string };
  }>(
    `mutation {
      createPost(input: {
        text: "${esc(text)}",
        channelId: "${channelId}",
        schedulingType: automatic,
        mode: shareNow
      }) {
        ... on PostActionSuccess { post { id text } }
        ... on MutationError { message }
      }
    }`
  );
  if (d.createPost?.message) throw new Error(`Buffer: ${d.createPost.message}`);
  const id = d.createPost?.post?.id;
  if (!id) throw new Error("投稿IDが取得できませんでした");
  return id;
}

/** キューに追加（時間はBufferのスケジュールに従う） */
export async function queuePost(channelId: string, text: string): Promise<string> {
  const d = await gql<{ createPost: { post?: { id: string }; message?: string } }>(
    `mutation {
      createPost(input: {
        text: "${esc(text)}",
        channelId: "${channelId}",
        schedulingType: automatic,
        mode: addToQueue
      }) {
        ... on PostActionSuccess { post { id text } }
        ... on MutationError { message }
      }
    }`
  );
  if (d.createPost?.message) throw new Error(`Buffer: ${d.createPost.message}`);
  const id = d.createPost?.post?.id;
  if (!id) throw new Error("投稿IDが取得できませんでした");
  return id;
}

/** APIキーの疎通確認。成功したら接続済みチャンネル一覧を返す */
export async function verifyBufferKey(apiKey: string): Promise<Channel[]> {
  return getChannels(apiKey);
}
