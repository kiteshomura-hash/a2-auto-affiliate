/**
 * アプリのベースURLを解決する。
 * Vercel では VERCEL_URL が自動で入るため、環境変数の手当てが不要。
 */
export function baseUrl(): string {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/** 本番（https）かどうか。Cookie の secure 属性に使う */
export function isSecure(): boolean {
  return baseUrl().startsWith("https://");
}
