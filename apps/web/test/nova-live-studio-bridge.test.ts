import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_NOVA_MANIFEST } from "../src/features/nova/cue-manifest.ts";
import {
  alignCountdownToStopWave,
  buildLiveCuePlayPlan,
  Q03_WARNING_START_DELAY_MS,
  type LiveStudioSceneData,
} from "../src/features/nova/live-studio-bridge.ts";

const scenes = JSON.parse(
  readFileSync(new URL("../public/nova/scenes_manifest.json", import.meta.url), "utf8")
) as LiveStudioSceneData[];

function captions(plan: ReturnType<typeof buildLiveCuePlayPlan>) {
  return plan?.sceneData.chunks.map((c) => c.caption.replace(/\s/g, "")) ?? [];
}

function scene(id: string) {
  const s = scenes.find((sc) => sc.id === id);
  assert.ok(s);
  return s;
}

/** 前の台詞の声が終わってから 0.1 秒後。次の台詞の声の頭より十分手前 */
const Q02_SPLIT = scene("Q02_analysis").chunks[1].speech_end + 0.1;
const Q03_SPLIT = scene("Q03_alert").chunks[6].speech_end + 0.1;
const Q05_SPLIT = scene("Q05_2_transmit").chunks[0].speech_end + 0.1;

test("音声を分ける切れ目は、次の台詞の声の頭より 0.3 秒以上手前の無音にある", () => {
  for (const [id, next] of [["Q02_analysis", 2], ["Q03_alert", 7], ["Q05_2_transmit", 1]] as const) {
    const c = scene(id).chunks;
    const split = c[next - 1].speech_end + 0.1;
    assert.ok(c[next].start - split >= 0.3, `${id} の切れ目 ${split} が次の声 ${c[next].start} に近い`);
  }
});

test("Q02_ANALYSIS は「外から届く信号に反応しているようです。」で止まる", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q02_ANALYSIS");
  assert.ok(plan);
  const lines = captions(plan);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /外から届く信号に反応しているようです。/);
  assert.equal(plan.secondSegment, undefined);
  assert.ok(Math.abs(plan.durationSec - Q02_SPLIT) < 0.001);
  assert.ok(plan.sceneData.chunks.every((c) => c.end <= plan.durationSec));
});

test("Q05_SEND_GUIDE は「送信ボタンを押してください。」で止まり、続きは Q05_COUNTDOWN で喋る", () => {
  const guide = buildLiveCuePlayPlan(scenes, "Q05_SEND_GUIDE");
  assert.ok(guide);
  assert.equal(guide.audioStartSec, 0);
  assert.ok(Math.abs(guide.audioEndSec - Q05_SPLIT) < 0.001);
  assert.deepEqual(guide.sceneData.chunks.map((c) => c.monitor_stage), ["TRANSMIT_STANDBY"]);
  assert.match(captions(guide)[0], /送信ボタンを押してください。/);

  const countdown = buildLiveCuePlayPlan(scenes, "Q05_COUNTDOWN");
  assert.ok(countdown);
  const s = scene("Q05_2_transmit");
  assert.ok(Math.abs(countdown.audioStartSec - Q05_SPLIT) < 0.001);
  assert.equal(countdown.audioEndSec, s.duration);
  const stages = countdown.sceneData.chunks.map((c) => c.monitor_stage);
  assert.deepEqual(stages, ["TRANSMIT_READY", "COUNT_3", "COUNT_2", "COUNT_1", "TRANSMIT_FIRE"]);
  assert.match(captions(countdown)[0], /停止波の送信を開始します。/);
  assert.match(captions(countdown).at(-1) ?? "", /送信！/);

  // マニフェストの sendMarkerMs は、後半の頭から「送信！」までと一致させる
  const fire = countdown.sceneData.chunks.at(-1)!;
  const marker = DEFAULT_NOVA_MANIFEST.cues.find((c) => c.cueId === "Q05_COUNTDOWN")?.sendMarkerMs ?? 0;
  assert.ok(Math.abs(fire.start * 1000 - marker) < 5, `sendMarkerMs ${marker} と「送信！」${fire.start}s がずれている`);
  // Server は押してから7秒後に開始する。頭から流して余裕が残る長さか
  assert.ok(marker + 400 < 7_000);
});

test("「送信！」が停止波の開始時刻に重なるよう、カウントダウンの待ち時間と流し始めを決める", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q05_COUNTDOWN");
  assert.ok(plan);
  const chunks = plan.sceneData.chunks;
  const fire = chunks.at(-1)!.start;
  const landing = (aligned: { startPositionSec: number; startDelayMs: number }) =>
    aligned.startDelayMs / 1000 + (fire - aligned.startPositionSec);

  // 押してから7秒後の開始に、200ms 遅れて届いた: 頭から流し、余りを待つ
  const normal = alignCountdownToStopWave(plan.sceneData, fire, 6_800);
  assert.equal(normal.startPositionSec, 0);
  assert.ok(normal.startDelayMs > 0);
  assert.ok(Math.abs(landing(normal) - 6.8) < 0.002);

  // 猶予が足りないときは、間に合う台詞の頭から流す（言葉の途中からは喋らない）
  for (const leadMs of [5_000, 3_000, 1_500, 500]) {
    const late = alignCountdownToStopWave(plan.sceneData, fire, leadMs);
    assert.ok(chunks.some((c) => Math.abs(c.start - late.startPositionSec) < 0.001), `${leadMs}ms`);
    assert.ok(late.startDelayMs >= 0);
    assert.ok(Math.abs(landing(late) - leadMs / 1000) < 0.002, `${leadMs}ms で「送信！」がずれる`);
  }
  assert.ok(alignCountdownToStopWave(plan.sceneData, fire, 5_000).startPositionSec > 0, "「停止波の送信を開始します。」を飛ばす");

  // 開始時刻を過ぎていれば「送信！」だけ
  const past = alignCountdownToStopWave(plan.sceneData, fire, -300);
  assert.ok(Math.abs(past.startPositionSec - fire) < 0.001);
  assert.equal(past.startDelayMs, 0);
});

test("Q03_WARNING は無言3秒のあと「新しい信号を検出しました。」から喋る", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q03_WARNING");
  assert.ok(plan);
  assert.equal(plan.startDelayMs, Q03_WARNING_START_DELAY_MS);
  assert.equal(Q03_WARNING_START_DELAY_MS, 3_000);

  const lines = captions(plan);
  assert.match(lines[0], /新しい信号を検出しました。/);
  assert.match(lines[1], /正体の分からない信号を受け取りました。/);
  assert.equal(lines.length, 8);

  // 1つ目は Q02 の音声の後ろ、2つ目は Q03 の音声の頭から流す
  assert.equal(plan.audioUrl, "/nova/audio/Q02_analysis.wav");
  assert.ok(Math.abs(plan.audioStartSec - Q02_SPLIT) < 0.001);
  assert.ok(plan.secondSegment);
  assert.equal(plan.secondSegment.audioUrl, "/nova/audio/Q03_alert.wav");
  const offset = plan.secondSegment.switchAtSec;
  assert.ok(Math.abs(offset - (scene("Q02_analysis").duration - Q02_SPLIT)) < 0.001);

  // Q03 の台詞・演出は Q02 の台詞の長さだけ後ろにずれる
  const chunks = plan.sceneData.chunks;
  assert.ok(chunks[0].end <= offset);
  assert.ok(Math.abs(chunks[1].start - (0.45 + offset)) < 0.01);
  assert.ok(chunks.every((c, i) => c.index === i));
  const glitch = plan.sceneData.events.find((ev) => ev.type === "glitch_light");
  assert.ok(glitch && Math.abs(glitch.start - (0.45 + offset)) < 0.01);
  assert.ok(Math.abs(plan.durationSec - (offset + Q03_SPLIT)) < 0.001);

  // 18分タイマーは「保護機構が作動しました。」で始まる
  const timer = chunks.find((c) => c.monitor_stage === "PRISM_SHUTDOWN_TIMER_18M");
  assert.ok(timer);
  assert.match(timer.caption.replace(/\s/g, ""), /保護機構が作動しました。/);
  assert.ok(Math.abs(timer.start - (20.258 + offset)) < 0.01);
});

test("Q03_REPAIR は Q03_alert の後半のまま変わらない", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q03_REPAIR");
  assert.ok(plan);
  assert.match(captions(plan)[0], /データベースから/);
  assert.equal(plan.secondSegment, undefined);
  assert.ok(Math.abs(plan.audioStartSec - Q03_SPLIT) < 0.001);
});
