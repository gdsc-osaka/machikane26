"use client";

import { useEffect, useRef, useState } from "react";
import { resetMissionTimer } from "@/app/(participant)/_components/mission-timer";
import { clearSessionPrefix } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { teamStoragePrefix } from "@/content/participant/inputs";
import { MockParticipantClient } from "../mock/mock-client";
import { useParticipantClient, useParticipantState } from "../provider";
import { resolveStage, type Stage } from "../stage";

/**
 * 本番ビルドでは出さない。モック（Server の URL が未設定）でも、本番ビルドなら隠す。
 * 本番ビルドのデモでどうしても使いたいときだけ NEXT_PUBLIC_ENABLE_DEV_PANEL=true を設定する。
 */
const DEV_PANEL_ENABLED =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_ENABLE_DEV_PANEL === "true";

const STAGE_LABELS: Record<Stage, string> = {
  connecting: "接続中",
  standby: "待機",
  mission1: "Mission 1",
  analysis: "Mission 1 まとめ",
  mission2: "Mission 2",
  mission3: "Mission 3",
  target: "座標入力",
  transmission: "停止波",
  ended: "Ended",
  clear: "クリア",
};

/**
 * モックで動いているときだけ出す開発用パネル。
 *
 * 本物ではスタッフ画面や AR が進める操作（解析開始・未知信号・大謎完了・停止波）を、
 * ここから1つずつ起こして画面の流れを確かめる。本物の Server につないでいるときと、本番ビルドでは出さない。
 * パネルの外を押す・Esc キーで閉じる。外を押したときは、その操作も下の画面にそのまま届く。
 */
export function DevPanel() {
  const client = useParticipantClient();
  const state = useParticipantState();
  const [open, setOpen] = useState(false);
  const team = useTeamSegment();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // 画面全体を覆う膜は置かない（押した操作を膜が吸い取り、下のボタンが反応しなくなるため）。
    // パネルの外が押されたら閉じるだけにして、操作そのものは下の画面へ通す
    const onPointerDown = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open]);

  if (!DEV_PANEL_ENABLED || !(client instanceof MockParticipantClient)) return null;

  const snapshot = state.snapshot;
  const next = client.nextStep();
  const previous = client.previousStage();

  return (
    <>
      <div
        ref={panel}
        className="fixed right-2 top-[58px] z-50 flex max-w-[calc(100vw-16px)] flex-col-reverse items-end gap-2">
        {open ? (
          <div className="w-[260px] rounded-card border border-warning/50 bg-bg-bottom/95 p-3 text-caption text-text shadow-raised">
            <p className="font-bold tracking-[0.1em] text-warning">
              MOCK SERVER
            </p>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-label">
              <dt className="text-text-muted">段階</dt>
              <dd>{resolveStage(snapshot)}</dd>
              <dt className="text-text-muted">phase</dt>
              <dd>
                {snapshot
                  ? `${snapshot.sessionStatus} / ${snapshot.phase}`
                  : "—"}
              </dd>
              <dt className="text-text-muted">接続</dt>
              <dd>{state.connection}</dd>
            </dl>

            <div className="mt-2 flex flex-col gap-1.5">
              <button
                type="button"
                disabled={!next}
                onClick={() => next?.run()}
                className="min-h-[36px] rounded-chip border border-warning/60 bg-warning/15 px-2 py-1.5 text-left font-bold text-white disabled:opacity-40"
              >
                {next ? `▶ ${next.label}` : "これ以上進める操作はありません"}
              </button>
              <button
                type="button"
                disabled={!previous}
                onClick={() => client.previousStep()}
                className="min-h-[36px] rounded-chip border border-line-chip px-2 py-1.5 text-left font-bold text-text disabled:opacity-40"
              >
                {previous
                  ? `◀ 一つ前に戻る（${STAGE_LABELS[previous]}）`
                  : "これより前には戻れません"}
              </button>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => client.simulateDisconnect()}
                  className="min-h-[36px] flex-1 rounded-chip border border-line-chip px-2 py-1.5 text-text"
                >
                  切断を試す
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // 画面の入力（下書き・確定した座標など）も消し、本当に最初から試せるようにする
                    clearSessionPrefix(teamStoragePrefix(team));
                    resetMissionTimer();
                    client.reset();
                  }}
                  className="min-h-[36px] flex-1 rounded-chip border border-danger/50 px-2 py-1.5 text-danger-soft"
                >
                  最初に戻す
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="rounded-full border border-warning/60 bg-bg-bottom/90 px-3 py-1.5 text-label font-bold tracking-[0.12em] text-warning shadow-raised"
        >
          {open ? "閉じる" : "DEV"}
        </button>
      </div>
    </>
  );
}
