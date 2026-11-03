"use client";

import React from "react";
import type { NovaCueId, NovaSnapshot } from "./model";
import {
  isNovaEndingAchievementVisible,
  resolveNovaTeamAchievements,
  type AchievementState,
  type TeamAchievement,
} from "./achievement-results";

export type NovaAchievementResultsProjectionProps = {
  cueId: NovaCueId | null;
  playbackTimeSec: number;
  snapshot: NovaSnapshot | null | undefined;
  sessionId: string | null | undefined;
};

/**
 * 実績状態に応じたバッジスタイルの解決。
 * スコアや点数ではなく、プロセスの達成状態（完了/未完了/不明）を識別しやすく表示する。
 */
function getStatusBadgeStyle(state: AchievementState) {
  switch (state) {
    case "COMPLETED":
      return {
        badgeClass: "border-emerald-400/80 bg-emerald-950/80 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.3)]",
        icon: "✓",
      };
    case "UNCOMPLETED":
      return {
        badgeClass: "border-slate-600/70 bg-slate-900/80 text-slate-300",
        icon: "―",
      };
    case "UNKNOWN":
    default:
      return {
        badgeClass: "border-amber-500/80 bg-amber-950/80 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.2)]",
        icon: "?",
      };
  }
}

/**
 * 垂直に並ぶ単一の実績ラベル項目。
 */
function AchievementRow({
  label,
  achievement,
}: {
  label: string;
  achievement: { state: AchievementState; label: string };
}) {
  const { badgeClass, icon } = getStatusBadgeStyle(achievement.state);

  return (
    <div className="flex flex-col gap-1 rounded border border-slate-800/80 bg-slate-950/60 p-2">
      <div className="font-sans text-[20px] font-bold text-cyan-100">
        {label}
      </div>
      <div
        className={`flex items-center justify-between rounded border px-2.5 py-1 font-sans text-[20px] font-bold ${badgeClass}`}
      >
        <span>{achievement.label}</span>
        <span className="text-[15px] opacity-90">{icon}</span>
      </div>
    </div>
  );
}

/**
 * 単一チームの成果カード。
 * 3つの達成ラベルが垂直に整列して表示される。
 */
function TeamCard({ team, teamCount }: { team: TeamAchievement; teamCount: number }) {
  // チーム数に応じた幅とレイアウトの最適化（1〜4チーム対応、1行配置）
  const cardWidthClass =
    teamCount === 1
      ? "w-full max-w-[460px]"
      : teamCount === 2
      ? "w-[420px]"
      : teamCount === 3
      ? "w-[320px]"
      : "w-[245px]";

  return (
    <div
      data-testid={`achievement-team-${team.teamId}`}
      className={`flex shrink-0 flex-col rounded-lg border-2 border-cyan-500/50 bg-[#07172c]/90 p-3 shadow-[0_0_15px_rgba(6,182,212,0.15)] ${cardWidthClass}`}
    >
      {/* チームヘッダー */}
      <div className="mb-2 flex items-center justify-between border-b border-cyan-500/30 pb-1.5">
        <span className="font-sans text-[26px] font-black text-cyan-300">
          {team.teamName}
        </span>
      </div>

      {/* 3つの垂直実績ラベル: 光る角度の入力 / 干渉解除完了 / 逆探知完了 */}
      <div className="flex flex-col gap-2">
        <AchievementRow
          label="光る角度の入力"
          achievement={team.observation}
        />
        <AchievementRow
          label="干渉解除完了"
          achievement={team.interferenceRemoval}
        />
        <AchievementRow
          label="逆探知完了"
          achievement={team.reverseTracing}
        />
      </div>
      {team.reverseTracing.state === "COMPLETED" && (
        <div data-testid={`achievement-clear-time-${team.teamId}`} className="mt-2 border-t border-cyan-500/30 pt-1.5 text-cyan-100">
          <div className="font-sans text-[16px] font-bold">クリアタイム</div>
          <div className="font-mono text-[25px] font-bold tabular-nums text-emerald-300">{team.clearTime ?? "記録なし"}</div>
        </div>
      )}
    </div>
  );
}

/**
 * Q06エンディング 研究記録登録発話セグメント中のチーム成果投影オーバーレイ。
 *
 * 仕様:
 * - 左モニター位置（x: 72px, y: 132px, w: 1100px, h: 610px）に厳密に配置。
 * - 画面下部の字幕ボックス（y >= 778px）および右側のNova 3Dアバター（x >= 1230px）を絶対に覆わない。
 * - 3D VRM ライブモードの音声に合わせて表示する。
 * - 1〜4チームの参加チームを1行で表示（重複排除、0点や偽スコアの非表示、セッション不一致・未接続の安全保護）。
 */
export function NovaAchievementResultsProjection({
  cueId,
  playbackTimeSec,
  snapshot,
  sessionId,
}: NovaAchievementResultsProjectionProps) {
  const visible = isNovaEndingAchievementVisible({ cueId, playbackTimeSec });
  if (!visible) return null;

  const resolution = resolveNovaTeamAchievements({ snapshot, sessionId });

  return (
    <section
      aria-label="研究記録 チーム別観測実績"
      data-testid="nova-achievement-results-projection"
      className="pointer-events-none absolute left-[72px] top-[132px] z-20 flex h-[610px] w-[1100px] flex-col overflow-hidden rounded-[16px] border-2 border-cyan-400/80 bg-[#051122]/95 p-5 shadow-[0_0_35px_rgba(6,182,212,0.35)] backdrop-blur-md"
    >
      {/* Sci-Fi モニターヘッダー */}
      <header className="mb-4 flex items-center justify-between border-b border-cyan-500/40 pb-2.5">
        <div>
          <div className="font-mono text-[15px] font-black tracking-[0.16em] text-cyan-400">
            ◈ RESEARCH ARCHIVE // MISSION ACHIEVEMENTS
          </div>
          <div className="font-sans text-[14px] font-bold text-slate-300">
            アステリア・ラボ // チーム別の研究記録
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 animate-ping rounded-full bg-cyan-400" />
          <span className="rounded bg-cyan-900/60 px-2.5 py-1 font-mono text-[12px] font-bold text-cyan-200 border border-cyan-500/50">
            LOGGED TO ARCHIVE
          </span>
        </div>
      </header>

      {/* メイン表示領域 */}
      <div className="flex flex-1 items-center justify-center">
        {resolution.status === "UNAVAILABLE" ? (
          <div
            data-testid="achievement-unavailable-notice"
            className="flex flex-col items-center justify-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-950/30 p-6 text-center text-cyan-200"
          >
            <div className="font-mono text-[18px] font-bold">
              記録を確認できません
            </div>
            <div className="text-[14px] text-slate-400">
              チームの記録を取得できませんでした
            </div>
          </div>
        ) : resolution.status === "EMPTY" ? (
          <div
            data-testid="achievement-empty-notice"
            className="flex flex-col items-center justify-center gap-2 rounded-lg border border-slate-700/60 bg-slate-900/50 p-6 text-center text-slate-300"
          >
            <div className="font-mono text-[18px] font-bold">
              [ 参加チームの記録はありません ]
            </div>
            <div className="text-[14px] text-slate-400">
              入場チームが登録されていないため、実績表示を待機しています
            </div>
          </div>
        ) : (
          <div
            data-testid="achievement-teams-container"
            className="flex w-full flex-nowrap items-start justify-center gap-4"
          >
            {resolution.teams.map((team) => (
              <TeamCard
                key={team.teamId}
                team={team}
                teamCount={resolution.teams.length}
              />
            ))}
          </div>
        )}
      </div>

      {/* モニターフッター */}
      <footer className="mt-3 flex items-center justify-between border-t border-cyan-500/20 pt-2 font-mono text-[12px] text-slate-400">
        <span>ASTERIA LAB // RESEARCH RECORD</span>
      </footer>
    </section>
  );
}
