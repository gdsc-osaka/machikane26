import type { NovaPlayerRuntimeSummary, NovaRunEntry } from "./model.ts";

/**
 * NOVA の台詞に合わせて操作画面が Server へ送る進行操作。
 *
 * - Q02（解析）を流し始めたら「解析開始」。解析の台詞と参加者の画面切り替えを同時にする。
 * - Q02 を最後まで流し終えたら「未知信号」。警告音と Q03 は Server の干渉開始を受けて続く。
 *
 * AUTO マスターと Q02 の個別 AUTO が ON で、保留が無いときだけ送る。手動で Q02 を流しても、
 * この2つが ON なら同じく送る。SKIP・中断・失敗では送らない（進行タブから押す）。
 * Server の操作は2回送っても1回分しか効かず、段階が合わなければ拒否される。
 * 進行タブで先に押されていれば段階がもう進んでいるので、ここでは何も返さない。
 */
export type NovaAutoServerAction = {
  kind: "startAnalysis" | "startInterference";
  /** 同じ再生について1回だけ送るための鍵 */
  key: string;
  label: string;
};

function latestEntry(entries: readonly NovaRunEntry[], cueId: NovaRunEntry["cueId"]): NovaRunEntry | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].cueId === cueId) return entries[i];
  }
  return null;
}

export function pendingAutoServerAction(
  summary: Pick<NovaPlayerRuntimeSummary, "masterAutoArmed" | "autoHoldReasons" | "cueAutoEnabled" | "run" | "snapshot">,
  selectedSessionId: string | null
): NovaAutoServerAction | null {
  const { snapshot, run } = summary;
  if (!summary.masterAutoArmed || summary.autoHoldReasons.length > 0 || !summary.cueAutoEnabled.Q02_ANALYSIS) return null;
  if (!snapshot || !selectedSessionId || snapshot.sessionId !== selectedSessionId || run.sessionId !== selectedSessionId) return null;
  if (snapshot.sessionStatus !== "ACTIVE") return null;

  const q02 = latestEntry(run.entries, "Q02_ANALYSIS");
  if (!q02) return null;
  const base = `${run.runId}:${q02.playbackId}`;
  if (snapshot.phase === "OBSERVATION" && (q02.status === "STARTED" || q02.status === "COMPLETED")) {
    return { kind: "startAnalysis", key: `${base}:startAnalysis`, label: "解析開始" };
  }
  if (snapshot.phase === "ANALYSIS" && q02.status === "COMPLETED") {
    return { kind: "startInterference", key: `${base}:startInterference`, label: "未知信号" };
  }
  return null;
}
