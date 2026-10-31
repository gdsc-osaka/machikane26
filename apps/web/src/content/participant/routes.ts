/**
 * 参加者向け画面のURL定義。
 *
 * design/参加者用webフロー.docx のフローに対応する。
 * チームごとに進捗を分けるため、ゲーム中の画面はすべて `/teamA/...` のように
 * チームIDを先頭に持つ。参加登録（`/setup`）だけはチーム確定前なので共通。
 */

export const TEAM_IDS = ["A", "B", "C", "D"] as const;
export type TeamId = (typeof TEAM_IDS)[number];

/** URLのセグメント（teamA 〜 teamD）とチームID（A 〜 D）の相互変換 */
export function teamSegment(id: TeamId): string {
  return `team${id}`;
}

export function parseTeamSegment(segment: string): TeamId | null {
  const match = /^team([A-D])$/.exec(segment);
  return match ? (match[1] as TeamId) : null;
}

export const TEAM_SEGMENTS = TEAM_IDS.map(teamSegment);

/** チームに属さない画面 */
export const routes = {
  setup: "/setup",
  /** 8 後日談（1/3 物語の続き）。クリア後に読む。チームによらず同じ内容 */
  afterStory: "/after-story",
  /** 8 後日談（2/3 プロキシマ・ケンタウリb） */
  afterStoryRealSpace: "/after-story/real-space",
  /** 8 後日談（3/3 BLC1） */
  afterStorySignal: "/after-story/blc1",
  /** クリア後の謎解き解説（EASY） */
  afterStoryEasyExplanation: "/after-story/puzzles/easy",
  /** クリア後の謎解き解説（NORMAL） */
  afterStoryNormalExplanation: "/after-story/puzzles/normal",
  /** クリア後の謎解き解説（HARD） */
  afterStoryHardExplanation: "/after-story/puzzles/hard",
} as const;

/**
 * チーム配下の画面。`teamRoutes("teamA").mission1` のように使う。
 * サーバーコンポーネントは `params` から、クライアントは `useTeamRoutes()` から取得する。
 */
export function teamRoutes(segment: string) {
  const base = `/${segment}`;

  return {
    /** 1b 参加後待機 */
    standby: `${base}/standby`,

    /** 2a Mission1 説明 */
    mission1: `${base}/mission1`,
    /** 2b Mission1 観測装置使用ガイド */
    mission1Guide: `${base}/mission1/guide`,
    /** 3 Mission1まとめ（解析結果） */
    mission1Summary: `${base}/mission1/summary`,

    /** 4 未知信号受信（Mission2開始） */
    mission2: `${base}/mission2`,
    /** 5a Mission2 波長・感度の入力 */
    mission2Settings: `${base}/mission2/settings`,
    /** 5b Mission2 観測装置使用ガイド */
    mission2Guide: `${base}/mission2/guide`,

    /** 7a Mission3 説明 */
    mission3: `${base}/mission3`,
    /** 7b Mission3 観測装置使用ガイド */
    mission3Guide: `${base}/mission3/guide`,
    /** 7c 座標入力 */
    mission3Target: `${base}/mission3/target`,
    /** 7c 座標が一致しないとき */
    mission3TargetMismatch: `${base}/mission3/target/mismatch`,
    /** 7d 停止波送信 */
    mission3StopSignal: `${base}/mission3/stop-signal`,

    /** 7e 未知信号停止・クリア */
    complete: `${base}/complete`,

    /** 全フェーズ共通（接続断） */
    reconnecting: `${base}/reconnecting`,
  } as const;
}

export type TeamRoutes = ReturnType<typeof teamRoutes>;
export type TeamRouteKey = keyof TeamRoutes;

/**
 * 画面の進行順。
 *
 * `adminOnly` の画面へは参加者webから直接遷移させない（管理者画面から進行させる）。
 * 状態差分の画面（reconnecting / mismatch）は本線に含めない。
 */
export const screenFlow: readonly {
  key: TeamRouteKey;
  adminOnly?: boolean;
}[] = [
  { key: "standby" },
  { key: "mission1" },
  { key: "mission1Guide" },
  { key: "mission1Summary" },
  { key: "mission2", adminOnly: true },
  { key: "mission2Settings" },
  { key: "mission2Guide" },
  { key: "mission3", adminOnly: true },
  { key: "mission3Guide" },
  { key: "mission3Target" },
  { key: "mission3StopSignal" },
  { key: "complete" },
];
