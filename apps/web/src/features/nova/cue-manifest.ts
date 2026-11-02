import {
  NOVA_CUE_IDS,
  NOVA_IDLE_IDS,
  type NovaAssetInspectionItem,
  type NovaAssetInspectionReport,
  type NovaCueId,
  type NovaIdleId,
  type NovaManifest,
} from "./model.ts";

export const DEFAULT_NOVA_MANIFEST: NovaManifest = {
  manifestVersion: "2026-11-03-v1",
  isProductionAsset: true,
  description: "まちかね祭2026 NOVA進行用 標準素材マニフェスト（制限時間18分確定版・停止波カウントダウン無効）",
  combinedQ03WarningAndRepair: false,
  countdownSyncEnabled: false,
  cues: [
    {
      cueId: "Q01_INTRO",
      phaseLabel: "Q01",
      title: "研究員への依頼・初回観測（導入）",
      shortSummary: "ようこそアステリア・ラボへ／Prizm説明／観測ポイントへ移動",
      scriptExcerpt:
        "ようこそ、アステリア・ラボへ。私は、研究をお手伝いするAI、ノヴァです。……まずは、私と一緒にPrizmを使ってみましょう。床にある観測ポイントの目印まで進んで、この物質を画面に映してください。",
      filename: "Q01_INTRO.mp4",
      expectedDurationSec: 47.9,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["OBSERVATION"],
      prerequisiteCueId: null,
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q01_FILTER",
      phaseLabel: "Q01",
      title: "初回観測① 赤いフィルターの選択案内",
      shortSummary: "赤いフィルターを選んでください（操作待ち）",
      scriptExcerpt:
        "フィルターを変えると、見えるものが変わります。皆さん一緒に、赤いフィルターを選んでください。……物質の表面に、光の線は見えましたか。",
      filename: "Q01_FILTER.mp4",
      expectedDurationSec: 12.8,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["OBSERVATION"],
      prerequisiteCueId: "Q01_INTRO",
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q01_POSITION",
      phaseLabel: "Q01",
      title: "初回観測② 観測位置の移動案内",
      shortSummary: "物質の周りを歩いて、模様がいちばん光る場所を探す",
      scriptExcerpt:
        "次は、見る場所を変えます。物質の周りをゆっくり歩いて、模様がいちばんはっきり光る場所を探してください。見る角度によって、光の強さが変わります。",
      filename: "Q01_POSITION.mp4",
      expectedDurationSec: 13.3,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["OBSERVATION"],
      prerequisiteCueId: "Q01_FILTER",
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q01_REPORT",
      phaseLabel: "Q01",
      title: "初回観測③ ラボサイトへの観測結果登録",
      shortSummary: "強く光る場所を見つけたらラボサイトに登録",
      scriptExcerpt:
        "強く光る場所を見つけたら、その観測位置をラボサイトに登録してください。",
      filename: "Q01_REPORT.mp4",
      expectedDurationSec: 6.7,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["OBSERVATION"],
      prerequisiteCueId: "Q01_POSITION",
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q02_ANALYSIS",
      phaseLabel: "Q02",
      title: "観測結果の解析・外から届く信号への反応",
      shortSummary: "全チーム報告確認・物質の光は外から届く信号に反応",
      scriptExcerpt:
        "全チームの報告を確認しました。フィルターと見る場所を変えると、この物質の反応を調べられることが分かりましたね。……集まった結果を分析しました。この物質の光は、外から届く信号に反応しているようです。",
      filename: "Q02_ANALYSIS.mp4",
      expectedDurationSec: 17.0,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["OBSERVATION", "ANALYSIS"],
      prerequisiteCueId: "Q01_REPORT",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q03_WARNING",
      phaseLabel: "Q03",
      title: "新信号検出・未知信号の受信・18分自動遮断の警告",
      shortSummary: "（無言3秒）新しい信号を検出・未知信号受信・Prizm異常・18分後に保護機構で自動遮断",
      scriptExcerpt:
        "（無言3秒：警告音・警告灯）……新しい信号を検出しました。……正体の分からない信号を受け取りました。でも、大丈夫です。……新しい異常を確認しました。信号の影響で、Prizmがうまく動いていません。保護機構が作動しました。18分後、安全のため観測システムを自動で遮断します。",
      filename: "Q03_WARNING.mp4",
      expectedDurationSec: 44.3,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q02_ANALYSIS",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q03_REPAIR",
      phaseLabel: "Q03",
      title: "マル秘資料・波長と感度の設定復旧案内",
      shortSummary: "『マル秘』資料を開き、『波長』と『感度』を入力",
      scriptExcerpt:
        "信号の干渉で、私のデータベースから復旧方法にアクセスできなくなってしまいました。でも、机の上にある紙の記録なら無事なはずです。今は緊急時なので、『マル秘』と書かれた資料を開いてください。Prizmの設定を直しましょう。変えるのは、画面にある『波長』と『感度』の2つです。",
      filename: "Q03_REPAIR.mp4",
      expectedDurationSec: 44.7,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_WARNING",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q04_TRACE",
      phaseLabel: "Q04",
      title: "信号源の逆探知・観測方法2の案内",
      shortSummary: "復旧チーム確認・表面の模様から逆探知・資料『観測方法2』",
      scriptExcerpt:
        "Prizmが直ったチームを確認しました。使えるようになったチームから、物質の表面をもう一度調べてください。強い信号に反応して、表面に模様が浮かび上がっています。……同じ間隔で繰り返しているときの観測方法は、資料の『観測方法2』に書いてあるはずです。",
      filename: "Q04_TRACE.mp4",
      expectedDurationSec: 34.1,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_REPAIR",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    // 残り時間のお知らせ。台詞の合間に挟む（conditions.ts の NOVA_TIME_LEFT_THRESHOLD_SEC）。
    // 上映画面は 3D Nova の音声（scenes_manifest.json の同名の場面）で喋る。MP4 は作らない。
    {
      cueId: "TIME_LEFT_10",
      phaseLabel: "残り時間",
      title: "残り時間のお知らせ（残り10分）",
      shortSummary: "残り10分で、台詞の合間に案内",
      scriptExcerpt: "観測システムの自動遮断まで、残り10分です。",
      filename: "TIME_LEFT_10.mp4",
      expectedDurationSec: 4.5,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_WARNING",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
      optionalAsset: true,
    },
    {
      cueId: "TIME_LEFT_05",
      phaseLabel: "残り時間",
      title: "残り時間のお知らせ（残り5分）",
      shortSummary: "残り5分で、台詞の合間に案内",
      scriptExcerpt: "自動遮断まで、残り5分です。急いでください。",
      filename: "TIME_LEFT_05.mp4",
      expectedDurationSec: 4.5,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_WARNING",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
      optionalAsset: true,
    },
    {
      cueId: "TIME_LEFT_03",
      phaseLabel: "残り時間",
      title: "残り時間のお知らせ（残り3分）",
      shortSummary: "残り3分で、台詞の合間に案内",
      scriptExcerpt: "残り3分です。信号源の特定を急ぎましょう。",
      filename: "TIME_LEFT_03.mp4",
      expectedDurationSec: 4.5,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_WARNING",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
      optionalAsset: true,
    },
    {
      cueId: "TIME_LEFT_01",
      phaseLabel: "残り時間",
      title: "残り時間のお知らせ（残り1分）",
      shortSummary: "残り1分で、台詞の合間に案内",
      scriptExcerpt: "観測システムの自動遮断まで、あと1分です！",
      filename: "TIME_LEFT_01.mp4",
      expectedDurationSec: 4.5,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE"],
      prerequisiteCueId: "Q03_WARNING",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
      optionalAsset: true,
    },
    {
      cueId: "Q05_SOURCE",
      phaseLabel: "Q05",
      title: "信号源の判明（ケンタウルス座）・停止波の準備",
      shortSummary: "プロキシマ・ケンタウリb特定・ラボサイトの座標へ停止波を送る準備",
      scriptExcerpt:
        "Prizmの画面で、逆探知の完了を確認しました！浮かび上がった模様は、ケンタウルス座という星座の形を表していたのですね。信号が来たのは、プロキシマ・ケンタウリbの方向です。……一刻も早く信号を止めるため、『停止波』を送りましょう！",
      filename: "Q05_SOURCE.mp4",
      expectedDurationSec: 30.0,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["INTERFERENCE", "FINAL_TRANSMISSION"],
      prerequisiteCueId: "Q04_TRACE",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q05_SEND_GUIDE",
      phaseLabel: "Q05",
      title: "停止波送信の案内・カウントダウン",
      shortSummary: "合図に合わせて送信ボタンを押す案内・「3、2、1……送信！」",
      scriptExcerpt:
        "全チームの準備を確認しました。私の合図に合わせて、送信ボタンを押してください。停止波の送信を開始します。3、2、1……送信！",
      filename: "Q05_SEND_GUIDE.mp4",
      expectedDurationSec: 15.0,
      afterIdleId: "IDLE_ALERT",
      validPhases: ["FINAL_TRANSMISSION"],
      prerequisiteCueId: "Q05_SOURCE",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
    {
      cueId: "Q05_COUNTDOWN",
      phaseLabel: "Q05",
      title: "停止波同時送信カウントダウン（無効・Q05_SEND_GUIDE に含む）",
      shortSummary: "「3、2、1……送信！」（※停止波と同期させる単独再生は無効。通常は Q05_SEND_GUIDE の続きで喋る）",
      scriptExcerpt: "それでは、私の合図で送信ボタンを押してください。いきますよ。3、2、1……送信！",
      filename: "Q05_COUNTDOWN.mp4",
      expectedDurationSec: 8.5,
      afterIdleId: "IDLE_POST_EFFECT",
      validPhases: ["FINAL_TRANSMISSION"],
      prerequisiteCueId: "Q05_SEND_GUIDE",
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
      sendMarkerMs: 6500,
      optionalAsset: true,
    },
    {
      cueId: "Q05_EFFECT",
      phaseLabel: "Q05",
      title: "停止波送信中演出（無言・共通時刻追従レーン）",
      shortSummary: "startedAt〜endsAtの15秒間に追従する無言演出",
      scriptExcerpt: "（無言演出：停止波送信中）",
      filename: "Q05_EFFECT.mp4",
      expectedDurationSec: 15.0,
      afterIdleId: "IDLE_POST_EFFECT",
      validPhases: ["FINAL_TRANSMISSION", "FINISHED"],
      prerequisiteCueId: "Q05_SEND_GUIDE",
      supportsAutoToggle: false,
      requiresStaffConfirmation: null,
      optionalAsset: true,
    },
    {
      cueId: "Q05_SUCCESS",
      phaseLabel: "Q05",
      title: "信号停止確認・ミッション完了",
      shortSummary: "干渉波の停止・Prizm正常復帰・ミッション完了",
      scriptExcerpt:
        "……干渉していた信号が止まりました。Prizmの動作も正常に戻っています。物質の反応も安定しました。皆さん、ミッション完了です！",
      filename: "Q05_SUCCESS.mp4",
      expectedDurationSec: 16.0,
      afterIdleId: "IDLE_NORMAL",
      validPhases: ["FINAL_TRANSMISSION", "FINISHED"],
      prerequisiteCueId: "Q05_SEND_GUIDE",
      supportsAutoToggle: true,
      requiresStaffConfirmation: "q05SuccessDeviceStableConfirmed",
    },
    {
      cueId: "Q06_ENDING",
      phaseLabel: "Q06",
      title: "エンディング・退出案内",
      shortSummary: "研究記録への登録報告・お礼・退出の案内",
      scriptExcerpt:
        "……皆さんの観測のおかげで、大きな手がかりが見つかりました。今日の発見と、研究員としての皆さんの協力を、アステリア・ラボの研究記録に登録しました。……本日はアステリア・ラボの調査にご参加いただき、ありがとうございました。",
      filename: "Q06_ENDING.mp4",
      expectedDurationSec: 40.3,
      afterIdleId: "IDLE_WAVE_END",
      validPhases: ["FINISHED", "FINAL_TRANSMISSION"],
      prerequisiteCueId: "Q05_SUCCESS",
      supportsAutoToggle: true,
      requiresStaffConfirmation: null,
    },
  ],
  idles: [
    {
      idleId: "IDLE_NORMAL",
      title: "通常待機ループ（無言）",
      filename: "IDLE_NORMAL.mp4",
      expectedDurationSec: 8.0,
    },
    {
      idleId: "IDLE_ALERT",
      title: "緊急時待機ループ（無言・赤背景）",
      filename: "IDLE_ALERT.mp4",
      expectedDurationSec: 8.0,
    },
    {
      idleId: "IDLE_POST_EFFECT",
      title: "停止波送信後・判定待ち待機（無言）",
      filename: "IDLE_POST_EFFECT.mp4",
      expectedDurationSec: 8.0,
    },
    {
      idleId: "IDLE_WAVE_END",
      title: "終了後・見送り待機ループ（無言）",
      filename: "IDLE_WAVE_END.mp4",
      expectedDurationSec: 8.0,
    },
  ],
};

export function findCueManifestItem(manifest: NovaManifest, cueId: NovaCueId) {
  return manifest.cues.find((c) => c.cueId === cueId) ?? null;
}

export function validateManifestJson(raw: unknown): { ok: true; manifest: NovaManifest } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "manifest.json がオブジェクトではありません。" };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.manifestVersion !== "string" || obj.manifestVersion.trim() === "") {
    return { ok: false, error: "manifestVersion が未指定です。" };
  }
  if (!Array.isArray(obj.cues) || obj.cues.length === 0) {
    return { ok: false, error: "cues 配列が空または不正です。" };
  }
  if (!Array.isArray(obj.idles) || obj.idles.length === 0) {
    return { ok: false, error: "idles 配列が空または不正です。" };
  }

  for (const cue of obj.cues) {
    if (!cue || typeof cue !== "object") {
      return { ok: false, error: "cue 定義が不正です。" };
    }
    const c = cue as Record<string, unknown>;
    if (typeof c.cueId !== "string" || !NOVA_CUE_IDS.includes(c.cueId as NovaCueId)) {
      return { ok: false, error: `未知の cueId です: ${String(c.cueId)}` };
    }
    if (typeof c.filename !== "string" || c.filename.trim() === "") {
      return { ok: false, error: `${c.cueId} の filename が不正です。` };
    }
    if (/^[a-zA-Z]:\\|^\/Users\/|^\/home\//.test(c.filename)) {
      return { ok: false, error: `${c.cueId} の filename に個人PCの絶対パスが含まれています: ${c.filename}` };
    }
  }

  for (const idle of obj.idles) {
    if (!idle || typeof idle !== "object") {
      return { ok: false, error: "idle 定義が不正です。" };
    }
    const idl = idle as Record<string, unknown>;
    if (typeof idl.idleId !== "string" || !NOVA_IDLE_IDS.includes(idl.idleId as NovaIdleId)) {
      return { ok: false, error: `未知の idleId です: ${String(idl.idleId)}` };
    }
    if (typeof idl.filename !== "string" || idl.filename.trim() === "") {
      return { ok: false, error: `${idl.idleId} の filename が不正です。` };
    }
  }

  return {
    ok: true,
    manifest: {
      manifestVersion: obj.manifestVersion,
      isProductionAsset: Boolean(obj.isProductionAsset),
      description: typeof obj.description === "string" ? obj.description : "",
      combinedQ03WarningAndRepair: Boolean(obj.combinedQ03WarningAndRepair),
      countdownSyncEnabled: Boolean(obj.countdownSyncEnabled),
      cues: obj.cues as NovaManifest["cues"],
      idles: obj.idles as NovaManifest["idles"],
    },
  };
}

/**
 * 1ファイルずつ順番にSHA-256を計算する（全動画を一括ArrayBuffer化しない）。
 */
export async function computeFileSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export type ProbeVideoMetaFn = (file: File) => Promise<{ decodable: boolean; durationSec: number | null; error?: string }>;

/**
 * 選択されたローカルFile群をマニフェストと照合・検査する。
 * 欠落・同名重複・バイトサイズ・長さ・デコード可否・（指定時）順次SHA-256を確認する。
 */
export async function inspectSelectedAssets(
  manifest: NovaManifest,
  files: File[],
  probeVideo: ProbeVideoMetaFn,
  options?: { verifySha256?: boolean }
): Promise<{
  report: NovaAssetInspectionReport;
  fileMap: Map<string, File>;
}> {
  const countsByName = new Map<string, number>();
  const fileByName = new Map<string, File>();

  for (const f of files) {
    const baseName = f.name.trim();
    countsByName.set(baseName, (countsByName.get(baseName) ?? 0) + 1);
    fileByName.set(baseName, f);
  }

  const items: NovaAssetInspectionItem[] = [];
  const errors: string[] = [];

  const requiredEntries: Array<{
    key: string;
    filename: string;
    required: boolean;
    expectedByteSize?: number;
    expectedDurationSec?: number;
    sha256?: string;
  }> = [];

  for (const cue of manifest.cues) {
    if (manifest.combinedQ03WarningAndRepair && cue.cueId === "Q03_REPAIR") {
      continue;
    }
    const isCountdownDisabled = cue.cueId === "Q05_COUNTDOWN" && !manifest.countdownSyncEnabled;
    const required = !cue.optionalAsset && !isCountdownDisabled;
    requiredEntries.push({
      key: cue.cueId,
      filename: cue.filename,
      required,
      expectedByteSize: cue.expectedByteSize,
      expectedDurationSec: cue.expectedDurationSec,
      sha256: cue.sha256,
    });
  }

  // IDLE_NORMAL is strictly required; other idles can fallback to IDLE_NORMAL if not provided separately
  for (const idle of manifest.idles) {
    requiredEntries.push({
      key: idle.idleId,
      filename: idle.filename,
      required: idle.idleId === "IDLE_NORMAL",
      expectedByteSize: idle.expectedByteSize,
      expectedDurationSec: idle.expectedDurationSec,
      sha256: idle.sha256,
    });
  }

  for (const entry of requiredEntries) {
    const count = countsByName.get(entry.filename) ?? 0;
    const duplicate = count > 1;
    const file = fileByName.get(entry.filename) ?? null;

    if (duplicate) {
      errors.push(`同名ファイルが重複しています: ${entry.filename}`);
    }

    if (!file) {
      if (entry.required) {
        errors.push(`必須素材ファイルが不足しています: ${entry.key} (${entry.filename})`);
      }
      items.push({
        key: entry.key,
        filename: entry.filename,
        required: entry.required,
        found: false,
        duplicate,
        byteSize: null,
        sizeMatched: !entry.required,
        durationSec: null,
        durationMatched: !entry.required,
        decodable: false,
        sha256: null,
        shaMatched: !entry.required,
        error: entry.required ? "ファイル未選択" : null,
      });
      continue;
    }

    const byteSize = file.size;
    const sizeMatched =
      entry.expectedByteSize === undefined || entry.expectedByteSize === byteSize;
    if (!sizeMatched) {
      errors.push(
        `${entry.key} (${entry.filename}) のサイズが一致しません: 期待=${entry.expectedByteSize}B, 実際=${byteSize}B`
      );
    }

    let shaHex: string | null = null;
    let shaMatched = true;
    if (entry.sha256 && options?.verifySha256 !== false) {
      shaHex = await computeFileSha256Hex(file);
      shaMatched = shaHex.toLowerCase() === entry.sha256.toLowerCase();
      if (!shaMatched) {
        errors.push(`${entry.key} (${entry.filename}) のSHA-256が一致しません。`);
      }
    }

    const probe = await probeVideo(file);
    const durationMatched =
      probe.durationSec !== null &&
      probe.durationSec > 0.1 &&
      (entry.expectedDurationSec === undefined ||
        Math.abs(probe.durationSec - entry.expectedDurationSec) <= Math.max(5.0, entry.expectedDurationSec * 0.35));

    if (!probe.decodable) {
      errors.push(`${entry.key} (${entry.filename}) をデコードできません: ${probe.error ?? "不明なエラー"}`);
    }

    items.push({
      key: entry.key,
      filename: entry.filename,
      required: entry.required,
      found: true,
      duplicate,
      byteSize,
      sizeMatched,
      durationSec: probe.durationSec,
      durationMatched,
      decodable: probe.decodable,
      sha256: shaHex,
      shaMatched,
      error: probe.error ?? null,
    });
  }

  return {
    report: {
      manifestVersion: manifest.manifestVersion,
      isProductionAsset: manifest.isProductionAsset,
      ready: errors.length === 0,
      checkedAt: Date.now(),
      items,
      errors,
    },
    fileMap: fileByName,
  };
}
