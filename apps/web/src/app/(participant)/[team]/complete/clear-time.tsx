"use client";

import { useEffect, useState } from "react";
import { formatMinutes, missionElapsedSeconds } from "@/app/(participant)/_components/mission-timer";

/**
 * クリアタイム。ミッション開始から停止波を送信するまでに実際にかかった時間を出す。
 * 記録は端末の sessionStorage にあるので、表示はクライアントで読んでから決める。
 */
export function ClearTime() {
  const [elapsed, setElapsed] = useState<number | null>(null);

  useEffect(() => {
    // 外部ストレージの値を描画に反映するための同期
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setElapsed(missionElapsedSeconds());
  }, []);

  return <>{elapsed === null ? "--:--" : formatMinutes(elapsed)}</>;
}
