"use client";

import { useState } from "react";
import { MockParticipantClient } from "../mock/mock-client";
import { useParticipantClient, useParticipantState } from "../provider";
import { resolveStage } from "../stage";

/**
 * モックで動いているときだけ出す開発用パネル。
 *
 * 本物ではスタッフ画面や AR が進める操作（解析開始・未知信号・大謎完了・停止波）を、
 * ここから1つずつ起こして画面の流れを確かめる。本物の Server につないでいるときは出さない。
 */
export function DevPanel() {
  const client = useParticipantClient();
  const state = useParticipantState();
  const [open, setOpen] = useState(false);

  if (!(client instanceof MockParticipantClient)) return null;

  const snapshot = state.snapshot;
  const next = client.nextStep();

  return (
    <div className="fixed right-2 top-[58px] z-50 flex max-w-[calc(100vw-16px)] flex-col-reverse items-end gap-2">
      {open ? (
        <div className="w-[260px] rounded-card border border-warning/50 bg-bg-bottom/95 p-3 text-caption text-text shadow-raised">
          <p className="font-bold tracking-[0.1em] text-warning">MOCK SERVER</p>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-label">
            <dt className="text-text-muted">段階</dt>
            <dd>{resolveStage(snapshot)}</dd>
            <dt className="text-text-muted">phase</dt>
            <dd>{snapshot ? `${snapshot.sessionStatus} / ${snapshot.phase}` : "—"}</dd>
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
                onClick={() => client.reset()}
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
  );
}
