/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // .data/ に暗号化した資格情報と履歴を置くため、外部DBは不要
  //
  // iPhone など LAN 内の端末から使うため、START.command は
  // `next start`（本番モード）で起動する。開発サーバー（next dev）は
  // LAN 経由のアクセスを 403 で弾くため、iPhone では CSS/JS が読めない。
};
export default nextConfig;
