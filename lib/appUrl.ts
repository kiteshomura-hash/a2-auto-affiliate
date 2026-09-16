/**
 * アプリのベースURLを解決する。
 * Vercel / Netlify のどちらでも、環境変数から自動で判定する。
 */
export function baseUrl(): string {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, "");

  // Netlify（本番URL）
  if (process.env.URL) return process.env.URL.replace(/\/$/, "");
  // Netlify（デプロイプレビュー等）
  if (process.env.DEPLOY_PRIME_URL) return process.env.DEPLOY_PRIME_URL.replace(/\/$/, "");

  // Vercel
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
