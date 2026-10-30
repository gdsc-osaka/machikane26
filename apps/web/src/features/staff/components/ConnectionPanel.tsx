import { ConnectionStatus } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { CLIENT_LABEL, STAFF_SCREEN_LABEL, formatTime } from "@/features/staff/labels";

export function ConnectionPanel({ connections }: { connections: ConnectionStatus[] }) {
  const disconnected = connections.filter((c) => !c.connected);

  return (
    <div className="rounded-lg border border-base-line bg-base-panel">
      <div className="flex items-center justify-between border-b border-base-line px-4 py-3">
        <h2 className="text-sm font-medium text-white">接続状態</h2>
        {connections.length === 0 ? <Badge tone="dim">情報未取得</Badge> : disconnected.length > 0 ? (
          <Badge tone="red">未接続 {disconnected.length}件</Badge>
        ) : (
          <Badge tone="green">全接続OK</Badge>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto px-4 py-3">
        {connections.length === 0 && <p className="py-2 text-xs text-signal-dim">接続一覧は取得できていません。AR端末の切替状態はセッション管理欄で確認してください。</p>}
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
                <td className="py-1.5 text-white">
                  {CLIENT_LABEL[c.clientType]}
                  {c.staffScreen && (
                    <span className="ml-1 text-signal-dim">
                      （{STAFF_SCREEN_LABEL[c.staffScreen]}）
                    </span>
                  )}
                </td>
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
    </div>
  );
}
