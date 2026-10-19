"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AnalysisMeter } from "@/app/(participant)/_components/analysis-meter";
import { PrimaryButton } from "@/app/(participant)/_components/ui";
import { useTeamRoutes } from "@/app/(participant)/_components/use-team";

/*
 * 解析の完了は研究室システム（Game Server）から届く。このブランチにはまだ通信がないので、
 * デザインの確認用に URL の ?preview=unlocked で「解析完了」の表示に切り替えられるようにしている。
 * 通信層（#26）では、このファイルは Server の状態を読む版に置き換わる。
 */
const PREVIEW_KEY = "preview";
const PREVIEW_UNLOCKED = "unlocked";

function usePreviewUnlocked() {
  return useSearchParams().get(PREVIEW_KEY) === PREVIEW_UNLOCKED;
}

function Meter({ hint }: { hint?: string }) {
  return <AnalysisMeter percent={usePreviewUnlocked() ? 100 : null} hint={hint} />;
}

/** 逆探知の解析状態。途中の進み具合は観測端末の中だけで管理されるので、完了するまでは「解析中」を出す。 */
export function LiveAnalysisMeter({ hint }: { hint?: string }) {
  return (
    <Suspense fallback={<AnalysisMeter percent={null} hint={hint} />}>
      <Meter hint={hint} />
    </Suspense>
  );
}

function Target() {
  const routes = useTeamRoutes();
  const pathname = usePathname();
  if (usePreviewUnlocked()) {
    return <PrimaryButton href={routes.mission3Target}>座標を入力する</PrimaryButton>;
  }
  return (
    <Link
      href={`${pathname}?${PREVIEW_KEY}=${PREVIEW_UNLOCKED}`}
      className="mx-auto text-label font-medium text-text-faint underline underline-offset-4"
    >
      （デザイン確認用）解析完了の表示を見る
    </Link>
  );
}

/** 解析が終わったら、この画面の主操作として座標入力へのボタンを出す */
export function TargetLink() {
  return (
    <Suspense fallback={null}>
      <Target />
    </Suspense>
  );
}
