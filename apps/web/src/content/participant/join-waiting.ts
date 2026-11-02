import type { InfoRow, ScreenMeta } from "./types";

export function buildJoinWaitingScreen(teamId: string) {
  return {
  meta: {
    slug: "join-waiting",
    title: "研究室システムへようこそ",
    description: [],
    eyebrow: "CONNECTED",
  },
  infoCardLabel: "臨時研究員 登録情報",
  infoRows: [
    { key: "所属チーム", value: `チーム ${teamId}` },
    { key: "担当観測孔", value: `観測孔 ${teamId}` },
    { key: "観測装置", value: "1台" },
  ],
  waitingLabel: "スタッフの説明が始まるまでお待ちください",
  // シークレットモードでは、ブラウザを閉じると参加登録（Cookie）が消える
  keepOpenNotice: "ゲームが終わるまで、このブラウザは閉じずに使ってください。",
  } as const satisfies {
    meta: ScreenMeta;
    infoCardLabel: string;
    infoRows: readonly InfoRow[];
    waitingLabel: string;
    keepOpenNotice: string;
  };
}
