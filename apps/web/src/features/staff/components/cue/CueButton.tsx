"use client";

import { useEffect, useState } from "react";
import { retryHint } from "@/features/staff/labels";
import { ProtocolRejection } from "@/lib/GameApi";

/** retryable は3値。null は「サーバーが返さなかったので分からない」 */
type Result = { label: string; ok: boolean; reason?: string; retryable: boolean | null } | null;

/** 確認状態を自動で解除するまでの時間 */
const CONFIRM_MS = 6000;

/**
 * 合図を出すボタン。
 *
 * 1回目のタップで確認状態になり、2回目で送る。参加者に見られても構わない
 * 運用になったので、長押しはやめた。押し間違いだけ防げればよく、2回タップの
 * ほうが速くて分かりやすい。
 *
 * 通信が絡むので2つ守っている。
 *  - 送信結果が返ってから成功表示を出す。押しただけで成功と言わない
 *  - 確認状態に入った時点の役割を送る。待っている間に次の合図へ入れ替わっても
 *    別のものが飛ばない
 */
export function CueButton({
  label,
  detail,
  disabled,
  onFire,
}: {
  label: string;
  detail: string;
  disabled: boolean;
  onFire: () => Promise<void>;
}) {
  const [armed, setArmed] = useState<{ label: string; fire: () => Promise<void> } | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);

  // 確認したまま放置したら戻す。古い合図を後から送ってしまわないように
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [armed]);

  // 結果の表示は短く消す
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), result.ok ? 2200 : 5000);
    return () => clearTimeout(t);
  }, [result]);

  async function handleClick() {
    if (disabled || sending) return;
    if (!armed) {
      setArmed({ label, fire: onFire });
      return;
    }
    const fired = armed;
    setArmed(null);
    setSending(true);
    try {
      await fired.fire();
      setResult({ label: fired.label, ok: true, retryable: null });
    } catch (e) {
      setResult({
        label: fired.label,
        ok: false,
        reason: e instanceof Error ? e.message : undefined,
        retryable: e instanceof ProtocolRejection ? e.retryable : null,
      });
    } finally {
      setSending(false);
    }
  }

  // 失敗したときだけ、理由のうしろに足す一言を用意する
  const hint = result && !result.ok ? retryHint(result.retryable) : null;

  /*
    強い色は一度に1つだけ出す。押せる合図が teal、確認中が amber、失敗が red で、
    それ以外は灰色に寄せる。白地に鮮やかな色を並べると、どれを見ればいいのか
    分からなくなる。
  */
  const tone =
    result && !result.ok
      ? "border-signal-red/50 bg-signal-red/10 text-signal-red"
      : armed
        ? "border-signal-amber bg-signal-amber/15 text-signal-amber shadow-[0_0_24px_-6px] shadow-signal-amber/50"
        : disabled
          ? "border-base-line bg-base-panel2 text-white/60"
          : "border-signal-cyan bg-signal-cyan/10 text-signal-cyan shadow-[0_0_24px_-6px] shadow-signal-cyan/50";

  return (
    <button
      onClick={handleClick}
      onBlur={() => setArmed(null)}
      disabled={disabled || sending}
      className={`w-full select-none rounded-2xl border-2 px-6 py-10 text-center transition disabled:opacity-100 ${tone}`}
    >
      <span className="block text-2xl font-bold tracking-tight">
        {sending ? "送信中" : armed ? "もう一度押すと実行" : result ? result.label : label}
      </span>
      <span className="mt-2 block text-[13px] leading-relaxed opacity-90">
        {sending
          ? "応答を待っています"
          : armed
            ? `${armed.label} — やめるなら画面の外をタップ`
            : result
              ? result.ok
                ? "送信しました"
                : `${result.reason ?? "送信できませんでした"}${hint ? `（${hint}）` : ""}`
              : detail}
      </span>
    </button>
  );
}
