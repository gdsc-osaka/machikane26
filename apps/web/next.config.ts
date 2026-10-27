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

const nextConfig: NextConfig = {
  // packages/core をソースのまま読む。ビルド済みの成果物を挟まない
  transpilePackages: ["@machikane/core", "@machikane/ts-contracts"],
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
  allowedDevOrigins,
};

export default nextConfig;
