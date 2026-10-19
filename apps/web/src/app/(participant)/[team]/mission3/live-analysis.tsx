import { AnalysisMeter } from "@/app/(participant)/_components/analysis-meter";

/**
 * 逆探知の解析状態。途中の進み具合は観測端末の中だけで管理されるので、解析が終わるまでは「解析中」を出す。
 * 研究室システムとつながるまでは、完了を受け取れないので常に解析中。
 */
export function LiveAnalysisMeter({ hint }: { hint?: string }) {
  return <AnalysisMeter percent={null} hint={hint} />;
}

/** 解析が終わったら、座標入力へのボタンを出す（研究室システムとつながるまでは出さない） */
export function TargetLink() {
  return null;
}
