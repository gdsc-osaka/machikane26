import type { NextConfig } from "next";
import path from "node:path";

/**
 * 実機確認のため、同一LAN内の端末から dev サーバーを開けるようにする。
 *
 * IPは開発機ごとに違うので、`.env.local` に自分のIPを書く:
 *   NEXT_DEV_ORIGINS=192.168.0.2
 * 複数指定するときはカンマ区切り。未設定なら localhost のみ（既定の動作）。
 * 開発時のみ有効な設定で、本番ビルドには影響しない。
 */
const allowedDevOrigins = (process.env.NEXT_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

/**
 * next dev から別ポートの Game Server（wrangler dev）につなぐとき、参加登録の HTTP（/api/auth/participant/...）、
 * スタッフのログイン（/api/auth/staff/...）、スタッフの運用 API（/api/admin/...）、予約（/api/reserve/...）を
 * Server へ中継する。WebSocket の URL（NEXT_PUBLIC_GAME_SERVER_WS_URL）が絶対 URL のときだけ有効。
 *
 * 同じ origin（localhost:3000）で Set-Cookie を受け取るので、Cookie は localhost に付き、
 * ポートの違う ws://localhost:8787/ws にも届く（Cookie はポートで分かれない）。
 * 本番は Web と Server が同じ Worker なので中継しない（cloudflare/router.ts が Server へ振り分ける）。
 * /api/auth/ のほかのパスは中継しない。
 */
function gameServerHttpOrigin(): string | null {
  const ws = process.env.NEXT_PUBLIC_GAME_SERVER_WS_URL ?? process.env.NEXT_PUBLIC_GAME_SERVER_URL;
  if (process.env.NODE_ENV !== "development" || !ws || !/^wss?:\/\//.test(ws)) return null;
  const url = new URL(ws);
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  return url.origin;
}

const gameServerOrigin = gameServerHttpOrigin();

const nextConfig: NextConfig = {
  // packages/core をソースのまま読む。ビルド済みの成果物を挟まない
  transpilePackages: ["@machikane/core", "@machikane/ts-contracts"],
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
  allowedDevOrigins,
  async rewrites() {
    return gameServerOrigin
      ? ["/api/auth/participant", "/api/auth/staff", "/api/admin", "/api/reserve"].map((prefix) => ({
        source: `${prefix}/:path*`, destination: `${gameServerOrigin}${prefix}/:path*`,
      }))
      : [];
  },
};

export default nextConfig;
