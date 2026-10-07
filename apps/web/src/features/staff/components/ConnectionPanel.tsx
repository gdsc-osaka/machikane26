"use client";

import { ConnectionStatus, EventType } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { CLIENT_LABEL, formatTime } from "@/lib/labels";
import { api } from "@/lib/api";

/**
 * 演出が飛んだ時に、同じイベントをもう一度流すためのもの。
 *
 * 状態は変えずイベントだけを再送する（source: "staff-manual-resend"）。
 * ここに置けるのはサーバーから機材へ向かう指示だけ。AR端末からの報告
 * （FILTER_CHANGED など）は再送しても何も直らないので置かない。
 * 鳴らなかった原因はたいてい接続なので、接続状態の下に並べている。
 */
const RESENDABLE: { type: EventType; label: string }[] = [
  { type: "ANALYSIS_STARTED", label: "解析結果の表示" },
  { type: "UNKNOWN_SIGNAL_RECEIVED", label: "暴走の合図（音・LED）" },
  { type: "STOP_SIGNAL_RECEIVED", label: "最終演出（音・LED）" },
];

export function ConnectionPanel({ connections }: { connections: ConnectionStatus[] }) {
  const disconnected = connections.filter((c) => !c.connected);

  return (
    <div className="rounded-lg border border-base-line bg-base-panel">
      <div className="flex items-center justify-between border-b border-base-line px-4 py-3">
        <h2 className="text-sm font-medium text-white">接続状態</h2>
        {disconnected.length > 0 ? (
          <Badge tone="red">未接続 {disconnected.length}件</Badge>
        ) : (
          <Badge tone="green">全接続OK</Badge>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto px-4 py-3">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-signal-dim">
              <th className="pb-2 font-normal">クライアント</th>
              <th className="pb-2 font-normal">チーム</th>
              <th className="pb-2 font-normal">状態</th>
              <th className="pb-2 font-normal">最終確認</th>
            </tr>
          </thead>
          <tbody>
            {connections.map((c, i) => (
              <tr key={i} className="border-t border-base-line/60">
                <td className="py-1.5 text-white">{CLIENT_LABEL[c.clientType]}</td>
                <td className="py-1.5 font-mono text-signal-dim">{c.teamId ?? "—"}</td>
                <td className="py-1.5">
                  {c.connected ? <Badge tone="green">接続中</Badge> : <Badge tone="red">切断</Badge>}
                </td>
                <td className="py-1.5 font-mono text-signal-dim">{formatTime(c.lastSeen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-2 border-t border-base-line px-4 py-3">
        <p className="text-xs text-signal-dim">
          演出が飛んだ時の再送。状態は変わらず、イベントだけもう一度流れる。
        </p>
        {RESENDABLE.map(({ type, label }) => (
          <div key={type} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-white">{label}</div>
              <div className="truncate font-mono text-[11px] text-signal-dim">{type}</div>
            </div>
            <button
              onClick={() => api.resendHardwareEvent(type, null)}
              className="shrink-0 rounded border border-base-line bg-base-panel2 px-3 py-1 text-xs text-signal-dim transition hover:text-white"
            >
              全体へ再送
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
