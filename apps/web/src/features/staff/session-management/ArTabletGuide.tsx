"use client";

import { useState, useSyncExternalStore } from "react";
import { staffWebSocketEndpoint } from "@/lib/staff-connection";
import { arManagementEndpoint } from "./ar-management-endpoint";

const noSubscribe = () => () => {};
function browserEndpoint(): string | null {
  try { return arManagementEndpoint(staffWebSocketEndpoint(window.location.href)); }
  catch { return null; }
}
function serverEndpoint(): null { return null; }

/** Operator guide for the token-free iPad connection. */
export function ArTabletGuide() {
  const endpoint = useSyncExternalStore(noSubscribe, browserEndpoint, serverEndpoint);
  const [message, setMessage] = useState("");
  async function copy() {
    if (!endpoint) return;
    try { await navigator.clipboard.writeText(endpoint); setMessage("URLをコピーしました。"); }
    catch { setMessage("コピーできませんでした。表示中のURLを選択してコピーしてください。"); }
  }
  return (
    <section aria-labelledby="ar-tablet-guide-title" className="rounded-xl border border-base-line bg-base-panel p-5 md:p-6">
      <h2 id="ar-tablet-guide-title" className="text-lg font-semibold text-white">iPadの接続</h2>
      <p className="mt-2 text-sm text-signal-dim">iPadのARアプリでこのURLを入力し、チームA〜Dを選んでください。端末用トークンの発行は不要です。</p>
      <p className="mt-2 text-sm text-signal-dim">すでに別のiPadがチームを使用中の場合は、新しいiPadの確認画面で上書きを選ぶと引き継げます。</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <code className="break-all rounded bg-base-bg p-3 text-sm text-white" data-testid="ar-management-endpoint">{endpoint ?? "URLを確認しています"}</code>
        <button type="button" disabled={!endpoint} onClick={() => void copy()}
          className="min-h-11 rounded-lg border border-base-line bg-base-panel2 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">URLをコピー</button>
      </div>
      {message && <p role="status" className="mt-2 text-sm text-signal-dim">{message}</p>}
      <p className="mt-3 text-xs text-signal-dim">チームの接続状況と参加者用QRは、上の「セッション管理」で確認できます。</p>
    </section>
  );
}
