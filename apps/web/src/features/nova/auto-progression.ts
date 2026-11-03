import type { NovaPlayerRuntimeSummary, NovaRunEntry } from "./model.ts";

/**
 * NOVA の台詞に合わせて操作画面が Server へ送る進行操作。
 *
 * - Q02（解析）を流し始めたら「解析開始」。解析の台詞と参加者の画面切り替えを同時にする。
 * - Q02 を最後まで流し終えたら「未知信号」。警告音と Q03 は Server の干渉開始を受けて続く。
 *
 * AUTO マスターと Q02 の個別 AUTO が ON で、保留が無いときだけ送る。手動で Q02 を流しても、
 * この2つが ON なら同じく送る。SKIP・中断・失敗では送らない（進行から押す）。
 * Server の操作は2回送っても1回分しか効かず、段階が合わなければ拒否される。
 * 進行で先に押されていれば段階がもう進んでいるので、ここでは何も返さない。
 *
 * 「未知信号」は音・LED・ARが動いて取り消せないので、Q02 を流している間は操作画面が
 * 予告して止められるようにする（upcomingAutoServerAction）。「解析開始」は戻せるので予告しない。
 */
export type NovaAutoServerAction = {
  kind: "startAnalysis" | "startInterference";
  /** 同じ再生について1回だけ送るための鍵 */
  key: string;
  label: string;
};

type AutoProgressionSummary = Pick<
  NovaPlayerRuntimeSummary,
  "masterAutoArmed" | "autoHoldReasons" | "cueAutoEnabled" | "run" | "snapshot"
>;

function latestEntry(entries: readonly NovaRunEntry[], cueId: NovaRunEntry["cueId"]): NovaRunEntry | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].cueId === cueId) return entries[i];
  }
  return null;
}

/** 自動で送ってよい状態なら、最新の Q02 の記録を返す */
function autoQ02Entry(summary: AutoProgressionSummary, selectedSessionId: string | null): NovaRunEntry | null {
  const { snapshot, run } = summary;
  if (!summary.masterAutoArmed || summary.autoHoldReasons.length > 0 || !summary.cueAutoEnabled.Q02_ANALYSIS) return null;
  if (!snapshot || !selectedSessionId || snapshot.sessionId !== selectedSessionId || run.sessionId !== selectedSessionId) return null;
  if (snapshot.sessionStatus !== "ACTIVE") return null;
  return latestEntry(run.entries, "Q02_ANALYSIS");
}

function interferenceAction(runId: string, q02: NovaRunEntry): NovaAutoServerAction {
  return { kind: "startInterference", key: `${runId}:${q02.playbackId}:startInterference`, label: "未知信号" };
}

export function pendingAutoServerAction(
  summary: AutoProgressionSummary,
  selectedSessionId: string | null
): NovaAutoServerAction | null {
  const q02 = autoQ02Entry(summary, selectedSessionId);
  if (!q02) return null;
  const { snapshot, run } = summary;
  if (snapshot!.phase === "OBSERVATION" && (q02.status === "STARTED" || q02.status === "COMPLETED")) {
    return { kind: "startAnalysis", key: `${run.runId}:${q02.playbackId}:startAnalysis`, label: "解析開始" };
  }
  if (snapshot!.phase === "ANALYSIS" && q02.status === "COMPLETED") return interferenceAction(run.runId, q02);
  return null;
}

/**
 * Q02 を流している間に、その終わりで送る予定の「未知信号」。鍵は Q02 を流し終えたあとに
 * pendingAutoServerAction が返すものと同じなので、操作画面はこの鍵で送るのを取りやめられる。
 * remainingSec は Q02 の残り（分からなければ null）。
 */
export function upcomingAutoServerAction(
  summary: AutoProgressionSummary & Pick<NovaPlayerRuntimeSummary, "activePlaybackId" | "currentTimeSec" | "durationSec">,
  selectedSessionId: string | null
): (NovaAutoServerAction & { remainingSec: number | null }) | null {
  const q02 = autoQ02Entry(summary, selectedSessionId);
  if (!q02 || q02.status !== "STARTED") return null;
  const phase = summary.snapshot!.phase;
  if (phase !== "OBSERVATION" && phase !== "ANALYSIS") return null;
  const playing = summary.activePlaybackId === q02.playbackId && summary.durationSec > 0;
  return {
    ...interferenceAction(summary.run.runId, q02),
    remainingSec: playing ? Math.max(0, summary.durationSec - summary.currentTimeSec) : null,
  };
}
