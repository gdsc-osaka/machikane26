import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // packages/core をソースのまま読む。ビルド済みの成果物を挟まない
  transpilePackages: ["@machikane/core", "@machikane/ts-contracts"],
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;
