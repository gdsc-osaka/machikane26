/**
 * next dev / next build の前に、package.json の依存がインストール済みかを確かめる。
 *
 * ブランチを切り替えて依存（workspace の @machikane26/ts-contracts など）が増えたのに
 * npm install し直していないと、Next.js（Turbopack）は「モジュールが見つからない」ではなく
 * 日本語を含む行のエラー表示でパニックし（"Panic in async function"）、原因が分からない。
 * その前に、足りないパッケージと直し方を出して止める。
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(webDir, "../..");
const pkg = JSON.parse(readFileSync(path.join(webDir, "package.json"), "utf8"));

const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const missing = names.filter(
  (name) =>
    !existsSync(path.join(webDir, "node_modules", name, "package.json")) &&
    !existsSync(path.join(repoRoot, "node_modules", name, "package.json")),
);

if (missing.length > 0) {
  console.error(
    [
      "",
      "依存パッケージがインストールされていません:",
      ...missing.map((name) => `  - ${name}`),
      "",
      "リポジトリのルートで `npm install` を実行してから、もう一度起動してください。",
      "",
    ].join("\n"),
  );
  process.exit(1);
}
