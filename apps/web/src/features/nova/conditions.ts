import type { Phase, TeamId } from "@machikane26/ts-contracts";
import {
  NOVA_AUTO_CUE_IDS,
  NOVA_CUE_IDS,
  type NovaAutoAllowedCueId,
  type NovaAutoHoldReason,
  type NovaCandidateStatus,
  type NovaConditionValue,
  type NovaCueEvaluation,
  type NovaCueId,
  type NovaLocalGateKey,
  type NovaLocalGates,
  type NovaManifest,
  type NovaRun,
  type NovaSnapshot,
  type NovaStopWaveSyncState,
  type NovaTeamSnapshot,
} from "./model.ts";
import { novaServerNow } from "./stop-wave.ts";

const CANONICAL_TEAMS: readonly TeamId[] = ["A", "B", "C", "D"] as const;

export const PHASE_ORDER: Record<Phase, number> = {
  OBSERVATION: 1,
  ANALYSIS: 2,
  INTERFERENCE: 3,
  FINAL_TRANSMISSION: 4,
  FINISHED: 5,
};

/**
 * 全チーム判定の前提として、teamId集合がちょうど A, B, C, D の4チーム（欠落・重複なし）か検証する。
 * 空配列の every() や length===4 だけで成立させない（T03）。
 */
export function validateCanonicalTeamSet(
  teams: NovaTeamSnapshot[] | undefined | null
): { valid: true; byTeam: Record<TeamId, NovaTeamSnapshot> } | { valid: false; reason: string } {
  if (!Array.isArray(teams) || teams.length !== 4) {
    return {
      valid: false,
      reason: `チーム情報が4チーム揃っていません（現在: ${Array.isArray(teams) ? teams.length : 0}件）`,
    };
  }

  const map: Partial<Record<TeamId, NovaTeamSnapshot>> = {};
  for (const t of teams) {
    if (!t || !CANONICAL_TEAMS.includes(t.teamId)) {
      return { valid: false, reason: "不正な teamId が含まれています。" };
    }
    if (map[t.teamId]) {
      return { valid: false, reason: `チーム ${t.teamId} が重複しています。` };
    }
    map[t.teamId] = t;
  }

  for (const id of CANONICAL_TEAMS) {
    if (!map[id]) {
      return { valid: false, reason: `チーム ${id} の情報が欠落しています。` };
    }
  }

  return { valid: true, byTeam: map as Record<TeamId, NovaTeamSnapshot> };
}

export type ObservationSummary = {
  state: "UNKNOWN" | "INCOMPLETE" | "ALL_CORRECT";
  submittedCount: number | null;
  correctCount: number | null;
  incorrectCount: number | null;
  unsubmittedCount: number | null;
  detail: string;
};

/**
 * 判定の対象にするチーム。
 *
 * QRから入場したチームだけを見る。参加していないチームを待つと、4チーム揃わない
 * セッションで台詞の連鎖が止まる。対象が1つも無いとき（Server未対応・記録ゼロ・
 * 壊れた値）は4チーム基準へ戻す。空集合に「全員達成」と答えると、誰も確認しない
 * まま自動再生が走ってしまう。
 */
export function judgedTeamIds(snapshot: NovaSnapshot): readonly TeamId[] {
  // snapshot は別ウィンドウ（出力画面）から届く。更新前のビルドで開いたままの画面は
  // このフィールドを持たないので、配列でなければ「分からない」として扱う。
  const participating: unknown = snapshot.participatingTeamIds;
  const scoped = Array.isArray(participating)
    ? CANONICAL_TEAMS.filter((id) => participating.includes(id))
    : [];
  return scoped.length > 0 ? scoped : CANONICAL_TEAMS;
}

export function summarizeObservations(snapshot: NovaSnapshot | null): ObservationSummary {
  if (!snapshot) {
    return {
      state: "UNKNOWN",
      submittedCount: null,
      correctCount: null,
      incorrectCount: null,
      unsubmittedCount: null,
      detail: "Server未同期（状態未取得）",
    };
  }

  const teamCheck = validateCanonicalTeamSet(snapshot.teams);
  if (!teamCheck.valid) {
    return {
      state: "UNKNOWN",
      submittedCount: null,
      correctCount: null,
      incorrectCount: null,
      unsubmittedCount: null,
      detail: teamCheck.reason,
    };
  }

  // 判定はQRから入場したチームだけで行う。参加していないチームは観測を出しようがなく、
  // 4チーム揃うまで待つと、それ以降の台詞（Q03以降）まで永久に進まない。
  // Server が送ってこない場合（null）は従来どおり4チームで見る。
  const judged = judgedTeamIds(snapshot);

  let correctCount = 0;
  let incorrectCount = 0;
  let unsubmittedCount = 0;
  let unknownCount = 0;

  for (const id of judged) {
    const st = teamCheck.byTeam[id].observationStatus;
    if (st === "UNKNOWN") unknownCount++;
    else if (st === "CORRECT") correctCount++;
    else if (st === "INCORRECT") incorrectCount++;
    else unsubmittedCount++;
  }

  if (unknownCount > 0) {
    return {
      state: "UNKNOWN",
      submittedCount: null,
      correctCount: null,
      incorrectCount: null,
      unsubmittedCount: null,
      detail: "Serverが小謎の観測状態(observation)に未対応のためUNKNOWN（未入力0件とは断定しません）",
    };
  }

  const submittedCount = correctCount + incorrectCount;
  const total = judged.length;
  const scope = judged.length === CANONICAL_TEAMS.length ? "全4チーム（A〜D）" : `参加 ${judged.join("・")}`;
  if (correctCount === total) {
    return {
      state: "ALL_CORRECT",
      submittedCount,
      correctCount,
      incorrectCount,
      unsubmittedCount,
      detail: `${scope}の最新観測が正解`,
    };
  }

  return {
    state: "INCOMPLETE",
    submittedCount,
    correctCount,
    incorrectCount,
    unsubmittedCount,
    detail: `小謎 正解 ${correctCount}/${total}（${scope}・入力済 ${submittedCount}/${total}・不正解 ${incorrectCount}・未入力 ${unsubmittedCount}）`,
  };
}

export function isCueConsumedInRun(run: NovaRun, cueId: NovaCueId, manifest?: NovaManifest): boolean {
  if (manifest?.combinedQ03WarningAndRepair && cueId === "Q03_REPAIR") {
    return isCueConsumedInRun(run, "Q03_WARNING");
  }
  return run.entries.some(
    (e) => e.cueId === cueId && (e.status === "COMPLETED" || e.status === "SKIPPED")
  );
}

/** Only the Server's committed timeout transition may bypass the puzzle-completion gates. */
export function isFinalTransmissionTimeout(snapshot: NovaSnapshot | null): boolean {
  return snapshot?.sessionStatus === "ACTIVE" &&
    snapshot.phase === "FINAL_TRANSMISSION" &&
    snapshot.finalTransmissionReason === "TIMEOUT" &&
    !snapshot.stopWaveEffectStarted && snapshot.gameClearedAt === null;
}

function isPhaseExpiredForCue(cueId: NovaCueId, currentPhase: Phase): boolean {
  const pOrder = PHASE_ORDER[currentPhase];
  switch (cueId) {
    case "Q01_INTRO":
    case "Q01_FILTER":
    case "Q01_POSITION":
    case "Q01_REPORT":
      return pOrder > PHASE_ORDER.OBSERVATION;
    case "Q02_ANALYSIS":
      return pOrder > PHASE_ORDER.ANALYSIS;
    case "Q03_WARNING":
    case "Q03_REPAIR":
    case "Q04_TRACE":
      return pOrder > PHASE_ORDER.INTERFERENCE;
    case "Q05_SOURCE":
    case "Q05_COUNTDOWN":
      return pOrder > PHASE_ORDER.FINAL_TRANSMISSION;
    default:
      return false;
  }
}

export function evaluateStopWaveSync(
  snapshot: NovaSnapshot | null,
  manifest: NovaManifest,
  nowMs: number
): NovaStopWaveSyncState {
  if (
    !snapshot ||
    !snapshot.stopWaveEffectStarted ||
    !snapshot.stopWaveEffectStartedAt ||
    !snapshot.stopWaveEffectEndsAt
  ) {
    return {
      reservationKey: null,
      startedAtMs: null,
      endsAtMs: null,
      phase: "NONE",
      seekOffsetSec: 0,
      countdownSuppressedReason: manifest.countdownSyncEnabled
        ? null
        : "カウントダウン同期はこのマニフェストでは無効",
    };
  }

  const startedAtMs = Date.parse(snapshot.stopWaveEffectStartedAt);
  const endsAtMs = Date.parse(snapshot.stopWaveEffectEndsAt);
  if (Number.isNaN(startedAtMs) || Number.isNaN(endsAtMs) || endsAtMs <= startedAtMs) {
    return {
      reservationKey: null,
      startedAtMs: null,
      endsAtMs: null,
      phase: "NONE",
      seekOffsetSec: 0,
      countdownSuppressedReason: "startedAt / endsAt の時刻形式が不正です",
    };
  }

  const reservationKey = `${snapshot.sessionId}:${snapshot.stopWaveEffectStartedAt}:${snapshot.stopWaveEffectEndsAt}`;
  const countdownItem = manifest.cues.find((c) => c.cueId === "Q05_COUNTDOWN");
  const sendMarkerMs = countdownItem?.sendMarkerMs ?? 6500;
  const prepMarginMs = 400;

  let countdownSuppressedReason: string | null = null;
  if (!manifest.countdownSyncEnabled) {
    countdownSuppressedReason = "カウントダウン同期はこのマニフェストでは無効";
  } else if (nowMs > startedAtMs - sendMarkerMs - prepMarginMs) {
    countdownSuppressedReason = `開始までの猶予が短いため、カウントダウンを途中の台詞から流して「送信！」を開始時刻に合わせます（残り猶予 ${Math.round(
      startedAtMs - nowMs
    )}ms < 頭から流すのに必要な ${sendMarkerMs + prepMarginMs}ms）`;
  }

  if (nowMs < startedAtMs) {
    return {
      reservationKey,
      startedAtMs,
      endsAtMs,
      phase: "WAITING",
      seekOffsetSec: 0,
      countdownSuppressedReason,
    };
  }

  if (nowMs < endsAtMs) {
    return {
      reservationKey,
      startedAtMs,
      endsAtMs,
      phase: "ACTIVE",
      seekOffsetSec: Math.max(0, (nowMs - startedAtMs) / 1000),
      countdownSuppressedReason,
    };
  }

  return {
    reservationKey,
    startedAtMs,
    endsAtMs,
    phase: "ENDED",
    seekOffsetSec: Math.max(0, (endsAtMs - startedAtMs) / 1000),
    countdownSuppressedReason,
  };
}

export function evaluateAllCues(params: {
  manifest: NovaManifest;
  run: NovaRun;
  snapshot: NovaSnapshot | null;
  localGates: NovaLocalGates;
  masterAutoArmed: boolean;
  cueAutoEnabled: Record<NovaAutoAllowedCueId, boolean>;
  autoHoldReasons: NovaAutoHoldReason[];
  /** 端末の現在時刻。停止波がもう始まったか（Q05_COUNTDOWN）を Server 時刻に直して見る。省略時は見ない */
  nowMs?: number;
}): {
  evaluations: Record<NovaCueId, NovaCueEvaluation>;
  nextCandidateCueId: NovaCueId | null;
} {
  const {
    manifest,
    run,
    snapshot,
    localGates,
    masterAutoArmed,
    cueAutoEnabled,
    autoHoldReasons,
    nowMs,
  } = params;

  const evaluations = {} as Record<NovaCueId, NovaCueEvaluation>;
  const obsSummary = summarizeObservations(snapshot);
  const teamSet = snapshot ? validateCanonicalTeamSet(snapshot.teams) : null;

  for (const cueId of NOVA_CUE_IDS) {
    const cueDef = manifest.cues.find((c) => c.cueId === cueId);
    const consumed = isCueConsumedInRun(run, cueId, manifest);
    const prereqId = cueDef?.prerequisiteCueId ?? null;
    const timeoutQ05 = cueId === "Q05_SOURCE" && isFinalTransmissionTimeout(snapshot);
    // 進行で「解析開始」を押したら、残りの観測案内を待たずに Q02 へ進む
    const analysisStarted = cueId === "Q02_ANALYSIS" && snapshot?.sessionStatus === "ACTIVE" && snapshot.phase === "ANALYSIS";
    const prereqMet = timeoutQ05 || analysisStarted || !prereqId || isCueConsumedInRun(run, prereqId, manifest);
    const reqGate: NovaLocalGateKey | null = cueDef?.requiresStaffConfirmation ?? null;
    const gateSatisfied = reqGate ? Boolean(localGates[reqGate]) : true;

    let condition: NovaConditionValue = "UNKNOWN";
    let reason = "";
    let waitingDetail = "";

    if (cueId === "Q01_INTRO") {
      // 進行の「ゲーム開始」と同時に流す。手動再生は条件を見ないので、リハーサルや通信断でも押せる
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "進行の「ゲーム開始」待ち（Server未接続）";
      } else if (snapshot.sessionStatus === "ACTIVE" && snapshot.phase === "OBSERVATION") {
        condition = "TRUE";
        reason = "ゲーム開始（sessionStatus=ACTIVE）を検出";
        waitingDetail = "条件成立（再生可能）";
      } else {
        condition = "FALSE";
        reason = `sessionStatus=${snapshot.sessionStatus}（ゲーム開始待ち）`;
        waitingDetail = "進行の「ゲーム開始」待ち";
      }
    } else if (cueId === "Q01_FILTER") {
      condition = prereqMet ? "TRUE" : "FALSE";
      reason = prereqMet ? "Q01導入完了・手動再生可能" : "Q01_INTRO の完了待ち";
      waitingDetail = "全員が観測ポイントに着いたことをスタッフ確認";
    } else if (cueId === "Q01_POSITION") {
      condition = prereqMet ? "TRUE" : "FALSE";
      reason = prereqMet ? "Q01フィルター案内完了・手動再生可能" : "Q01_FILTER の完了待ち";
      waitingDetail = "全チームの赤フィルター操作をスタッフ確認";
    } else if (cueId === "Q01_REPORT") {
      condition = prereqMet ? "TRUE" : "FALSE";
      reason = prereqMet ? "Q01位置案内完了・手動再生可能" : "Q01_POSITION の完了待ち";
      waitingDetail = "全チームの光る位置発見をスタッフ確認";
    } else if (cueId === "Q02_ANALYSIS") {
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "参加チームの小謎 全チーム正解待ち（Server未接続）";
      } else if (snapshot.sessionStatus !== "ACTIVE") {
        condition = "FALSE";
        reason = `sessionStatus が ACTIVE ではありません (${snapshot.sessionStatus})`;
        waitingDetail = "セッション開始（ACTIVE）待ち";
      } else if (snapshot.phase !== "OBSERVATION" && snapshot.phase !== "ANALYSIS") {
        condition = "FALSE";
        reason = `対象外フェーズ (${snapshot.phase})`;
        waitingDetail = "OBSERVATION / ANALYSIS フェーズ対象";
      } else if (snapshot.phase === "ANALYSIS") {
        // 揃わないまま進行で「解析開始」を押したときも、解析の台詞を流す
        condition = "TRUE";
        reason = "phase=ANALYSIS（解析開始）を検出";
        waitingDetail = "条件成立（再生可能）";
      } else if (run.serverRewinds?.some((rewind) => rewind.toPhase === "OBSERVATION")) {
        // 戻したときに全チーム正解のままなら、自動ではすぐまた解析へ進んでしまう。ここからは進行の判断に任せる
        condition = "FALSE";
        reason = "解析開始を取り消したため、全チーム正解でも自動では流しません";
        waitingDetail = "進行の「解析開始」待ち（取り消し後）";
      } else if (obsSummary.state === "UNKNOWN") {
        condition = "UNKNOWN";
        reason = obsSummary.detail;
        waitingDetail = obsSummary.detail;
      } else if (obsSummary.state === "ALL_CORRECT") {
        condition = "TRUE";
        reason = obsSummary.detail;
        waitingDetail = "条件成立（再生可能）";
      } else {
        condition = "FALSE";
        reason = obsSummary.detail;
        waitingDetail = obsSummary.detail;
      }
    } else if (cueId === "Q03_WARNING") {
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "未知信号（phase=INTERFERENCE）発火待ち（Server未接続）";
      } else if (snapshot.phase === "INTERFERENCE") {
        condition = "TRUE";
        reason = "Server phase=INTERFERENCE を検出";
        waitingDetail = "条件成立（再生可能）";
      } else {
        condition = "FALSE";
        reason = `現在 phase=${snapshot.phase}（INTERFERENCE 待ち）`;
        waitingDetail = "スタッフの未知信号イベント発火（phase=INTERFERENCE）待ち";
      }
    } else if (cueId === "Q03_REPAIR") {
      if (manifest.combinedQ03WarningAndRepair) {
        condition = isCueConsumedInRun(run, "Q03_WARNING", manifest) ? "TRUE" : "FALSE";
        reason = "Q03_WARNING と統合済み";
        waitingDetail = "Q03_WARNING に統合";
      } else {
        condition = prereqMet ? "TRUE" : "FALSE";
        reason = prereqMet ? "Q03_WARNING 完了（続けて再生可能）" : "Q03_WARNING の再生完了待ち";
        waitingDetail = "Q03_WARNING 完了待ち";
      }
    } else if (cueId === "Q04_TRACE") {
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "いずれかのチームの finalPuzzleUnlocked=true 待ち";
      } else if (snapshot.phase !== "INTERFERENCE") {
        condition = "FALSE";
        reason = `現在 phase=${snapshot.phase}（INTERFERENCE 対象）`;
        waitingDetail = "INTERFERENCE フェーズ対象";
      } else if (!teamSet || !teamSet.valid) {
        condition = "UNKNOWN";
        reason = teamSet ? teamSet.reason : "チーム情報不正";
        waitingDetail = reason;
      } else {
        const unlockedTeams = snapshot.teams
          .filter((t) => t.finalPuzzleUnlocked)
          .map((t) => t.teamId);
        if (unlockedTeams.length > 0) {
          condition = "TRUE";
          reason = `Prizm復旧完了チームあり（${unlockedTeams.join(", ")}）`;
          waitingDetail = prereqMet
            ? "条件成立（再生可能）"
            : "Q03_REPAIR（復旧説明）の完了後に再生可能";
        } else {
          condition = "FALSE";
          reason = "まだ finalPuzzleUnlocked=true のチームがありません";
          waitingDetail = "いずれかのチームのPrizm復旧（finalPuzzleUnlocked）待ち";
        }
      }
    } else if (cueId === "Q05_SOURCE") {
      if (timeoutQ05) {
        condition = "TRUE";
        reason = "Serverの制限時間切れにより最終送信へ移行しました";
        waitingDetail = "大謎・Q04の完了を待たずQ05の説明へ進みます";
      } else if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "全4チームの coordinatesRevealed=true 待ち";
      } else if (snapshot.phase !== "INTERFERENCE" && snapshot.phase !== "FINAL_TRANSMISSION") {
        condition = "FALSE";
        reason = `現在 phase=${snapshot.phase}`;
        waitingDetail = "A〜D全チームの大謎完了（coordinatesRevealed）待ち";
      } else if (!teamSet || !teamSet.valid) {
        condition = "UNKNOWN";
        reason = teamSet ? teamSet.reason : "チーム情報不正";
        waitingDetail = reason;
      } else {
        // 小謎と同じく参加チームだけで見る。ここを4固定のままにすると、
        // 2チームのセッションでは Q05_SOURCE から先（Q06_ENDING まで）が止まる。
        const judged = judgedTeamIds(snapshot);
        const inScope = snapshot.teams.filter((t) => judged.includes(t.teamId));
        const revealedTeams = inScope.filter((t) => t.coordinatesRevealed);
        const readyTeams = inScope.filter((t) => t.ready);
        const total = judged.length;
        const scope = total === CANONICAL_TEAMS.length ? "全4チーム（A〜D）" : `参加 ${judged.join("・")}`;
        if (revealedTeams.length === total) {
          condition = "TRUE";
          reason = `${scope}の coordinatesRevealed が true（座標入力READY: ${readyTeams.length}/${total}）`;
          waitingDetail = prereqMet ? "条件成立（再生可能）" : "Q04_TRACE 完了待ち";
        } else {
          condition = "FALSE";
          reason = `大謎完了(coordinatesRevealed) ${revealedTeams.length}/${total}（READY ${readyTeams.length}/${total} と区別。Serverの時間切れ通知でもQ05へ進みます）`;
          waitingDetail = localGates.q05TimeLimitRescueConfirmed
            ? `時間救済確認済み（大謎完了 ${revealedTeams.length}/${total}・スタッフ手動判断で再生可能）`
            : `${scope}の coordinatesRevealed 待ち（現在 ${revealedTeams.length}/${total}）`;
        }
      }
    } else if (cueId === "Q05_SEND_GUIDE") {
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続";
        waitingDetail = "phase=FINAL_TRANSMISSION 待ち";
      } else if (snapshot.phase === "FINAL_TRANSMISSION") {
        condition = "TRUE";
        reason = "phase=FINAL_TRANSMISSION";
        waitingDetail = "条件成立（再生可能）";
      } else {
        condition = "FALSE";
        reason = `現在 phase=${snapshot.phase}（FINAL_TRANSMISSION 待ち）`;
        waitingDetail = "進行での「停止波ボタン表示 (FINAL_TRANSMISSION)」実行待ち";
      }
    } else if (cueId === "Q05_COUNTDOWN") {
      // 進行の「停止波演出」で Server が開始時刻を予約したら流す。「送信！」を開始時刻に重ねるのは上映画面
      const startedAtMs = Date.parse(snapshot?.stopWaveEffectStartedAt ?? "");
      const serverNowMs = nowMs === undefined ? null : novaServerNow(snapshot?.serverClock, nowMs, nowMs);
      if (!manifest.countdownSyncEnabled) {
        condition = "UNKNOWN";
        reason = "停止波カウントダウンはこのマニフェストでは無効";
        waitingDetail = "無効（送信案内のあと、スタッフが会場で合図する）";
      } else if (!snapshot) {
        condition = "UNKNOWN";
        reason = "Server未接続（手動再生は可能）";
        waitingDetail = "進行の「停止波演出」待ち（Server未接続）";
      } else if (!snapshot.stopWaveEffectStarted || Number.isNaN(startedAtMs)) {
        condition = "FALSE";
        reason = "停止波演出（STOP_WAVE_EFFECT_STARTED）が未予約です";
        waitingDetail = "進行の「停止波演出」待ち（押すと「送信！」を停止波の開始時刻に合わせて喋る）";
      } else if (serverNowMs !== null && serverNowMs >= startedAtMs) {
        condition = "FALSE";
        reason = `停止波はすでに始まっています（${snapshot.stopWaveEffectStartedAt}）。遅れて自動では流しません`;
        waitingDetail = "停止波の開始後（カウントダウンは自動で流さない）";
      } else {
        condition = "TRUE";
        reason = `停止波の開始時刻（${snapshot.stopWaveEffectStartedAt}）に「送信！」を合わせて再生`;
        waitingDetail = prereqMet ? "条件成立（再生可能）" : "送信案内（前半）の完了後に再生";
      }
    } else if (cueId === "Q05_EFFECT") {
      if (snapshot?.stopWaveEffectStarted && snapshot.stopWaveEffectStartedAt && snapshot.stopWaveEffectEndsAt) {
        condition = "TRUE";
        reason = `共通時刻追従 (${snapshot.stopWaveEffectStartedAt} 〜 ${snapshot.stopWaveEffectEndsAt})`;
        waitingDetail = "共通時刻レーンで動作";
      } else {
        condition = "FALSE";
        reason = "停止波演出（STOP_WAVE_EFFECT_STARTED）未開始";
        waitingDetail = "停止波演出の開始時刻（startedAt/endsAt）待ち";
      }
    } else if (cueId === "Q05_SUCCESS") {
      // 停止波の演出が終わると Server が gameClearedAt を確定する。そこで続けて流す
      if (!snapshot) {
        condition = "UNKNOWN";
        reason = localGates.q05ManualSuccessWithoutServerConfirmed
          ? "Server未確認・スタッフ現場確認による手動再生許可済み"
          : "Server未接続（gameClearedAt 未確認）";
        waitingDetail = "Serverの gameClearedAt 確定待ち";
      } else if (snapshot.gameClearedAt !== null) {
        condition = "TRUE";
        reason = `gameClearedAt 確認済み (${snapshot.gameClearedAt})`;
        waitingDetail = "条件成立（再生可能）";
      } else {
        condition = "FALSE";
        reason = "gameClearedAt がまだ null です（動画終了や endsAt だけでは再生しません）";
        waitingDetail = "停止波演出の終了（Serverの gameClearedAt 確定）待ち";
      }
    } else if (cueId === "Q06_ENDING") {
      const q05SuccessDone = isCueConsumedInRun(run, "Q05_SUCCESS", manifest);
      condition = q05SuccessDone ? "TRUE" : "FALSE";
      reason = q05SuccessDone
        ? "Q05_SUCCESS 完了・続けて退出案内を再生可能"
        : "Q05_SUCCESS（ミッション完了台詞）の完了待ち";
      waitingDetail = q05SuccessDone
        ? "条件成立（再生可能）"
        : "Q05_SUCCESS の完了待ち";
    }

    let candidateStatus: NovaCandidateStatus = "BLOCKED";
    if (consumed) {
      candidateStatus = "CONSUMED";
    } else if (cueId === "Q05_COUNTDOWN" && !manifest.countdownSyncEnabled) {
      candidateStatus = "BLOCKED";
    } else if (snapshot && isPhaseExpiredForCue(cueId, snapshot.phase)) {
      candidateStatus = "EXPIRED";
      reason = `フェーズ進行により期限切れ（現在: ${snapshot.phase}）— 逆戻り再生はしません`;
    } else if (prereqMet && condition === "TRUE" && gateSatisfied) {
      candidateStatus = "ELIGIBLE";
    } else {
      candidateStatus = "BLOCKED";
    }

    const isAutoTarget = (NOVA_AUTO_CUE_IDS as readonly string[]).includes(cueId);
    const cueAutoOn = isAutoTarget
      ? Boolean(cueAutoEnabled[cueId as NovaAutoAllowedCueId])
      : false;
    const hasInterruptedEntry = run.entries.some(
      (e) => e.cueId === cueId && e.status === "INTERRUPTED"
    );
    const canAutoPlay =
      isAutoTarget &&
      cueAutoOn &&
      !hasInterruptedEntry &&
      masterAutoArmed &&
      autoHoldReasons.length === 0 &&
      candidateStatus === "ELIGIBLE" &&
      condition === "TRUE" &&
      gateSatisfied;

    if (!consumed && hasInterruptedEntry) {
      waitingDetail = "中断済みのため自動再演しません。スタッフが再演またはSKIPしてください";
      reason = waitingDetail;
    }

    evaluations[cueId] = {
      cueId,
      condition,
      candidateStatus,
      reason,
      waitingDetail,
      requiresLocalGate: reqGate,
      localGateSatisfied: gateSatisfied,
      canAutoPlay,
    };
  }

  // Determine the next primary sequential cue candidate (excluding Q05_COUNTDOWN when disabled and Q05_EFFECT which is on the sync lane)
  let nextCandidateCueId: NovaCueId | null = null;
  for (const cueId of NOVA_CUE_IDS) {
    if (cueId === "Q05_COUNTDOWN" && !manifest.countdownSyncEnabled) continue;
    if (cueId === "Q05_EFFECT") continue;
    if (manifest.combinedQ03WarningAndRepair && cueId === "Q03_REPAIR") continue;

    const ev = evaluations[cueId];
    if (ev.candidateStatus === "CONSUMED" || ev.candidateStatus === "EXPIRED") {
      continue;
    }
    nextCandidateCueId = cueId;
    break;
  }

  return { evaluations, nextCandidateCueId };
}
