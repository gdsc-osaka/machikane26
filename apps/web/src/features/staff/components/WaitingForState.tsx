"use client";

import { isMock } from "@/lib/api";

/**
 * まだサーバーから状態が届いていないときの画面。
 *
 * ここを null にすると画面が真っ白になる。当日それを見ても、繋がっていない
 * のか画面が壊れたのか分からない。接続先まで出しておけば、その場で原因を
 * 絞れる。
 */
export function WaitingForState() {
  const url = process.env.NEXT_PUBLIC_GAME_SERVER_URL;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-base-bg px-6 text-center">
      <p className="text-sm text-white">サーバーの状態を待っています</p>
      {isMock ? (
        <p className="text-xs text-signal-dim">モックの準備中です。すぐに表示されます。</p>
      ) : (
        <>
          <p className="text-xs text-signal-amber">
            繋がらない場合は、サーバーが起動しているか接続先を確かめてください。
          </p>
          <p className="max-w-full break-all font-mono text-xs text-signal-dim">
            {url ?? "接続先が設定されていません"}
          </p>
        </>
      )}
    </div>
  );
}
