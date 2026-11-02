import {
  canRequestFinalTransmission,
  canRewindAnalysis,
  canRewindFinalTransmission,
  canStartAnalysis,
  canStartInterference,
  canStartStopWaveEffect,
  correctObservationProgress,
  observationProgress,
  readyTeamIds,
  type GameSession,
} from "@machikane/core";
import type { StaffSessionManagement } from "@machikane/ts-contracts";
import type { NovaCueId } from "@/features/nova/model";
import { api, isMock } from "@/lib/api";
import { gameStartWaiting } from "./session-management/game-start-readiness";

/**
 * ゲームの進行表。Server の段階を動かす合図と NOVA の台詞を、起きる順に1列で持つ。
 *
 * 進行（/staff/cue）と NOVA操作（/staff/nova/control）はどちらもここを読む。進行は Server の合図だけを
 * 出し、NOVA操作は台詞も含めた全体を出して、1画面で本番を回せるようにしている。どちらで押しても
 * Server の操作は同じで、2回送っても1回分しか効かない。
 *
 * 台詞の再生条件そのものは NOVA（features/nova/conditions.ts）が持つ。ここにあるのは並び順と、
 * 何がきっかけで進むか（trigger）の説明だけ。
 */
export type ServerCueId = "start" | "analysis" | "interference" | "final" | "stopwave";

export type ProgressionStep =
  | { kind: "server"; id: ServerCueId; trigger: string; manual: boolean }
  | { kind: "nova"; cueId: NovaCueId; trigger: string; manual: boolean };

export const PROGRESSION: readonly ProgressionStep[] = [
  { kind: "server", id: "start", trigger: "手動", manual: true },
  { kind: "nova", cueId: "Q01_INTRO", trigger: "ゲーム開始で自動", manual: false },
  { kind: "nova", cueId: "Q01_FILTER", trigger: "手動（全員が観測ポイントに着いたら）", manual: true },
  { kind: "nova", cueId: "Q01_POSITION", trigger: "手動（赤フィルターを操作できたら）", manual: true },
  { kind: "nova", cueId: "Q01_REPORT", trigger: "手動（光る位置を見つけたら）", manual: true },
  { kind: "server", id: "analysis", trigger: "全チーム正解で Q02 と同時に自動。揃わなければ手動", manual: false },
  { kind: "nova", cueId: "Q02_ANALYSIS", trigger: "解析開始と同時に自動", manual: false },
  { kind: "server", id: "interference", trigger: "Q02 の終わりで自動（Q02 の間は止められる）", manual: false },
  { kind: "nova", cueId: "Q03_WARNING", trigger: "未知信号で自動", manual: false },
  { kind: "nova", cueId: "Q03_REPAIR", trigger: "警告に続けて自動", manual: false },
  { kind: "nova", cueId: "Q04_TRACE", trigger: "どこかのチームが中謎を解くと自動", manual: false },
  { kind: "nova", cueId: "Q05_SOURCE", trigger: "全チームの座標が出るか、時間切れで自動", manual: false },
  { kind: "server", id: "final", trigger: "全チームが座標を入力すると自動。揃わなければ手動", manual: false },
  { kind: "nova", cueId: "Q05_SEND_GUIDE", trigger: "停止波ボタン表示で自動", manual: false },
  { kind: "server", id: "stopwave", trigger: "手動（参加者がスマホを開いたら）", manual: true },
  { kind: "nova", cueId: "Q05_COUNTDOWN", trigger: "停止波演出で自動。「送信！」で停止波が始まる", manual: false },
  { kind: "nova", cueId: "Q05_SUCCESS", trigger: "停止波の終了で自動", manual: false },
  { kind: "nova", cueId: "Q06_ENDING", trigger: "完了台詞に続けて自動", manual: false },
];

export type ServerCue = {
  id: ServerCueId;
  label: string;
  detail: string;
  /** 実行してよいか */
  ready: boolean;
  /** 待ちの理由。ready が false のときだけ出す */
  waiting: string;
  /** 済んだか。済んだものは次の合図の判定で飛ばす */
  done: boolean;
  fire: () => Promise<void>;
};

/** Server の段階を動かす合図。並びは PROGRESSION の server と同じ */
export function serverCues(session: GameSession, management: StaffSessionManagement | null, fresh: boolean): ServerCue[] {
  // null は件数が分からない。サーバーが観測を送ってこない間はこちら
  const correct = correctObservationProgress(session);
  const observed = observationProgress(session);
  const ready = readyTeamIds(session);
  const phase = session.global.phase;
  const startWaiting = gameStartWaiting(session.global.sessionId, management, fresh, isMock);
  // core の can* はフェーズしか見ない。開始前は phase が OBSERVATION のままなので、
  // ここで止めないと「解析開始」が押せてしまう（Server は拒否するが、押せるのは紛らわしい）
  const started = session.global.sessionStatus !== "WAITING";

  return [
    {
      id: "start",
      label: "ゲーム開始",
      detail: "参加者の画面が観測へ進み、NOVAが導入を話す。ここから本編",
      ready: session.global.sessionStatus === "WAITING" && phase === "OBSERVATION" && startWaiting === "",
      waiting: startWaiting || "開始できる状態ではありません",
      done: session.global.sessionStatus !== "WAITING",
      fire: () => api.startGame(),
    },
    {
      id: "analysis",
      label: "解析開始",
      // 押す条件にはしないが、観測と正解の件数は見えるようにする。Q02を始めて
      // よいかの判断材料で、揃っていなくても会場を見てStaffが決める
      // 全チーム正解なら NOVA の Q02 と一緒に自動で進む（NOVA操作のAUTOマスターがONのとき）
      detail:
        correct === null
          ? "回答状況を確認して、解析へ進めます。NOVAのAUTOがONなら、Q02の開始で自動で進みます"
          : `観測 ${observed === null ? "—" : `${observed.done} / ${observed.total}`}、正解 ${correct.done} / ${correct.total}。全チーム正解ならNOVAのQ02と一緒に自動で進みます`,
      ready: started && canStartAnalysis(session),
      waiting: started ? "観測フェーズではありません" : "ゲーム開始の実行待ち",
      done: phase !== "OBSERVATION",
      fire: () => api.startAnalysis(),
    },
    {
      id: "interference",
      label: "未知信号",
      detail: "音とLEDが鳴る。ここから中謎・大謎が始まる。NOVAのAUTOがONなら、Q02の終わりで自動で送る。取り消せない",
      ready: canStartInterference(session),
      waiting: "Analysisの実行待ち",
      done: phase !== "OBSERVATION" && phase !== "ANALYSIS",
      fire: () => api.startInterference(),
    },
    {
      id: "final",
      // READYは押す条件ではないが、何チーム終わったかは出すタイミングの判断材料になる。
      // 押せるようになったあとも見えるよう、detail 側にも出す
      label: "停止波ボタン表示",
      detail: `READY ${ready.length} / ${session.teams.length}。参加チームが全てREADYになると自動で切り替わる（一度戻したあとは手動）。まだ音は鳴らない`,
      ready: canRequestFinalTransmission(session),
      waiting: `未知信号の発生待ち（READY ${ready.length} / ${session.teams.length}）`,
      done: phase === "FINAL_TRANSMISSION" || phase === "FINISHED",
      fire: () => api.requestFinalTransmission(),
    },
    {
      id: "stopwave",
      label: "停止波演出",
      // 押してから開始まで7秒。その間に NOVA が「停止波の送信を開始します。3、2、1……送信！」と数える
      detail: "参加者がスマホを開いたら押す。NOVAが数えて「送信！」の瞬間に音とLED。終わるとゲームクリア。取り消せない",
      ready: canStartStopWaveEffect(session),
      waiting: "停止波ボタンの表示待ち",
      done: phase === "FINISHED",
      fire: () => api.startStopWaveEffect(),
    },
  ];
}

export type RewindCue = {
  id: "analysis" | "final";
  label: string;
  detail: string;
  fire: () => Promise<void>;
};

/**
 * 押し間違えたときに戻せる合図。今の段階で戻せるものだけ返す（Server と同じ条件）。
 *
 * 未知信号と停止波演出は戻せない。音・LED・ARの演出がもう動いているので、セッションのやり直しで扱う。
 * NOVA は Server の段階が戻ったことを読み取り、解析・送信案内の台詞を未再生に戻す。
 */
export function rewindCues(session: GameSession): RewindCue[] {
  const cues: RewindCue[] = [];
  if (canRewindAnalysis(session)) {
    cues.push({
      id: "analysis",
      label: "解析開始を取り消す",
      detail: "参加者の画面が観測へ戻り、NOVAは流しているQ02を止める。戻したあとは全チーム正解でも自動では進まないので、「解析開始」を押す",
      fire: () => api.rewindPhase("ANALYSIS"),
    });
  }
  if (canRewindFinalTransmission(session)) {
    cues.push({
      id: "final",
      label: "停止波ボタン表示を取り消す",
      detail: "参加者の画面が大謎へ戻り、制限時間がまた進む（残りが1分を切っていれば1分に延びる）。戻したあとは全チームREADYでも自動では切り替わらないので、「停止波ボタン表示」を押す",
      fire: () => api.rewindPhase("FINAL_TRANSMISSION"),
    });
  }
  return cues;
}

/**
 * 合図を押させない状態か。通信が切れたまま古い状態を信じて押すと、意図しない合図が飛ぶ。
 *
 * 開始前（WAITING）も操作するので、ACTIVE でないことだけを理由に止めない。終了済みは止める。
 * finishGameSession は status だけを FINISHED にして phase を変えないので、phase だけ見ていると
 * 終了後も合図が押せてしまう。
 */
export function cuesUnavailable(params: {
  stale: boolean;
  management: StaffSessionManagement | null | undefined;
  fresh: boolean;
  busy: boolean;
}): boolean {
  const { stale, management, fresh, busy } = params;
  const finished = management?.currentSession?.status === "FINISHED"
    || management?.currentSession?.phase === "FINISHED";
  return stale || (!isMock && (!fresh || busy || finished));
}
