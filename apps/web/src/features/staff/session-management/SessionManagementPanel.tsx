"use client";

import { QRCodeSVG } from "qrcode.react";
import { useRef, useState, useSyncExternalStore } from "react";
import { isMock } from "@/lib/api";
import { useStaffSession } from "./StaffSessionProvider";
import { StaffHttpError, staffHttp } from "./http";
import { mockManagement } from "./mock-management";
import { participantRecoveryUrl } from "./participant-recovery-url";
import { isQrPreparation, reconcileQrIssueAttempt } from "./qr-issuance";

const button = "min-h-11 rounded-lg border border-base-line bg-base-panel2 px-5 py-3 text-sm font-semibold text-white transition hover:border-signal-cyan disabled:cursor-not-allowed disabled:opacity-40";
const statusLabels = { PENDING: "接続待ち", CONNECTED: "ゲーム接続確認済み", READY: "QR表示完了", JOINED: "参加済み", FAILED: "失敗" };
type SwitchRequest = { requestId: string; targetSessionId: string; replaceIncomplete: boolean; expectedCurrentSwitchId: string | null };
const noSubscribe = () => () => {};

function getRecoveryUrl(): string {
  return participantRecoveryUrl(window.location.origin, window.location.pathname);
}

function getServerRecoveryUrl(): null {
  return null;
}

function hasQrDisplayFailure(errorCode: string | undefined): boolean {
  return errorCode === "QR_RENDER_FAILED" || errorCode === "QR_UNAVAILABLE" || errorCode === "QR_EXPIRED";
}

export function SessionManagementPanel() {
  const { management: serverManagement, fresh, busy, perform, refresh, qrIssueAttempts, issueQr } = useStaffSession();
  const management = isMock ? mockManagement : serverManagement;
  const preparationId = useRef<string | null>(null);
  const [confirmation, setConfirmation] = useState<SwitchRequest | null>(null);
  const [unanswered, setUnanswered] = useState<SwitchRequest | null>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const recoveryUrl = useSyncExternalStore(noSubscribe, getRecoveryUrl, getServerRecoveryUrl);

  const current = management?.currentSession;
  const next = management?.nextSession;
  const progress = management?.deviceSwitch;
  const blocked = isMock || !fresh || busy || !management;
  const qrActionsBlocked = blocked || !isQrPreparation(management);
  const incomplete = progress !== null && progress !== undefined && progress.completedAt === null;
  const uncertain = unanswered !== null && progress?.requestId !== unanswered.requestId;

  async function prepare() {
    preparationId.current ??= next?.requestId ?? crypto.randomUUID();
    if (await perform(() => staffHttp("/api/admin/sessions/next", { requestId: preparationId.current }))) preparationId.current = null;
  }
  async function switchSession(operation: SwitchRequest) {
    setConfirmation(null);
    setUnanswered(operation);
    if (await perform(async () => {
      try { return await staffHttp("/api/admin/device-switches", operation); }
      catch (failure) {
        if (failure instanceof StaffHttpError && failure.status < 500) setUnanswered(null);
        throw failure;
      }
    })) setUnanswered(null);
  }

  async function copyRecoveryUrl() {
    if (!recoveryUrl) return;
    try {
      await navigator.clipboard.writeText(recoveryUrl);
      setCopyFeedback("URLをコピーしました。");
    } catch {
      setCopyFeedback("コピーできませんでした。表示中のURLを選択してコピーしてください。");
    }
  }

  return (
    <section aria-labelledby="session-management-title" className="rounded-xl border border-base-line bg-base-panel p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="session-management-title" className="text-lg font-semibold text-white">セッション管理</h2>
        <span role="status" className="text-xs text-signal-dim">{isMock ? "表示サンプル" : busy ? "処理中…" : fresh ? "2秒ごとに更新" : "最新状態を確認中"}</span>
      </div>
      {isMock && <p className="mt-3 text-sm text-signal-amber">画面構成の確認用です。セッション・端末情報はサンプルで、準備・切替操作は無効です。</p>}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-base-line bg-base-bg p-4">
          <h3 className="text-sm text-signal-dim">現在のセッション</h3>
          <p className="mt-2 break-all font-mono text-sm text-white">{current?.sessionId ?? "まだ割り当てられていません"}</p>
          {current && <p className="mt-2 text-sm text-signal-dim">{current.status === "ACTIVE" ? "ゲーム進行中" : current.status === "WAITING" ? "ゲーム開始待ち" : "終了済み"}</p>}
          {management?.assignmentConflict && <p role="alert" className="mt-2 text-sm text-signal-amber">端末の割当先がそろっていません。ゲーム操作は停止しています。</p>}
        </div>
        <div className="rounded-lg border border-base-line bg-base-bg p-4">
          <h3 className="text-sm text-signal-dim">準備済みの次セッション</h3>
          <p className="mt-2 break-all font-mono text-sm text-white">{next?.sessionId ?? (next ? "準備を再開できます" : "未準備")}</p>
          <p className="mt-2 text-sm text-signal-dim">{next?.preparedAt ? `準備完了：${new Date(next.preparedAt).toLocaleString("ja-JP")}` : next ? "準備途中です。同じセッションの準備を再試行してください。" : "準備しても、現在のゲームやAR接続には影響しません。"}</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button className={button} disabled={blocked || next?.status === "PREPARED" || uncertain} onClick={() => void prepare()}>{next?.status === "CREATING" ? "準備を再試行" : "次のセッションを準備"}</button>
        <button className={`${button} border-signal-cyan/50`} disabled={blocked || next?.status !== "PREPARED" || uncertain} onClick={() => {
          if (!next?.sessionId) return;
          setConfirmation({ requestId: crypto.randomUUID(), targetSessionId: next.sessionId, replaceIncomplete: incomplete, expectedCurrentSwitchId: progress?.switchId ?? null });
        }}>このセッションへ切り替える</button>
        {!isMock && !fresh && <button className={button} disabled={busy} onClick={() => void refresh()}>接続を再確認</button>}
      </div>

      {confirmation && <div role="alertdialog" aria-labelledby="switch-confirm-title" aria-describedby="switch-confirm-detail" className="mt-5 space-y-3 rounded-lg border border-signal-amber/50 bg-signal-amber/10 p-4">
        <h3 id="switch-confirm-title" className="font-semibold text-white">現在のセッションを終了して切り替えますか？</h3>
        <div id="switch-confirm-detail" className="space-y-2 text-sm text-signal-dim">
          <p className="break-all">現在：{current?.sessionId ?? "なし"}<br />切替先：{confirmation.targetSessionId}</p>
          <p>ゲームの途中でも終了します。切替を開始した後、旧セッションへは戻せません。</p>
          {confirmation.replaceIncomplete && <p className="text-signal-amber">未完了の切替を打ち切り、新しいセッションへ切り替えます。</p>}
          <p>切替が完了してもゲームは自動開始しません。</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button className={`${button} border-signal-amber`} disabled={blocked} onClick={() => void switchSession(confirmation)}>終了して切り替える</button>
          <button className={button} disabled={busy} onClick={() => setConfirmation(null)}>キャンセル</button>
        </div>
      </div>}

      {uncertain && <div role="alert" className="mt-5 space-y-3 rounded-lg border border-signal-amber/50 p-4 text-sm">
        <p>切替の受付結果を確認できません。同じ要求で再試行してください。</p>
        <button className={button} disabled={blocked} onClick={() => void switchSession(unanswered)}>同じ切替要求を再試行</button>
      </div>}

      {progress && <div className="mt-6 border-t border-base-line pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-semibold text-white">AR端末の切替進捗</h3><p className="mt-1 break-all font-mono text-xs text-signal-dim">切替先：{progress.targetSessionId}</p></div>
          <span className="rounded-lg border border-base-line px-4 py-2 font-mono text-lg text-signal-cyan">{progress.deviceCount === 0 ? "AR端末なし" : `準備完了 ${progress.readyCount}/${progress.deviceCount}`}</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {progress.devices.map((device) => {
            const currentAttempt = reconcileQrIssueAttempt(qrIssueAttempts[device.teamId], progress.switchId, device);
            const label = currentAttempt?.status === "sending" ? "QR発行中"
              : currentAttempt?.status === "accepted" && device.latestIssue === null ? "QR発行受理・状態同期待ち"
                : device.status === "CONNECTED" && device.latestIssue !== null
                  ? device.latestIssue.expired ? "QR期限切れ" : "QR送信済み・AR表示待ち"
                  : currentAttempt?.status === "failed" && device.latestIssue === null ? "QR発行失敗"
                    : statusLabels[device.status];
            const tone = device.status === "FAILED" || currentAttempt?.status === "failed" ? "text-signal-red"
              : device.status === "READY" || device.status === "JOINED" ? "text-signal-green" : "text-signal-cyan";
            const canRetry = !qrActionsBlocked && device.assigned && currentAttempt?.status === "failed" && device.latestIssue === null && device.qrIssueAllowed;
            // A joined team's QR is used up; reissue only when the team moves to another phone.
            const canReissue = !qrActionsBlocked && device.assigned && device.qrIssueAllowed
              && (device.latestIssue?.expired === true || hasQrDisplayFailure(device.failure?.errorCode) || device.status === "JOINED");
            return <article key={device.teamId} className="space-y-2 rounded-lg border border-base-line bg-base-bg p-4">
              <h4 className="font-semibold text-white">チーム {device.teamId}</h4>
              <p className={tone}>{label}</p>
              <p className="text-xs text-signal-dim">管理接続：{device.managementOnline ? "接続中" : "未接続"}<br />新ゲーム接続：{device.gameConnected ? "接続中" : "未接続"}<br />QR発行：{device.latestIssue === null ? device.qrIssueAllowed ? "発行待ち" : "接続確認待ち" : device.latestIssue.expired ? "期限切れ" : "送信済み"}</p>
              {currentAttempt?.status === "failed" && <p role="alert" className="break-words text-xs text-signal-red">{currentAttempt.message}</p>}
              {canRetry && <button className={button} onClick={() => void perform(() => issueQr(device.teamId, "retry"))}>QR発行を再試行</button>}
              {canReissue && <button className={button} onClick={() => void perform(() => issueQr(device.teamId, "reissue"))}>QRを再発行</button>}
              {device.status === "FAILED" && device.failure && <p className="break-words text-xs text-signal-red">{device.failure.errorCode}{device.failure.retryable ? "（再試行可能）" : "（端末の設定を確認）"}</p>}
              {device.status === "JOINED" ? <p className="text-xs text-signal-dim">参加者のスマホがつながり、ARのQRは消えました。スマホを替えるときだけQRを再発行してください。</p>
                : device.latestIssue?.expired && <p className="text-xs text-signal-amber">QRの有効期限が切れています。</p>}
            </article>;
          })}
        </div>
        <p className="mt-4 text-xs text-signal-dim">{progress.deviceCount === 0
          ? "AR端末は登録されていません。ゲーム開始には同じチームの参加者WebとARの接続が必要です。"
          : "登録済みのAR端末だけが切替対象です。ゲーム接続を確認したチームからQRを自動発行します。READYはAR画面への表示完了、参加済みはそのQRで参加者のスマホがつながったことを表します。対象端末の準備が完了してもゲームは自動開始しません。"}</p>
        <p className="mt-2 text-xs text-signal-dim">QRの発行・再発行は、ゲーム開始前の準備中だけ行えます。</p>
        <button className={`${button} mt-4`} disabled={blocked} onClick={() => void perform(() => staffHttp(`/api/admin/device-switches/${encodeURIComponent(progress.switchId)}/retry`, {}))}>同じ切替を再試行</button>
        <p className="mt-2 text-xs text-signal-dim">同じ割当指示を再送します。QR表示の失敗や期限切れには、別途QRの再発行が必要です。</p>
      </div>}

      <div className="mt-6 border-t border-base-line pt-5">
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="space-y-2">
            <h3 className="font-semibold text-white">参加者Web復帰用QR</h3>
            {recoveryUrl ? (
              <a href={recoveryUrl} className="block break-all font-mono text-xs text-signal-cyan underline underline-offset-2">
                {recoveryUrl}
              </a>
            ) : (
              <p className="text-xs text-signal-dim">復帰用URLを準備しています…</p>
            )}
            <button className={button} disabled={!recoveryUrl} onClick={() => void copyRecoveryUrl()}>
              URLをコピー
            </button>
            {copyFeedback && <p role="status" className="text-xs text-signal-dim">{copyFeedback}</p>}
          </div>
          <div className="justify-self-start rounded-lg bg-white p-3 sm:justify-self-end">
            {recoveryUrl ? (
              <QRCodeSVG
                value={recoveryUrl}
                size={224}
                level="M"
                marginSize={4}
                title="全チーム共通の参加者Web復帰用QRコード"
              />
            ) : (
              <div aria-label="QRコードを準備しています" className="flex size-56 items-center justify-center text-center text-sm text-slate-700">
                QRコードを準備しています…
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
